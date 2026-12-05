import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { NavigraphApp, Scope as NavigraphScope } from 'navigraph/app';
import type {
  CancelToken as NavigraphCancelTokenStatic,
  DeviceFlowParams,
  NavigraphAuth,
  User,
} from 'navigraph/auth';
import type { AirportInfo, Chart } from 'navigraph/charts';
import type { NavigraphPackage } from 'navigraph/packages';

const require = createRequire(import.meta.url);
const ngApp = require('navigraph/app') as {
  initializeApp: (app: NavigraphApp) => void;
  getApp: () => NavigraphApp | undefined;
  Scope: typeof NavigraphScope;
};
const ngAuth = require('navigraph/auth') as {
  getAuth: (params?: {
    storage?: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
  }) => NavigraphAuth;
  CancelToken: typeof NavigraphCancelTokenStatic;
};
const ngCharts = require('navigraph/charts') as {
  getChartsAPI: () => {
    getChartsIndex: (p: { icao: string; version?: 'STD' | 'CAO'; rules?: 'VFR' | 'IFR' | 'ANY' }) => Promise<Chart[] | null>;
    getChartImage: (p: { chart: Chart; theme?: 'light' | 'dark' }) => Promise<Blob | null>;
    getAirportInfo: (p: { icao: string }) => Promise<AirportInfo | null>;
  };
};
const ngPackages = require('navigraph/packages') as {
  getPackagesAPI: () => {
    listPackages: () => Promise<NavigraphPackage[]>;
  };
};
const { initializeApp, getApp, Scope } = ngApp;
const { getAuth, CancelToken } = ngAuth;
const { getChartsAPI } = ngCharts;
const { getPackagesAPI } = ngPackages;

export type AxisChartCategory = 'APT' | 'DEP' | 'ARR' | 'APP' | 'REF';

export interface AxisChartPixelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface AxisChartGeoBox {
  pixels: AxisChartPixelBox;
  latlng: { lng1: number; lat1: number; lng2: number; lat2: number };
}

export interface AxisChartMeta {
  id: string;
  icao: string;
  provider: 'navigraph' | 'faa';
  category: AxisChartCategory;
  indexNumber: string;
  name: string;
  revisionDate: string;
  procedures: string[];
  runways: string[];
  width: number;
  height: number;
  isGeoreferenced: boolean;
  format: 'png' | 'pdf';
  hasNightTheme: boolean;
  boundingBoxes: {
    planview?: AxisChartGeoBox;
    profile?: AxisChartPixelBox;
    minimums?: AxisChartPixelBox;
    header?: AxisChartPixelBox;
  } | null;
}

export interface AxisAirportChartsResponse {
  icao: string;
  airportName: string | null;
  provider: 'navigraph' | 'faa' | 'none';
  airacCycle: string;
  airacEffectiveDate: string;
  airacExpiresDate: string;
  revisionDate: string | null;
  charts: AxisChartMeta[];
  note?: string;
}

export interface PendingNavigraphAuth {
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  qrMatrix: boolean[][];
  startedAtMs: number;
}

export interface NavigraphStatusResponse {
  configured: boolean;
  credentialSource: 'env' | 'saved' | 'none';
  signedIn: boolean;
  username: string | null;
  subscriptions: string[];
  hasChartsSub: boolean;
  hasFmsDataSub: boolean;
  provider: 'navigraph' | 'faa';
  airacCycle: string;
  airacEffectiveDate: string;
  airacExpiresDate: string;
  airacSource: 'navigraph' | 'calendar';
  pendingAuth: PendingNavigraphAuth | null;
  lastError: string | null;
}

export interface AiracCycleInfo {
  cycle: string; // e.g. "2612"
  effectiveDate: string; // YYYY-MM-DD
  expiresDate: string; // YYYY-MM-DD
}

interface PersistedNavigraphStore {
  clientId?: string;
  clientSecret?: string;
  tokens?: Record<string, string>;
}

interface FaaDtppChartEntry {
  id: string;
  icao: string;
  airportName: string;
  category: AxisChartCategory;
  code: string;
  name: string;
  pdfName: string;
  cycle: string;
}

const AIRAC_EPOCH_MS = Date.UTC(2025, 0, 23); // AIRAC 2501 effective 2025-01-23
const DAY_MS = 86_400_000;
const CYCLE_MS = 28 * DAY_MS;

/**
 * Computes the official ICAO 28-day AIRAC cycle identifier (YYNN) and effective window
 * for any date using the standard 2025-01-23 (2501) epoch.
 */
export function computeCurrentAiracCycle(now: Date = new Date()): AiracCycleInfo {
  const nowMs = now.getTime();
  const cyclesSinceEpoch = Math.floor((nowMs - AIRAC_EPOCH_MS) / CYCLE_MS);
  const startMs = AIRAC_EPOCH_MS + cyclesSinceEpoch * CYCLE_MS;
  const endMs = startMs + 27 * DAY_MS;

  const startDate = new Date(startMs);
  const year = startDate.getUTCFullYear();
  const yearStartMs = Date.UTC(year, 0, 1);

  // Count which 28-day AIRAC cycle of this UTC calendar year `startMs` is (1-based)
  let seq = 1;
  let probe = startMs - CYCLE_MS;
  while (probe >= yearStartMs) {
    seq += 1;
    probe -= CYCLE_MS;
  }

  const yy = String(year % 100).padStart(2, '0');
  const nn = String(seq).padStart(2, '0');
  return {
    cycle: `${yy}${nn}`,
    effectiveDate: startDate.toISOString().slice(0, 10),
    expiresDate: new Date(endMs).toISOString().slice(0, 10),
  };
}

/**
 * Generates an ISO/IEC 18004 QR code boolean matrix (true = dark module) using
 * qrcode-terminal's vendored encoder so @axis/ui can render a crisp pure-SVG QR code.
 */
export function buildQrMatrix(text: string): boolean[][] {
  try {
    const QRCode = require('qrcode-terminal/vendor/QRCode') as new (
      typeNumber: number,
      errorCorrectLevel: number
    ) => {
      addData: (d: string) => void;
      make: () => void;
      getModuleCount: () => number;
      isDark: (r: number, c: number) => boolean;
    };
    const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel') as {
      M: number;
    };
    const qr = new QRCode(-1, QRErrorCorrectLevel.M);
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const matrix: boolean[][] = [];
    for (let r = 0; r < n; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < n; c++) {
        row.push(qr.isDark(r, c));
      }
      matrix.push(row);
    }
    return matrix;
  } catch {
    return [];
  }
}

/**
 * Projects a WGS84 (lat, lon) coordinate onto Navigraph chart pixel coordinates
 * using the chart's `bounding_boxes.planview` calibration box.
 * Note: Per Navigraph Charts API v2 spec, `pixels` origin is top-left,
 * `(x1, y1)` is bottom-left (SW = lat1, lng1) and `(x2, y2)` is top-right (NE = lat2, lng2).
 */
export function projectLatLonToChartPixel(
  lat: number,
  lon: number,
  planview: AxisChartGeoBox
): { x: number; y: number; inBounds: boolean } | null {
  const { pixels, latlng } = planview;
  const dLon = latlng.lng2 - latlng.lng1;
  const dLat = latlng.lat2 - latlng.lat1;
  if (Math.abs(dLon) < 1e-7 || Math.abs(dLat) < 1e-7) return null;

  const u = (lon - latlng.lng1) / dLon;
  const v = (lat - latlng.lat1) / dLat;
  const x = pixels.x1 + u * (pixels.x2 - pixels.x1);
  const y = pixels.y1 + v * (pixels.y2 - pixels.y1);
  const inBounds = u >= -0.02 && u <= 1.02 && v >= -0.02 && v <= 1.02;
  return { x, y, inBounds };
}

function mapFaaChartCode(code: string): AxisChartCategory {
  const c = code.trim().toUpperCase();
  if (c === 'APD' || c === 'HOT') return 'APT';
  if (c === 'DP' || c === 'ODP') return 'DEP';
  if (c === 'STAR') return 'ARR';
  if (c === 'IAP') return 'APP';
  return 'REF';
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Official Navigraph Charts API v2 + OAuth2 Device Authorization PKCE service
 * with live current-AIRAC cycle synchronization and automatic US FAA d-TPP fallback.
 */
export class NavigraphChartsService {
  private readonly storePath: string;
  private store: PersistedNavigraphStore = {};
  private auth: NavigraphAuth | null = null;
  private user: User | null = null;
  private navigraphAiracCycle: string | null = null;
  private pendingAuth: PendingNavigraphAuth | null = null;
  private cancelSource: ReturnType<typeof CancelToken.source> | null = null;
  private lastError: string | null = null;

  // Caches
  private readonly navigraphIndexCache = new Map<
    string,
    { fetchedAtMs: number; charts: Chart[]; info: AirportInfo | null }
  >();
  private readonly imageCache = new Map<string, { buf: Buffer; contentType: string; atMs: number }>();

  // FAA d-TPP fallback cache (current AIRAC cycle)
  private faaCycleLoaded: string | null = null;
  private faaByIcao = new Map<string, FaaDtppChartEntry[]>();
  private faaLoadingPromise: Promise<void> | null = null;

  constructor(storeDir = path.join(os.homedir(), '.garmin-axis-msfs')) {
    this.storePath = path.join(storeDir, 'navigraph-session.json');
    this.loadStore();
    this.tryInitSdk();
  }

  private loadStore(): void {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        this.store = JSON.parse(raw) as PersistedNavigraphStore;
      }
    } catch {
      this.store = {};
    }
  }

  private saveStore(): void {
    try {
      fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
      fs.writeFileSync(this.storePath, JSON.stringify(this.store, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // Ignore disk persistence errors in restricted environments
    }
  }

  private getCredentials(): { clientId: string; clientSecret: string; source: 'env' | 'saved' | 'none' } {
    const envId = (process.env.NAVIGRAPH_CLIENT_ID ?? '').trim();
    const envSecret = (process.env.NAVIGRAPH_CLIENT_SECRET ?? '').trim();
    if (envId && envSecret) {
      return { clientId: envId, clientSecret: envSecret, source: 'env' };
    }
    const savedId = (this.store.clientId ?? '').trim();
    const savedSecret = (this.store.clientSecret ?? '').trim();
    if (savedId && savedSecret) {
      return { clientId: savedId, clientSecret: savedSecret, source: 'saved' };
    }
    return { clientId: '', clientSecret: '', source: 'none' };
  }

  private tryInitSdk(): boolean {
    const creds = this.getCredentials();
    if (!creds.clientId || !creds.clientSecret) return false;

    const currentApp = getApp();
    if (
      !currentApp ||
      currentApp.clientId !== creds.clientId ||
      currentApp.clientSecret !== creds.clientSecret
    ) {
      initializeApp({
        clientId: creds.clientId,
        clientSecret: creds.clientSecret,
        scopes: [Scope.CHARTS, Scope.FMSDATA],
      });
    }

    if (!this.auth) {
      this.auth = getAuth({
        storage: {
          getItem: (key: string) => this.store.tokens?.[key] ?? null,
          setItem: (key: string, value: string) => {
            if (!this.store.tokens) this.store.tokens = {};
            this.store.tokens[key] = value;
            this.saveStore();
          },
        },
      });
      this.auth.onAuthStateChanged((u) => {
        this.user = u;
        if (u) {
          this.lastError = null;
          void this.refreshNavigraphAiracCycle();
        }
      }, true);
    }

    // Attempt silent session restoration if refresh token exists
    if (this.store.tokens && Object.keys(this.store.tokens).length > 0 && !this.user) {
      void this.auth
        .getUser(true)
        .then((u) => {
          this.user = u;
          if (u) {
            void this.refreshNavigraphAiracCycle();
          }
        })
        .catch(() => {
          // Expired token; pilot will sign in again cleanly
        });
    }
    return true;
  }

  private async refreshNavigraphAiracCycle(): Promise<void> {
    if (!this.user) return;
    try {
      if (this.user.subscriptions.includes('fmsdata')) {
        const pkgs = await getPackagesAPI().listPackages();
        const cur = pkgs.find((p) => p.status === 'current') ?? pkgs[0];
        if (cur?.cycle) {
          this.navigraphAiracCycle = cur.cycle;
          return;
        }
      }
    } catch {
      // Fall through to Charts AirportInfo parsed_cycle
    }
    try {
      if (this.user.subscriptions.includes('charts')) {
        const info = await getChartsAPI().getAirportInfo({ icao: 'KSEA' });
        if (info?.parsed_cycle) {
          this.navigraphAiracCycle = info.parsed_cycle;
        }
      }
    } catch {
      // Keep calendar AIRAC cycle
    }
  }

  public setCredentials(clientId: string, clientSecret: string): NavigraphStatusResponse {
    const cleanId = clientId.trim();
    const cleanSecret = clientSecret.trim();
    this.store.clientId = cleanId;
    this.store.clientSecret = cleanSecret;
    this.saveStore();
    this.lastError = null;
    this.tryInitSdk();
    return this.getStatus();
  }

  public getStatus(): NavigraphStatusResponse {
    const creds = this.getCredentials();
    const cal = computeCurrentAiracCycle();
    const subs = this.user?.subscriptions ?? [];
    const hasChartsSub = subs.includes('charts');
    const hasFmsDataSub = subs.includes('fmsdata');
    return {
      configured: creds.source !== 'none',
      credentialSource: creds.source,
      signedIn: Boolean(this.user),
      username: this.user?.preferred_username ?? null,
      subscriptions: subs,
      hasChartsSub,
      hasFmsDataSub,
      provider: this.user && hasChartsSub ? 'navigraph' : 'faa',
      airacCycle: this.navigraphAiracCycle ?? cal.cycle,
      airacEffectiveDate: cal.effectiveDate,
      airacExpiresDate: cal.expiresDate,
      airacSource: this.navigraphAiracCycle ? 'navigraph' : 'calendar',
      pendingAuth: this.pendingAuth,
      lastError: this.lastError,
    };
  }

  public async startDeviceAuth(): Promise<NavigraphStatusResponse> {
    if (!this.tryInitSdk() || !this.auth) {
      this.lastError =
        'Navigraph Client ID & Secret not configured. Set NAVIGRAPH_CLIENT_ID / NAVIGRAPH_CLIENT_SECRET or enter them below.';
      return this.getStatus();
    }

    this.cancelDeviceAuth();
    this.lastError = null;
    const cancelSrc = CancelToken.source();
    this.cancelSource = cancelSrc;

    const auth = this.auth;

    await new Promise<void>((resolveInitial) => {
      let resolved = false;
      const doneInitial = () => {
        if (!resolved) {
          resolved = true;
          resolveInitial();
        }
      };

      const onParams = (params: DeviceFlowParams) => {
        this.pendingAuth = {
          userCode: params.user_code,
          verificationUri: params.verification_uri,
          verificationUriComplete: params.verification_uri_complete,
          qrMatrix: buildQrMatrix(params.verification_uri_complete || params.verification_uri),
          startedAtMs: Date.now(),
        };
        doneInitial();
      };

      void auth
        .signInWithDeviceFlow(onParams, cancelSrc.token)
        .then((user) => {
          this.user = user;
          this.pendingAuth = null;
          this.cancelSource = null;
          this.lastError = null;
          this.navigraphIndexCache.clear();
          void this.refreshNavigraphAiracCycle();
          doneInitial();
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          // Retry with Scope.CHARTS only if client lacks FMSDATA scope
          if (/scope/i.test(msg)) {
            const creds = this.getCredentials();
            initializeApp({
              clientId: creds.clientId,
              clientSecret: creds.clientSecret,
              scopes: [Scope.CHARTS],
            });
            void auth
              .signInWithDeviceFlow(onParams, cancelSrc.token)
              .then((user) => {
                this.user = user;
                this.pendingAuth = null;
                this.cancelSource = null;
                this.lastError = null;
                this.navigraphIndexCache.clear();
                void this.refreshNavigraphAiracCycle();
                doneInitial();
              })
              .catch((err2: unknown) => {
                this.pendingAuth = null;
                this.cancelSource = null;
                this.lastError = err2 instanceof Error ? err2.message : String(err2);
                doneInitial();
              });
            return;
          }
          if (!/abort|cancel/i.test(msg)) {
            this.lastError = msg;
          }
          this.pendingAuth = null;
          this.cancelSource = null;
          doneInitial();
        });

      // Safety cap so the HTTP request never hangs if Navigraph auth server is unreachable
      setTimeout(doneInitial, 8000);
    });

    return this.getStatus();
  }

  public cancelDeviceAuth(): NavigraphStatusResponse {
    if (this.cancelSource) {
      try {
        this.cancelSource.cancel('User cancelled Navigraph sign-in');
      } catch {
        // ignore
      }
      this.cancelSource = null;
    }
    this.pendingAuth = null;
    return this.getStatus();
  }

  public async signOut(): Promise<NavigraphStatusResponse> {
    this.cancelDeviceAuth();
    if (this.auth) {
      try {
        await this.auth.signOut();
      } catch {
        // ignore
      }
    }
    this.user = null;
    this.navigraphAiracCycle = null;
    this.store.tokens = {};
    this.saveStore();
    this.navigraphIndexCache.clear();
    return this.getStatus();
  }

  private normalizeNavigraphChart(c: Chart): AxisChartMeta {
    return {
      id: c.id,
      icao: c.icao_airport_identifier.toUpperCase(),
      provider: 'navigraph',
      category: c.category,
      indexNumber: c.index_number,
      name: c.name,
      revisionDate: c.revision_date,
      procedures: c.procedures ?? [],
      runways: c.runways ?? [],
      width: c.width,
      height: c.height,
      isGeoreferenced: Boolean(c.is_georeferenced && c.bounding_boxes?.planview),
      format: 'png',
      hasNightTheme: Boolean(c.image_night_url),
      boundingBoxes:
        c.is_georeferenced && c.bounding_boxes
          ? {
              planview: c.bounding_boxes.planview,
              profile: c.bounding_boxes.profile?.pixels,
              minimums: c.bounding_boxes.minimums?.pixels,
              header: c.bounding_boxes.header?.pixels,
            }
          : null,
    };
  }

  public async getAirportCharts(rawIcao: string): Promise<AxisAirportChartsResponse> {
    const icao = rawIcao.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cal = computeCurrentAiracCycle();
    if (!icao) {
      return {
        icao: '',
        airportName: null,
        provider: 'none',
        airacCycle: this.navigraphAiracCycle ?? cal.cycle,
        airacEffectiveDate: cal.effectiveDate,
        airacExpiresDate: cal.expiresDate,
        revisionDate: null,
        charts: [],
      };
    }

    // 1. Official Navigraph Charts API v2 (when signed in with active Charts subscription)
    if (this.user && this.user.subscriptions.includes('charts')) {
      try {
        const cached = this.navigraphIndexCache.get(icao);
        const fresh = cached && Date.now() - cached.fetchedAtMs < 15 * 60_000;
        let charts: Chart[];
        let info: AirportInfo | null;

        if (fresh) {
          charts = cached.charts;
          info = cached.info;
        } else {
          const api = getChartsAPI();
          const [idxRes, infoRes] = await Promise.all([
            api.getChartsIndex({ icao, version: 'STD', rules: 'ANY' }),
            api.getAirportInfo({ icao }).catch(() => null),
          ]);
          charts = idxRes ?? [];
          info = infoRes;
          this.navigraphIndexCache.set(icao, { fetchedAtMs: Date.now(), charts, info });
        }

        if (info?.parsed_cycle) {
          this.navigraphAiracCycle = info.parsed_cycle;
        }

        return {
          icao,
          airportName: info?.name ?? null,
          provider: 'navigraph',
          airacCycle: info?.parsed_cycle ?? this.navigraphAiracCycle ?? cal.cycle,
          airacEffectiveDate: cal.effectiveDate,
          airacExpiresDate: cal.expiresDate,
          revisionDate: info?.revision_date ?? charts[0]?.revision_date ?? null,
          charts: charts.map((c) => this.normalizeNavigraphChart(c)),
        };
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        // Fall through to FAA d-TPP fallback for US airports
      }
    }

    // 2. Current-AIRAC US FAA d-TPP fallback (works immediately without Navigraph login for US airports)
    await this.ensureFaaDtppLoaded(cal.cycle);
    const faaList = this.faaByIcao.get(icao) ?? [];
    if (faaList.length > 0) {
      return {
        icao,
        airportName: faaList[0].airportName,
        provider: 'faa',
        airacCycle: this.faaCycleLoaded ?? cal.cycle,
        airacEffectiveDate: cal.effectiveDate,
        airacExpiresDate: cal.expiresDate,
        revisionDate: cal.effectiveDate,
        charts: faaList.map((entry) => ({
          id: entry.id,
          icao: entry.icao,
          provider: 'faa',
          category: entry.category,
          indexNumber: entry.code,
          name: entry.name,
          revisionDate: cal.effectiveDate,
          procedures: [entry.name],
          runways: [],
          width: 850,
          height: 1100,
          isGeoreferenced: false,
          format: 'pdf',
          hasNightTheme: false,
          boundingBoxes: null,
        })),
        note: 'Sign in with your Navigraph subscription for worldwide geo-referenced Jeppesen Day/Night charts.',
      };
    }

    return {
      icao,
      airportName: null,
      provider: 'none',
      airacCycle: this.navigraphAiracCycle ?? cal.cycle,
      airacEffectiveDate: cal.effectiveDate,
      airacExpiresDate: cal.expiresDate,
      revisionDate: null,
      charts: [],
      note:
        this.user && !this.user.subscriptions.includes('charts')
          ? 'Signed in Navigraph account does not have an active Charts subscription.'
          : 'Sign in with Navigraph for worldwide Jeppesen charts (FAA fallback covers US airports only).',
    };
  }

  public async getChartMedia(
    rawIcao: string,
    chartId: string,
    theme: 'day' | 'night' = 'day'
  ): Promise<{ buffer: Buffer; contentType: string } | null> {
    const icao = rawIcao.trim().toUpperCase();
    const cacheKey = `${icao}:${chartId}:${theme}`;
    const hit = this.imageCache.get(cacheKey);
    if (hit && Date.now() - hit.atMs < 30 * 60_000) {
      return { buffer: hit.buf, contentType: hit.contentType };
    }

    // 1. Try Navigraph chart PNG via official SDK
    if (this.user && this.user.subscriptions.includes('charts')) {
      let cachedIdx = this.navigraphIndexCache.get(icao);
      if (!cachedIdx) {
        await this.getAirportCharts(icao);
        cachedIdx = this.navigraphIndexCache.get(icao);
      }
      const chart = cachedIdx?.charts.find((c) => c.id === chartId);
      if (chart) {
        const blob = await getChartsAPI().getChartImage({
          chart,
          theme: theme === 'night' ? 'dark' : 'light',
        });
        if (blob) {
          const buf = Buffer.from(await blob.arrayBuffer());
          const contentType = blob.type || 'image/png';
          this.putImageCache(cacheKey, buf, contentType);
          return { buffer: buf, contentType };
        }
      }
    }

    // 2. Try FAA d-TPP PDF proxy
    const faaList = this.faaByIcao.get(icao) ?? [];
    const faaChart = faaList.find((c) => c.id === chartId);
    if (faaChart && this.faaCycleLoaded) {
      const pdfUrl = `https://aeronav.faa.gov/d-tpp/${this.faaCycleLoaded}/${faaChart.pdfName}`;
      const resp = await fetch(pdfUrl, { signal: AbortSignal.timeout(15000) });
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        this.putImageCache(cacheKey, buf, 'application/pdf');
        return { buffer: buf, contentType: 'application/pdf' };
      }
    }

    return null;
  }

  private putImageCache(key: string, buf: Buffer, contentType: string): void {
    if (this.imageCache.size >= 40) {
      const oldest = this.imageCache.keys().next().value;
      if (oldest) this.imageCache.delete(oldest);
    }
    this.imageCache.set(key, { buf, contentType, atMs: Date.now() });
  }

  private async ensureFaaDtppLoaded(targetCycle: string): Promise<void> {
    if (this.faaCycleLoaded && this.faaByIcao.size > 0) return;
    if (this.faaLoadingPromise) return this.faaLoadingPromise;

    this.faaLoadingPromise = (async () => {
      // Probe current AIRAC cycle first, then previous cycle (in case of transition day)
      const candidates = [targetCycle];
      const prevCycle = computeCurrentAiracCycle(new Date(Date.now() - CYCLE_MS)).cycle;
      if (prevCycle !== targetCycle) candidates.push(prevCycle);

      for (const cyc of candidates) {
        try {
          const url = `https://aeronav.faa.gov/d-tpp/${cyc}/xml_data/d-tpp_Metafile.xml`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(15000) });
          if (!resp.ok) continue;
          const xml = await resp.text();
          const parsed = this.parseFaaDtppXml(xml, cyc);
          if (parsed.size > 100) {
            this.faaByIcao = parsed;
            this.faaCycleLoaded = cyc;
            return;
          }
        } catch {
          // Try next candidate or stay offline gracefully
        }
      }
    })().finally(() => {
      this.faaLoadingPromise = null;
    });

    return this.faaLoadingPromise;
  }

  private parseFaaDtppXml(xml: string, cycle: string): Map<string, FaaDtppChartEntry[]> {
    const map = new Map<string, FaaDtppChartEntry[]>();
    const aptRe = /<airport_name\b([^>]*)>([\s\S]*?)<\/airport_name>/g;
    const recRe = /<record>([\s\S]*?)<\/record>/g;

    let aptMatch: RegExpExecArray | null;
    while ((aptMatch = aptRe.exec(xml)) !== null) {
      const attrs = aptMatch[1];
      const body = aptMatch[2];
      const icaoM = /\bicao_ident="([^"]+)"/.exec(attrs);
      const idM = /\bapt_ident="([^"]+)"/.exec(attrs);
      const nameM = /\bID="([^"]+)"/.exec(attrs);
      const icao = (icaoM?.[1] || idM?.[1] || '').trim().toUpperCase();
      if (!icao) continue;
      const airportName = decodeXmlEntities(nameM?.[1] ?? icao);

      const entries: FaaDtppChartEntry[] = map.get(icao) ?? [];
      recRe.lastIndex = 0;
      let recMatch: RegExpExecArray | null;
      while ((recMatch = recRe.exec(body)) !== null) {
        const rec = recMatch[1];
        const code = /<chart_code>([^<]+)<\/chart_code>/.exec(rec)?.[1]?.trim() ?? '';
        const name = decodeXmlEntities(/<chart_name>([^<]+)<\/chart_name>/.exec(rec)?.[1]?.trim() ?? '');
        const pdfName = /<pdf_name>([^<]+)<\/pdf_name>/.exec(rec)?.[1]?.trim() ?? '';
        if (!pdfName || !name) continue;
        // Skip military-only or deleted entries
        if (/<useraction>D<\/useraction>/.test(rec)) continue;
        entries.push({
          id: `faa-${cycle}-${pdfName.replace(/\.PDF$/i, '')}`,
          icao,
          airportName,
          category: mapFaaChartCode(code),
          code: code || 'REF',
          name,
          pdfName,
          cycle,
        });
      }
      if (entries.length > 0) {
        map.set(icao, entries);
      }
    }
    return map;
  }
}
