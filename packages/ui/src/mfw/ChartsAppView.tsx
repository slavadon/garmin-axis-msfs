import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AxisState, DisplayCommand } from '@axis/protocol';
import { AxisTouchKeyboard, GarminBackspaceIcon, GarminEnterIcon } from '../components/AxisTouchKeyboard.js';
import type { WorldSnapshot } from '../world/worldDataStore.js';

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

/**
 * Pure-SVG scannable QR code rendered from a boolean module matrix (zero WebGL, Coherent GT safe).
 */
function QrMatrixSvg({ matrix, size = 180 }: { matrix: boolean[][]; size?: number }) {
  const n = matrix.length;
  if (n === 0) return null;
  const quiet = 3;
  const total = n + quiet * 2;
  const dParts: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        dParts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      style={{
        background: '#ffffff',
        borderRadius: '8px',
        border: '3px solid #ffffff',
        display: 'block',
        flexShrink: 0,
      }}
      aria-label="Navigraph Sign-In QR Code"
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={dParts.join('')} fill="#0b0e14" />
    </svg>
  );
}

/**
 * Pure Garmin AXIS mixed-case/alphanumeric touch editor (for Navigraph Client ID / Secret — ZERO native <input>!).
 */
function GarminSecretTouchEditor({
  label,
  value,
  masked = false,
  onChange,
  onDone,
}: {
  label: string;
  value: string;
  masked?: boolean;
  onChange: (v: string) => void;
  onDone: () => void;
}) {
  const [shift, setShift] = useState<boolean>(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (navigator.clipboard?.readText) {
          e.preventDefault();
          void navigator.clipboard
            .readText()
            .then((txt) => {
              const clean = txt.trim().slice(0, 96);
              if (clean) onChange(clean);
            })
            .catch(() => {});
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onDone();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        onChange(value.slice(0, -1));
      } else if (e.key.length === 1 && value.length < 96) {
        e.preventDefault();
        onChange(value + e.key);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [value, onChange, onDone]);

  const rows = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '_'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', '.'],
  ];

  const display =
    value.length === 0
      ? 'Type, Tap Keys, or Paste'
      : masked
        ? `${'•'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`
        : value;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
        <span style={{ fontSize: '12px', color: '#9ea5b0', fontWeight: 700 }}>{label}</span>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            class="axis-pill-btn cyan-outline"
            style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
            onClick={() => {
              if (navigator.clipboard?.readText) {
                void navigator.clipboard
                  .readText()
                  .then((txt) => {
                    const clean = txt.trim().slice(0, 96);
                    if (clean) onChange(clean);
                  })
                  .catch(() => {});
              }
            }}
          >
            Paste
          </button>
          <button
            type="button"
            class="axis-pill-btn"
            style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
            onClick={() => onChange('')}
          >
            Clear
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <div
          style={{
            flex: 1,
            minHeight: '34px',
            background: '#0c1016',
            border: '1.5px solid #00f0ff',
            borderRadius: '5px',
            padding: '5px 8px',
            color: value ? '#00f0ff' : '#6d7785',
            fontSize: '13px',
            fontFamily: 'Consolas, "Courier New", monospace',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {display}
        </div>
        <button
          type="button"
          class="axis-pill-btn"
          style={{ height: '34px', width: '44px', padding: 0 }}
          onClick={() => onChange(value.slice(0, -1))}
          title="Backspace"
        >
          <GarminBackspaceIcon />
        </button>
      </div>

      {rows.map((row, rIdx) => (
        <div key={rIdx} style={{ display: 'flex', gap: '3px', justifyContent: 'center' }}>
          {rIdx === 3 && (
            <button
              type="button"
              class={`axis-pill-btn ${shift ? 'selected' : ''}`}
              style={{ height: '30px', minWidth: '42px', fontSize: '11.5px', padding: '0 6px' }}
              onClick={() => setShift((s) => !s)}
            >
              {shift ? 'ABC' : 'abc'}
            </button>
          )}
          {row.map((k) => {
            const ch = shift ? k.toUpperCase() : k;
            return (
              <button
                key={k}
                type="button"
                class="axis-pill-btn"
                style={{
                  height: '30px',
                  flex: '1 1 0',
                  minWidth: '24px',
                  maxWidth: '34px',
                  padding: 0,
                  fontSize: '13px',
                  fontWeight: 500,
                }}
                onClick={() => {
                  if (value.length < 96) onChange(value + ch);
                }}
              >
                {ch}
              </button>
            );
          })}
          {rIdx === 3 && (
            <button
              type="button"
              class="axis-pill-btn cyan-outline"
              style={{ height: '30px', minWidth: '58px', padding: '0 6px' }}
              onClick={onDone}
            >
              <GarminEnterIcon />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Projects ownship WGS84 coordinates onto Navigraph planview pixel coordinates.
 * Per Navigraph Charts API v2 spec: pixels origin is top-left; (x1, y1) = SW corner, (x2, y2) = NE corner.
 */
function projectOwnshipToChart(
  lat: number,
  lon: number,
  planview: AxisChartGeoBox
): { xPct: number; yPct: number; inBounds: boolean } | null {
  const { pixels, latlng } = planview;
  const dLon = latlng.lng2 - latlng.lng1;
  const dLat = latlng.lat2 - latlng.lat1;
  if (Math.abs(dLon) < 1e-7 || Math.abs(dLat) < 1e-7) return null;
  const u = (lon - latlng.lng1) / dLon;
  const v = (lat - latlng.lat1) / dLat;
  const px = pixels.x1 + u * (pixels.x2 - pixels.x1);
  const py = pixels.y1 + v * (pixels.y2 - pixels.y1);
  const inBounds = u >= -0.02 && u <= 1.02 && v >= -0.02 && v <= 1.02;
  return { xPct: px, yPct: py, inBounds };
}

function scoreProcedureChartMatch(chart: AxisChartMeta, procName: string | null): number {
  if (!procName) return 0;
  const normProc = procName.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normChart = chart.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let score = 0;
  // Runway token match (e.g., 16R, 34L, 29, 11)
  const rwyTokens = procName.toUpperCase().match(/\b\d{1,2}[LRC]?\b/g) ?? [];
  for (const rwy of rwyTokens) {
    if (chart.name.toUpperCase().includes(rwy) || chart.runways.some((r) => r.toUpperCase().includes(rwy))) {
      score += 40;
    }
  }
  if (/ILS/.test(procName.toUpperCase()) && /ILS/.test(chart.name.toUpperCase())) score += 35;
  if (/RNAV|RNP|GPS/.test(procName.toUpperCase()) && /RNAV|RNP|GPS/.test(chart.name.toUpperCase())) score += 35;
  if (/VOR/.test(procName.toUpperCase()) && /VOR/.test(chart.name.toUpperCase())) score += 35;
  if (/LOC/.test(procName.toUpperCase()) && /LOC/.test(chart.name.toUpperCase())) score += 20;
  if (normChart.includes(normProc) || normProc.includes(normChart)) score += 30;
  return score;
}

const CAT_TABS: Array<{ id: AxisChartCategory; label: string }> = [
  { id: 'APT', label: 'Airport' },
  { id: 'DEP', label: 'SID' },
  { id: 'ARR', label: 'STAR' },
  { id: 'APP', label: 'Approach' },
  { id: 'REF', label: 'Ref' },
];

export interface ChartsAppViewProps {
  state: AxisState;
  world: WorldSnapshot;
  onCommand: (cmd: DisplayCommand) => void;
  initialIcao?: string | null;
  openNavigraphModalOnMount?: boolean;
}

export function ChartsAppView({
  state,
  world,
  initialIcao = null,
  openNavigraphModalOnMount = false,
}: ChartsAppViewProps) {
  const httpBase = world.httpBase || 'http://127.0.0.1:18116';

  // Determine sensible default ICAO: explicit prop -> active procedure airport -> FPL destination -> nearest airport
  const defaultIcao = useMemo(() => {
    if (initialIcao) return initialIcao.toUpperCase();
    const procIcaoMatch = /^([A-Z0-9]{4})\b/.exec((state.flightPlan.activeProcedureName ?? '').trim().toUpperCase());
    if (procIcaoMatch) return procIcaoMatch[1];
    const lastApt = [...state.flightPlan.waypoints].reverse().find((w) => w.kind === 'AIRPORT');
    if (lastApt) return lastApt.ident.toUpperCase();
    const nearApt = world.navdata.airports.find((a) => a.type !== 'heliport');
    return nearApt?.ident.toUpperCase() ?? 'KBVS';
  }, [initialIcao, state.flightPlan.activeProcedureName, state.flightPlan.waypoints, world.navdata.airports]);

  const [icao, setIcao] = useState<string>(defaultIcao);
  const [userPickedIcao, setUserPickedIcao] = useState<boolean>(Boolean(initialIcao));
  const [status, setStatus] = useState<NavigraphStatusResponse | null>(null);
  const [airportData, setAirportData] = useState<AxisAirportChartsResponse | null>(null);
  const [loadingCharts, setLoadingCharts] = useState<boolean>(false);
  const [activeCat, setActiveCat] = useState<AxisChartCategory>('APP');
  const [selectedChartId, setSelectedChartId] = useState<string | null>(null);
  const [theme, setTheme] = useState<'day' | 'night'>('night');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [airportModalOpen, setAirportModalOpen] = useState<boolean>(false);
  const [airportQuery, setAirportQuery] = useState<string>('');
  const [navigraphModalOpen, setNavigraphModalOpen] = useState<boolean>(openNavigraphModalOnMount);
  const [editingField, setEditingField] = useState<'id' | 'secret' | null>(null);
  const [clientIdDraft, setClientIdDraft] = useState<string>('');
  const [clientSecretDraft, setClientSecretDraft] = useState<string>('');
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  // Pan / Zoom / Rotate viewport state for Navigraph PNG charts
  const [zoom, setZoom] = useState<number>(1.0);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [rotDeg, setRotDeg] = useState<number>(0);
  const [activeInset, setActiveInset] = useState<'FULL' | 'PLAN' | 'PROFILE' | 'MIN' | 'HEADER'>('FULL');
  const [imgNatural, setImgNatural] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Follow active FPL destination until pilot explicitly chooses another airport
  useEffect(() => {
    if (!userPickedIcao && defaultIcao && defaultIcao !== icao) {
      setIcao(defaultIcao);
    }
  }, [defaultIcao, userPickedIcao, icao]);

  // Fetch Navigraph / AIRAC status
  const refreshStatus = async () => {
    try {
      const r = await fetch(`${httpBase}/api/charts/status`);
      if (r.ok) {
        const data = (await r.json()) as NavigraphStatusResponse;
        setStatus(data);
        return data;
      }
    } catch {
      // ignore offline bridge
    }
    return null;
  };

  useEffect(() => {
    void refreshStatus();
  }, [httpBase]);

  // Poll Navigraph status every 2s while Device Auth QR flow is pending
  useEffect(() => {
    if (!status?.pendingAuth) return;
    const id = window.setInterval(() => {
      void refreshStatus().then((next) => {
        if (next?.signedIn) {
          // Reload current airport charts immediately with Navigraph Jeppesen plates!
          setAirportData(null);
        }
      });
    }, 2000);
    return () => window.clearInterval(id);
  }, [status?.pendingAuth, httpBase]);

  // Fetch charts index for active ICAO (and re-fetch whenever Navigraph sign-in status changes)
  useEffect(() => {
    if (!icao) return;
    let cancelled = false;
    setLoadingCharts(true);
    fetch(`${httpBase}/api/charts/airport?icao=${encodeURIComponent(icao)}`)
      .then((r) => (r.ok ? (r.json() as Promise<AxisAirportChartsResponse>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        setAirportData(data);

        // Smart auto-select: match active loaded procedure first, else first APP chart, else APT diagram
        const activeProc = state.flightPlan.activeProcedureName ?? null;
        let best: AxisChartMeta | null = null;
        if (activeProc && data.charts.length > 0) {
          const scored = data.charts
            .map((c) => ({ c, s: scoreProcedureChartMatch(c, activeProc) }))
            .sort((a, b) => b.s - a.s);
          if (scored[0] && scored[0].s >= 35) {
            best = scored[0].c;
          }
        }
        if (!best) {
          best =
            data.charts.find((c) => c.category === 'APP') ??
            data.charts.find((c) => c.category === 'APT') ??
            data.charts[0] ??
            null;
        }
        if (best) {
          setActiveCat(best.category);
          setSelectedChartId(best.id);
        } else {
          setSelectedChartId(null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingCharts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [icao, httpBase, status?.signedIn]);

  const selectedChart = useMemo(() => {
    if (!airportData) return null;
    return airportData.charts.find((c) => c.id === selectedChartId) ?? airportData.charts[0] ?? null;
  }, [airportData, selectedChartId]);

  const chartsByCat = useMemo(() => {
    const map: Record<AxisChartCategory, AxisChartMeta[]> = { APT: [], DEP: [], ARR: [], APP: [], REF: [] };
    for (const c of airportData?.charts ?? []) {
      map[c.category].push(c);
    }
    return map;
  }, [airportData]);

  // Reset pan/zoom whenever selected chart changes
  useEffect(() => {
    setZoom(1.0);
    setPanX(0);
    setPanY(0);
    setRotDeg(0);
    setActiveInset('FULL');
  }, [selectedChart?.id]);

  // Zoom smoothly to a Navigraph bounding_boxes inset region (Planview / Profile / Minimums / Header)
  const focusInset = (kind: 'FULL' | 'PLAN' | 'PROFILE' | 'MIN' | 'HEADER') => {
    setActiveInset(kind);
    if (kind === 'FULL' || !selectedChart?.boundingBoxes) {
      setZoom(1.0);
      setPanX(0);
      setPanY(0);
      return;
    }
    const box: AxisChartPixelBox | undefined =
      kind === 'PLAN'
        ? selectedChart.boundingBoxes.planview?.pixels
        : kind === 'PROFILE'
          ? selectedChart.boundingBoxes.profile
          : kind === 'MIN'
            ? selectedChart.boundingBoxes.minimums
            : selectedChart.boundingBoxes.header;
    if (!box) {
      setZoom(1.0);
      setPanX(0);
      setPanY(0);
      return;
    }
    const cw = selectedChart.width || imgNatural.w || 1000;
    const ch = selectedChart.height || imgNatural.h || 1600;
    const boxW = Math.max(40, Math.abs(box.x2 - box.x1));
    const boxH = Math.max(40, Math.abs(box.y2 - box.y1));
    const targetZoom = Math.max(1.15, Math.min(3.5, Math.min(cw / boxW, ch / boxH) * 0.92));
    const cxFrac = ((box.x1 + box.x2) * 0.5) / cw - 0.5;
    const cyFrac = ((box.y1 + box.y2) * 0.5) / ch - 0.5;
    const vp = viewportRef.current?.getBoundingClientRect();
    const dispW = vp ? vp.width * 0.85 : 360;
    const dispH = vp ? vp.height * 0.92 : 460;
    setZoom(targetZoom);
    setPanX(-cxFrac * dispW * targetZoom);
    setPanY(-cyFrac * dispH * targetZoom);
  };

  // Compute live geo-referenced ownship pixel overlay for Navigraph charts
  const ownshipOverlay = useMemo(() => {
    if (!selectedChart?.isGeoreferenced || !selectedChart.boundingBoxes?.planview) return null;
    const cw = selectedChart.width || imgNatural.w;
    const ch = selectedChart.height || imgNatural.h;
    if (!cw || !ch) return null;
    const proj = projectOwnshipToChart(
      state.telemetry.latDeg,
      state.telemetry.lonDeg,
      selectedChart.boundingBoxes.planview
    );
    if (!proj) return null;
    return {
      leftPct: (proj.xPct / cw) * 100,
      topPct: (proj.yPct / ch) * 100,
      inBounds: proj.inBounds,
      headingDeg: state.telemetry.headingMagDeg,
    };
  }, [selectedChart, imgNatural, state.telemetry.latDeg, state.telemetry.lonDeg, state.telemetry.headingMagDeg]);

  const mediaUrl = selectedChart
    ? `${httpBase}/api/charts/image?icao=${encodeURIComponent(selectedChart.icao)}&chartId=${encodeURIComponent(selectedChart.id)}&theme=${theme}`
    : null;

  const isNavigraphActive = airportData?.provider === 'navigraph';
  const airacBadge = airportData?.airacCycle ?? status?.airacCycle ?? '----';

  // Quick airport picks for Airport selector modal
  const quickAirports = useMemo(() => {
    const ids: Array<{ icao: string; tag: string }> = [];
    const seen = new Set<string>();
    const push = (id: string | undefined | null, tag: string) => {
      if (!id) return;
      const u = id.toUpperCase();
      if (seen.has(u)) return;
      seen.add(u);
      ids.push({ icao: u, tag });
    };
    const procIcaoMatch = /^([A-Z0-9]{4})\b/.exec((state.flightPlan.activeProcedureName ?? '').trim().toUpperCase());
    if (procIcaoMatch) push(procIcaoMatch[1], 'PROC');
    for (const w of state.flightPlan.waypoints) {
      if (w.kind === 'AIRPORT') push(w.ident, 'FPL');
    }
    for (const a of world.navdata.airports.filter((x) => x.type !== 'heliport').slice(0, 6)) {
      push(a.ident, 'NRST');
    }
    return ids.slice(0, 8);
  }, [state.flightPlan, world.navdata.airports]);

  const startNavigraphSignIn = async () => {
    setAuthBusy(true);
    try {
      const r = await fetch(`${httpBase}/api/charts/navigraph/auth/start`, { method: 'POST' });
      if (r.ok) setStatus((await r.json()) as NavigraphStatusResponse);
    } finally {
      setAuthBusy(false);
    }
  };

  const saveNavigraphCreds = async () => {
    if (!clientIdDraft.trim() || !clientSecretDraft.trim()) return;
    setAuthBusy(true);
    try {
      const r = await fetch(`${httpBase}/api/charts/navigraph/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: clientIdDraft.trim(), clientSecret: clientSecretDraft.trim() }),
      });
      if (r.ok) {
        const next = (await r.json()) as NavigraphStatusResponse;
        setStatus(next);
        setEditingField(null);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const signOutNavigraph = async () => {
    setAuthBusy(true);
    try {
      const r = await fetch(`${httpBase}/api/charts/navigraph/auth/signout`, { method: 'POST' });
      if (r.ok) setStatus((await r.json()) as NavigraphStatusResponse);
    } finally {
      setAuthBusy(false);
    }
  };

  const cancelNavigraphAuth = async () => {
    try {
      const r = await fetch(`${httpBase}/api/charts/navigraph/auth/cancel`, { method: 'POST' });
      if (r.ok) setStatus((await r.json()) as NavigraphStatusResponse);
    } catch {
      // ignore
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
        background: '#05070b',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Top Garmin AXIS Charts Control Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '5px',
          padding: '6px 8px',
          background: 'linear-gradient(180deg, #1b1f27 0%, #101318 100%)',
          borderBottom: '1px solid #2b313c',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        {/* Airport ICAO Selector */}
        <button
          type="button"
          class="axis-pill-btn cyan-outline"
          style={{ height: '32px', padding: '0 10px', fontSize: '14px', fontWeight: 700, color: '#00f0ff' }}
          onClick={() => {
            setAirportQuery('');
            setAirportModalOpen(true);
          }}
        >
          {icao || '----'} ▾
        </button>

        {/* Chart Drawer Toggle */}
        <button
          type="button"
          class={`axis-pill-btn ${drawerOpen ? 'selected' : ''}`}
          style={{
            height: '32px',
            padding: '0 9px',
            fontSize: '12.5px',
            fontWeight: 600,
            maxWidth: '175px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          onClick={() => setDrawerOpen((v) => !v)}
          title="Select Chart Plate"
        >
          {selectedChart ? `${selectedChart.indexNumber} ${selectedChart.name}` : 'Select Chart'}
        </button>

        {/* AIRAC Cycle Badge */}
        <span
          style={{
            padding: '3px 7px',
            borderRadius: '4px',
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '0.03em',
            background: isNavigraphActive ? 'rgba(40, 210, 80, 0.16)' : 'rgba(0, 220, 255, 0.14)',
            border: `1px solid ${isNavigraphActive ? '#3fe64a' : '#2a8ab8'}`,
            color: isNavigraphActive ? '#4dff5a' : '#78e8ff',
          }}
          title={`AIRAC ${airacBadge} (${airportData?.airacEffectiveDate ?? status?.airacEffectiveDate ?? ''} to ${airportData?.airacExpiresDate ?? status?.airacExpiresDate ?? ''})`}
        >
          {isNavigraphActive ? `JEPP ${airacBadge}` : `FAA ${airacBadge}`}
        </span>

        <div style={{ flex: 1 }} />

        {/* Day / Night Theme Toggle */}
        <button
          type="button"
          class={`axis-pill-btn ${theme === 'night' ? 'cyan-outline' : ''}`}
          style={{ height: '32px', padding: '0 8px', fontSize: '12px', fontWeight: 600 }}
          onClick={() => setTheme((t) => (t === 'night' ? 'day' : 'night'))}
          title="Toggle Day / Night Chart Theme"
        >
          {theme === 'night' ? 'Night' : 'Day'}
        </button>

        {/* Zoom Controls (for PNG charts) */}
        {selectedChart?.format === 'png' && (
          <>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ height: '32px', width: '30px', padding: 0, fontSize: '16px' }}
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.25).toFixed(2))))}
              title="Zoom Out"
            >
              −
            </button>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ height: '32px', width: '30px', padding: 0, fontSize: '16px' }}
              onClick={() => setZoom((z) => Math.min(4.0, Number((z + 0.25).toFixed(2))))}
              title="Zoom In"
            >
              +
            </button>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ height: '32px', padding: '0 7px', fontSize: '12px' }}
              onClick={() => setRotDeg((r) => (r + 90) % 360)}
              title="Rotate 90°"
            >
              ↻
            </button>
          </>
        )}

        {/* Navigraph Account Button */}
        <button
          type="button"
          class={`axis-pill-btn ${status?.signedIn ? 'selected' : 'cyan-outline'}`}
          style={{
            height: '32px',
            padding: '0 9px',
            fontSize: '12px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
          }}
          onClick={() => setNavigraphModalOpen(true)}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: status?.signedIn ? '#3fe64a' : '#00f0ff',
            }}
          />
          <span>{status?.signedIn ? 'Navigraph' : 'Sign In'}</span>
        </button>
      </div>

      {/* Category Quick Tabs Bar (Airport | SID | STAR | Approach | Ref) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(5, 1fr)',
          gap: '3px',
          padding: '4px 6px',
          background: '#0d1016',
          borderBottom: '1px solid #232833',
          flexShrink: 0,
        }}
      >
        {CAT_TABS.map((tab) => {
          const count = chartsByCat[tab.id].length;
          const isAct = activeCat === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              class={`axis-pill-btn ${isAct ? 'selected' : ''}`}
              style={{
                height: '30px',
                fontSize: '12px',
                fontWeight: 600,
                opacity: count === 0 && !isAct ? 0.55 : 1,
                padding: '0 4px',
              }}
              onClick={() => {
                setActiveCat(tab.id);
                setDrawerOpen(true);
                if (chartsByCat[tab.id].length > 0 && selectedChart?.category !== tab.id) {
                  setSelectedChartId(chartsByCat[tab.id][0].id);
                }
              }}
            >
              {tab.label} {count > 0 ? `(${count})` : ''}
            </button>
          );
        })}
      </div>

      {/* Navigraph Bounding-Box Inset Zoom Strip (Full | Planview | Profile | Minimums | Header) */}
      {selectedChart?.format === 'png' && selectedChart.boundingBoxes && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            background: '#0a0d12',
            borderBottom: '1px solid #1e232c',
            flexShrink: 0,
          }}
        >
          {(
            [
              { id: 'FULL', label: 'Full', ok: true },
              { id: 'PLAN', label: 'Planview', ok: Boolean(selectedChart.boundingBoxes.planview) },
              { id: 'PROFILE', label: 'Profile', ok: Boolean(selectedChart.boundingBoxes.profile) },
              { id: 'MIN', label: 'Minimums', ok: Boolean(selectedChart.boundingBoxes.minimums) },
              { id: 'HEADER', label: 'Header', ok: Boolean(selectedChart.boundingBoxes.header) },
            ] as const
          )
            .filter((b) => b.ok)
            .map((btn) => (
              <button
                key={btn.id}
                type="button"
                class={`axis-pill-btn ${activeInset === btn.id ? 'cyan-outline' : ''}`}
                style={{ height: '26px', padding: '0 9px', fontSize: '11.5px', fontWeight: 600 }}
                onClick={() => focusInset(btn.id)}
              >
                {btn.label}
              </button>
            ))}

          <div style={{ flex: 1 }} />
          {ownshipOverlay ? (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: ownshipOverlay.inBounds ? '#3fe64a' : '#ffbe00',
              }}
            >
              {ownshipOverlay.inBounds ? '● OWNSHIP ON CHART' : '○ OWNSHIP OFF CHART'}
            </span>
          ) : (
            <span style={{ fontSize: '11px', color: '#8f98a6' }}>NOT GEOREFERENCED</span>
          )}
        </div>
      )}

      {/* Main Chart Viewport */}
      <div
        ref={viewportRef}
        style={{
          flex: 1,
          minHeight: 0,
          position: 'relative',
          overflow: 'hidden',
          background: theme === 'night' ? '#07090e' : '#e7eaef',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: selectedChart?.format === 'png' ? 'grab' : 'default',
        }}
        onWheel={(e) => {
          if (selectedChart?.format !== 'png') return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.18 : -0.18;
          setZoom((z) => Math.max(0.6, Math.min(4.0, Number((z + delta).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          if (selectedChart?.format !== 'png') return;
          dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, origX: panX, origY: panY };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          setPanX(dragRef.current.origX + (e.clientX - dragRef.current.startX));
          setPanY(dragRef.current.origY + (e.clientY - dragRef.current.startY));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
        }}
      >
        {loadingCharts && (
          <div style={{ color: '#00f0ff', fontSize: '14px', fontWeight: 600 }}>
            Loading AIRAC {airacBadge} charts for {icao}…
          </div>
        )}

        {!loadingCharts && !selectedChart && (
          <div
            class="axis-card"
            style={{
              maxWidth: '340px',
              padding: '16px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              alignItems: 'center',
            }}
          >
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#ffffff' }}>
              No Charts Available for {icao}
            </div>
            <div style={{ fontSize: '12.5px', color: '#cfd4dc', lineHeight: 1.4 }}>
              {airportData?.note ??
                'Sign in with your Navigraph subscription to view current AIRAC geo-referenced Jeppesen charts worldwide.'}
            </div>
            <button
              type="button"
              class="axis-pill-btn selected"
              style={{ height: '42px', padding: '0 18px', fontSize: '14px', fontWeight: 600 }}
              onClick={() => setNavigraphModalOpen(true)}
            >
              Connect Navigraph Subscription
            </button>
          </div>
        )}

        {/* Navigraph High-Res Geo-Referenced PNG Plate + Live Ownship Overlay */}
        {!loadingCharts && selectedChart && selectedChart.format === 'png' && mediaUrl && (
          <div
            style={{
              position: 'relative',
              transform: `translate(${panX}px, ${panY}px) scale(${zoom}) rotate(${rotDeg}deg)`,
              transformOrigin: 'center center',
              transition: dragRef.current.active ? 'none' : 'transform 120ms ease-out',
              maxWidth: '100%',
              maxHeight: '100%',
              display: 'inline-flex',
              userSelect: 'none',
            }}
          >
            <img
              src={mediaUrl}
              alt={`${selectedChart.icao} ${selectedChart.name}`}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget;
                setImgNatural({ w: img.naturalWidth, h: img.naturalHeight });
              }}
              style={{
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                display: 'block',
                boxShadow: '0 6px 26px rgba(0, 0, 0, 0.7)',
              }}
            />

            {/* Live Geo-Referenced Garmin Ownship Airplane Symbol */}
            {ownshipOverlay && ownshipOverlay.inBounds && (
              <div
                style={{
                  position: 'absolute',
                  left: `${ownshipOverlay.leftPct.toFixed(3)}%`,
                  top: `${ownshipOverlay.topPct.toFixed(3)}%`,
                  transform: `translate(-50%, -50%) rotate(${ownshipOverlay.headingDeg.toFixed(1)}deg)`,
                  pointerEvents: 'none',
                  zIndex: 10,
                }}
              >
                <svg width="30" height="30" viewBox="-15 -15 30 30">
                  <circle cx="0" cy="0" r="12" fill="rgba(242, 101, 255, 0.16)" stroke="#f265ff" stroke-width="1.2" />
                  <path
                    d="M0,-11 L2.4,-2.5 L11,1.5 L11,3.8 L2.4,2.0 L1.8,7.8 L5.2,10.0 L5.2,11.6 L0,10.0 L-5.2,11.6 L-5.2,10.0 L-1.8,7.8 L-2.4,2.0 L-11,3.8 L-11,1.5 L-2.4,-2.5 Z"
                    fill="#f265ff"
                    stroke="#000000"
                    stroke-width="1.2"
                  />
                </svg>
              </div>
            )}
          </div>
        )}

        {/* FAA d-TPP Current-AIRAC PDF Plate Fallback */}
        {!loadingCharts && selectedChart && selectedChart.format === 'pdf' && mediaUrl && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: theme === 'night' ? '#07090e' : '#1b1e24' }}>
            <div style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', background: theme === 'night' ? '#07090e' : '#2a2e36' }}>
              <iframe
                key={mediaUrl}
                src={`${mediaUrl}#toolbar=0&navpanes=0&scrollbar=0&view=Fit`}
                title={`${selectedChart.icao} ${selectedChart.name}`}
                style={{
                  height: '100%',
                  width: '100%',
                  maxWidth: '410px',
                  border: 'none',
                  background: '#ffffff',
                  filter: theme === 'night' ? 'invert(0.92) hue-rotate(180deg) contrast(1.08)' : 'none',
                }}
              />
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '5px 10px',
                background: '#11161f',
                borderTop: '1px solid #283140',
                fontSize: '11.5px',
                color: '#cfd4dc',
              }}
            >
              <span>
                FAA d-TPP AIRAC <strong style={{ color: '#00f0ff' }}>{airacBadge}</strong> · {selectedChart.name}
              </span>
              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                style={{ height: '24px', padding: '0 8px', fontSize: '11px', fontWeight: 700 }}
                onClick={() => setNavigraphModalOpen(true)}
              >
                Upgrade to Geo-Ref Navigraph
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Chart Plate Selector Drawer */}
        {drawerOpen && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(4, 6, 10, 0.72)',
              zIndex: 25,
              display: 'flex',
              justifyContent: 'flex-start',
            }}
            onClick={() => setDrawerOpen(false)}
          >
            <div
              class="axis-trainer-modal"
              style={{
                width: '320px',
                maxWidth: '88%',
                height: '100%',
                borderRadius: '0 10px 10px 0',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '4px', borderBottom: '1px solid #2b313c' }}>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#00f0ff' }}>
                    {icao} · {CAT_TABS.find((t) => t.id === activeCat)?.label}
                  </div>
                  <div style={{ fontSize: '11px', color: '#9ea5b0' }}>
                    {airportData?.airportName ?? `AIRAC ${airacBadge}`}
                  </div>
                </div>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                  onClick={() => setDrawerOpen(false)}
                >
                  Close
                </button>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                {chartsByCat[activeCat].length === 0 ? (
                  <div style={{ fontSize: '13px', color: '#8f98a6', padding: '14px 6px', textAlign: 'center' }}>
                    No {CAT_TABS.find((t) => t.id === activeCat)?.label} charts for {icao}.
                  </div>
                ) : (
                  chartsByCat[activeCat].map((ch) => {
                    const isSel = selectedChart?.id === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        class={`axis-menu-row ${isSel ? 'focused' : ''}`}
                        style={{
                          height: 'auto',
                          minHeight: '44px',
                          padding: '7px 10px',
                          textAlign: 'left',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                        onClick={() => {
                          setSelectedChartId(ch.id);
                          setDrawerOpen(false);
                        }}
                      >
                        <span style={{ fontSize: '12px', fontWeight: 700, color: '#00f0ff', minWidth: '42px' }}>
                          {ch.indexNumber}
                        </span>
                        <span style={{ flex: 1, fontSize: '13.5px', fontWeight: 500, color: '#ffffff' }}>
                          {ch.name}
                        </span>
                        {ch.isGeoreferenced && (
                          <span style={{ fontSize: '10px', fontWeight: 700, color: '#3fe64a' }}>GEO</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Garmin AXIS Airport Picker Modal (100% AxisTouchKeyboard — ZERO native <input>!) */}
      {airportModalOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(4, 6, 10, 0.72)',
            zIndex: 40,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '12px',
          }}
          onClick={() => setAirportModalOpen(false)}
        >
          <div
            class="axis-trainer-modal"
            style={{ width: '430px', maxWidth: '100%', padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
              <button type="button" class="axis-modal-back-btn" onClick={() => setAirportModalOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Select Chart Airport</span>
              <span style={{ width: '26px' }} />
            </div>

            <AxisTouchKeyboard
              value={airportQuery}
              maxLength={4}
              compact={true}
              placeholder="KBVS"
              onChange={(next) => setAirportQuery(next.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              onEnter={() => {
                if (airportQuery.length >= 3) {
                  setIcao(airportQuery);
                  setUserPickedIcao(true);
                  setAirportModalOpen(false);
                }
              }}
            />

            {quickAirports.length > 0 && (
              <div>
                <div style={{ fontSize: '11.5px', color: '#9ea5b0', fontWeight: 700, marginBottom: '5px' }}>
                  ACTIVE ROUTE &amp; NEAREST AIRPORTS
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {quickAirports.map((qa) => (
                    <button
                      key={qa.icao}
                      type="button"
                      class={`axis-pill-btn ${qa.icao === icao ? 'selected' : ''}`}
                      style={{ height: '42px', flexDirection: 'column', gap: '1px', padding: '2px' }}
                      onClick={() => {
                        setIcao(qa.icao);
                        setUserPickedIcao(true);
                        setAirportModalOpen(false);
                      }}
                    >
                      <span style={{ fontSize: '14px', fontWeight: 700 }}>{qa.icao}</span>
                      <span style={{ fontSize: '9.5px', color: '#00f0ff' }}>{qa.tag}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Garmin AXIS Navigraph Subscription & OAuth2 PKCE Device-Flow QR Modal */}
      {navigraphModalOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(4, 6, 10, 0.72)',
            zIndex: 40,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '12px',
          }}
          onClick={() => setNavigraphModalOpen(false)}
        >
          <div
            class="axis-trainer-modal"
            style={{
              width: '448px',
              maxWidth: '100%',
              maxHeight: '96%',
              overflowY: 'auto',
              padding: '12px 14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
              <button type="button" class="axis-modal-back-btn" onClick={() => setNavigraphModalOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Navigraph Charts &amp; AIRAC</span>
              <span style={{ width: '26px' }} />
            </div>

            {/* AIRAC Cycle Banner */}
            <div
              class="axis-card"
              style={{
                padding: '9px 12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>ACTIVE AIRAC CYCLE</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#00f0ff' }}>
                  AIRAC {status?.airacCycle ?? airacBadge}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '11.5px', color: '#cfd4dc' }}>
                <div>Eff: {status?.airacEffectiveDate ?? '----'}</div>
                <div>Exp: {status?.airacExpiresDate ?? '----'}</div>
              </div>
            </div>

            {/* Signed-In State */}
            {status?.signedIn ? (
              <div class="axis-card" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '15px', fontWeight: 700, color: '#3fe64a' }}>
                    ● Connected: {status.username}
                  </span>
                  <span style={{ fontSize: '11.5px', color: '#cfd4dc' }}>
                    {status.subscriptions.map((s) => s.toUpperCase()).join(' · ') || 'STANDARD'}
                  </span>
                </div>
                <div style={{ fontSize: '12.5px', color: '#cfd4dc' }}>
                  {status.hasChartsSub
                    ? 'Jeppesen worldwide geo-referenced Day/Night charts are active.'
                    : 'Navigraph Charts subscription required for Jeppesen plates (FAA US fallback active).'}
                </div>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '42px', fontSize: '14px', color: '#ff7070' }}
                  disabled={authBusy}
                  onClick={() => void signOutNavigraph()}
                >
                  Sign Out of Navigraph
                </button>
              </div>
            ) : status?.pendingAuth ? (
              /* Active OAuth2 Device Flow with Scannable SVG QR Code */
              <div
                class="axis-card"
                style={{
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '10px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '13.5px', color: '#ffffff', fontWeight: 600 }}>
                  Scan QR Code or Visit <span style={{ color: '#00f0ff' }}>{status.pendingAuth.verificationUri}</span>
                </div>
                <QrMatrixSvg matrix={status.pendingAuth.qrMatrix} size={172} />
                <div
                  style={{
                    fontSize: '28px',
                    fontWeight: 800,
                    letterSpacing: '0.14em',
                    color: '#00f0ff',
                    background: '#0b0f17',
                    border: '1px solid #2b4e70',
                    borderRadius: '6px',
                    padding: '6px 18px',
                  }}
                >
                  {status.pendingAuth.userCode}
                </div>
                <div style={{ fontSize: '12px', color: '#9ea5b0' }}>
                  Waiting for Navigraph authorization (OAuth2 PKCE)…
                </div>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '38px', padding: '0 22px', fontSize: '13.5px' }}
                  onClick={() => void cancelNavigraphAuth()}
                >
                  Cancel Sign-In
                </button>
              </div>
            ) : (
              /* Not Signed In Yet */
              <div class="axis-card" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {status?.configured ? (
                  <>
                    <div style={{ fontSize: '13px', color: '#cfd4dc', lineHeight: 1.4 }}>
                      Navigraph API client configured ({status.credentialSource === 'env' ? 'environment' : 'saved'}). Tap below to generate your OAuth2 QR code and sign in with your Navigraph subscription.
                    </div>
                    <button
                      type="button"
                      class="axis-pill-btn selected"
                      style={{ height: '48px', fontSize: '16px', fontWeight: 700 }}
                      disabled={authBusy}
                      onClick={() => void startNavigraphSignIn()}
                    >
                      {authBusy ? 'Starting Navigraph Auth…' : 'Sign In with Navigraph'}
                    </button>
                  </>
                ) : (
                  <div style={{ fontSize: '12.5px', color: '#cfd4dc', lineHeight: 1.45 }}>
                    To link your <strong style={{ color: '#ffffff' }}>Navigraph Unlimited</strong> subscription, set{' '}
                    <span style={{ color: '#00f0ff', fontFamily: 'monospace' }}>NAVIGRAPH_CLIENT_ID</span> &amp;{' '}
                    <span style={{ color: '#00f0ff', fontFamily: 'monospace' }}>NAVIGRAPH_CLIENT_SECRET</span> before launching the bridge, or enter your Navigraph Developer API credentials below:
                  </div>
                )}

                {/* Garmin Touch Credential Rows (ZERO native <input>!) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <button
                    type="button"
                    class={`axis-menu-row ${editingField === 'id' ? 'focused' : ''}`}
                    style={{ height: '40px', padding: '0 10px' }}
                    onClick={() => setEditingField(editingField === 'id' ? null : 'id')}
                  >
                    <span style={{ fontSize: '13px', color: '#cfd4dc' }}>Client ID</span>
                    <span style={{ fontSize: '12.5px', color: '#00f0ff', fontFamily: 'monospace' }}>
                      {clientIdDraft ? `${clientIdDraft.slice(0, 14)}${clientIdDraft.length > 14 ? '…' : ''}` : status?.configured ? '(Configured)' : 'Tap to Enter'}
                    </span>
                  </button>
                  <button
                    type="button"
                    class={`axis-menu-row ${editingField === 'secret' ? 'focused' : ''}`}
                    style={{ height: '40px', padding: '0 10px' }}
                    onClick={() => setEditingField(editingField === 'secret' ? null : 'secret')}
                  >
                    <span style={{ fontSize: '13px', color: '#cfd4dc' }}>Client Secret</span>
                    <span style={{ fontSize: '12.5px', color: '#00f0ff', fontFamily: 'monospace' }}>
                      {clientSecretDraft ? `••••${clientSecretDraft.slice(-4)}` : status?.configured ? '(Configured)' : 'Tap to Enter'}
                    </span>
                  </button>
                </div>

                {editingField === 'id' && (
                  <GarminSecretTouchEditor
                    label="NAVIGRAPH CLIENT ID"
                    value={clientIdDraft}
                    onChange={setClientIdDraft}
                    onDone={() => setEditingField('secret')}
                  />
                )}
                {editingField === 'secret' && (
                  <GarminSecretTouchEditor
                    label="NAVIGRAPH CLIENT SECRET"
                    value={clientSecretDraft}
                    masked={true}
                    onChange={setClientSecretDraft}
                    onDone={() => setEditingField(null)}
                  />
                )}

                {clientIdDraft.trim() && clientSecretDraft.trim() && (
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ height: '42px', fontSize: '14px', fontWeight: 700 }}
                    disabled={authBusy}
                    onClick={() => void saveNavigraphCreds()}
                  >
                    Save Navigraph API Credentials
                  </button>
                )}
              </div>
            )}

            {status?.lastError && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: '6px',
                  background: 'rgba(255, 60, 50, 0.14)',
                  border: '1px solid #ff4d44',
                  color: '#ffb0aa',
                  fontSize: '12px',
                }}
              >
                {status.lastError}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
