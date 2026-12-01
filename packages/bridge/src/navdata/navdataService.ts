import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface NavRunway {
  leIdent: string;
  heIdent: string;
  lengthFt: number;
  widthFt: number;
  surface: string;
  leLat: number;
  leLon: number;
  heLat: number;
  heLon: number;
  leHeadingDeg: number;
}

export interface NavAirport {
  ident: string;
  name: string;
  type: 'large' | 'medium' | 'small' | 'heliport';
  towered: boolean;
  lat: number;
  lon: number;
  elevFt: number;
  longestRunwayFt: number;
  ctafMhz: number | null;
  towerMhz: number | null;
  atisMhz: number | null;
  runways: NavRunway[];
  distanceNm?: number;
  bearingDeg?: number;
}

export interface NavNavaid {
  ident: string;
  name: string;
  type: 'VOR' | 'VORTAC' | 'VOR-DME' | 'NDB' | 'DME';
  lat: number;
  lon: number;
  freqKhz: number;
  distanceNm?: number;
  bearingDeg?: number;
}

export interface NearbyNavdataResponse {
  ready: boolean;
  airports: NavAirport[];
  navaids: NavNavaid[];
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_NM = 3440.065;

function haversineNmAndBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { distNm: number; brgDeg: number } {
  const phi1 = lat1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const dPhi = (lat2 - lat1) * DEG2RAD;
  const dLam = (lon2 - lon1) * DEG2RAD;

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) * Math.sin(dLam / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distNm = EARTH_RADIUS_NM * c;

  const y = Math.sin(dLam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  const brgDeg = ((Math.atan2(y, x) * RAD2DEG) % 360 + 360) % 360;
  return { distNm, brgDeg };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const OURAIRPORTS_BASE = 'https://davidmegginson.github.io/ourairports-data';

/**
 * Worldwide open-data (OurAirports CC0) aviation navdata service with local disk cache
 * and fast 1-degree spatial grid indexing. Provides real airports, runway threshold geometry,
 * CTAF/Tower frequencies, and VOR/VORTAC/NDB navaids for the Moving Map, SVT, and Nearest App.
 */
export class NavdataService {
  private readonly cacheDir: string;
  private readonly airportCells = new Map<string, NavAirport[]>();
  private readonly navaidCells = new Map<string, NavNavaid[]>();
  private readonly allAirports: NavAirport[] = [];
  private readonly allNavaids: NavNavaid[] = [];
  private ready = false;
  private loadingPromise: Promise<void> | null = null;

  constructor(cacheDir = path.join(os.homedir(), '.axis-cache', 'navdata')) {
    this.cacheDir = cacheDir;
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  public initInBackground(): void {
    if (!this.loadingPromise) {
      this.loadingPromise = this.loadAll().catch((err) => {
        console.warn('[Navdata] Failed to initialize worldwide navdata:', err);
      });
    }
  }

  public async ensureReady(): Promise<void> {
    if (this.ready) return;
    if (!this.loadingPromise) this.initInBackground();
    await this.loadingPromise;
  }

  public queryNearby(
    lat: number,
    lon: number,
    radiusNm: number,
    maxAirports = 60,
    maxNavaids = 40
  ): NearbyNavdataResponse {
    if (!this.ready) {
      this.initInBackground();
      return { ready: false, airports: [], navaids: [] };
    }

    const dLat = Math.ceil(radiusNm / 60) + 1;
    const cosLat = Math.max(0.2, Math.cos(lat * DEG2RAD));
    const dLon = Math.ceil(radiusNm / (60 * cosLat)) + 1;
    const baseLat = Math.floor(lat);
    const baseLon = Math.floor(lon);

    const airports: NavAirport[] = [];
    const navaids: NavNavaid[] = [];

    for (let la = baseLat - dLat; la <= baseLat + dLat; la++) {
      for (let lo = baseLon - dLon; lo <= baseLon + dLon; lo++) {
        const key = `${la},${lo}`;
        const cellApts = this.airportCells.get(key);
        if (cellApts) {
          for (const apt of cellApts) {
            const { distNm, brgDeg } = haversineNmAndBearing(lat, lon, apt.lat, apt.lon);
            if (distNm <= radiusNm) {
              airports.push({
                ...apt,
                distanceNm: Number(distNm.toFixed(1)),
                bearingDeg: Math.round(brgDeg),
              });
            }
          }
        }
        const cellNavs = this.navaidCells.get(key);
        if (cellNavs) {
          for (const nav of cellNavs) {
            const { distNm, brgDeg } = haversineNmAndBearing(lat, lon, nav.lat, nav.lon);
            if (distNm <= radiusNm) {
              navaids.push({
                ...nav,
                distanceNm: Number(distNm.toFixed(1)),
                bearingDeg: Math.round(brgDeg),
              });
            }
          }
        }
      }
    }

    // ALWAYS prioritize local airports (<= 15 NM) first so SVT runways & Nearest NEVER drop the
    // aircraft's current airport when zoomed out on Moving Map / FPL / Nearest!
    airports.sort((a, b) => {
      const aLocal = (a.distanceNm ?? 999) <= 15;
      const bLocal = (b.distanceNm ?? 999) <= 15;
      if (aLocal !== bLocal) return aLocal ? -1 : 1;
      if (!aLocal && radiusNm > 25) {
        const rank = (t: NavAirport['type']) => (t === 'large' ? 0 : t === 'medium' ? 1 : t === 'small' ? 2 : 3);
        const rDiff = rank(a.type) - rank(b.type);
        if (rDiff !== 0) return rDiff;
      }
      return (a.distanceNm ?? 0) - (b.distanceNm ?? 0);
    });

    navaids.sort((a, b) => (a.distanceNm ?? 0) - (b.distanceNm ?? 0));

    return {
      ready: true,
      airports: airports.slice(0, maxAirports),
      navaids: navaids.slice(0, maxNavaids),
    };
  }

  public search(
    query: string,
    refLat: number,
    refLon: number,
    limit = 16
  ): Array<{
    ident: string;
    name: string;
    kind: 'AIRPORT' | 'NAVAID';
    lat: number;
    lon: number;
    elevFt?: number;
    distanceNm: number;
    bearingDeg: number;
    airport?: NavAirport;
    navaid?: NavNavaid;
  }> {
    const q = query.trim().toUpperCase();
    if (!this.ready || q.length < 1) return [];

    const exact: Array<{ score: number; dist: number; item: ReturnType<NavdataService['search']>[number] }> = [];
    for (const apt of this.allAirports) {
      const id = apt.ident.toUpperCase();
      let score = -1;
      if (id === q) score = 0;
      else if (id.startsWith(q)) score = 1;
      else if (q.length >= 3 && apt.name.toUpperCase().includes(q)) score = 3;
      if (score < 0) continue;

      const { distNm, brgDeg } = haversineNmAndBearing(refLat, refLon, apt.lat, apt.lon);
      exact.push({
        score,
        dist: distNm,
        item: {
          ident: apt.ident,
          name: apt.name,
          kind: 'AIRPORT',
          lat: apt.lat,
          lon: apt.lon,
          elevFt: apt.elevFt,
          distanceNm: Number(distNm.toFixed(1)),
          bearingDeg: Math.round(brgDeg),
          airport: apt,
        },
      });
    }

    for (const nav of this.allNavaids) {
      const id = nav.ident.toUpperCase();
      let score = -1;
      if (id === q) score = 0;
      else if (id.startsWith(q)) score = 2;
      if (score < 0) continue;

      const { distNm, brgDeg } = haversineNmAndBearing(refLat, refLon, nav.lat, nav.lon);
      exact.push({
        score,
        dist: distNm,
        item: {
          ident: nav.ident,
          name: `${nav.name} (${nav.type})`,
          kind: 'NAVAID',
          lat: nav.lat,
          lon: nav.lon,
          distanceNm: Number(distNm.toFixed(1)),
          bearingDeg: Math.round(brgDeg),
          navaid: nav,
        },
      });
    }

    exact.sort((a, b) => (a.score !== b.score ? a.score - b.score : a.dist - b.dist));
    return exact.slice(0, limit).map((e) => e.item);
  }

  private async fetchOrReadCsv(filename: string): Promise<string | null> {
    const localPath = path.join(this.cacheDir, filename);
    if (fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      // Cache for 30 days
      if (Date.now() - stat.mtimeMs < 30 * 24 * 3600 * 1000 && stat.size > 1000) {
        return fs.readFileSync(localPath, 'utf8');
      }
    }

    try {
      const res = await fetch(`${OURAIRPORTS_BASE}/${filename}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) return fs.existsSync(localPath) ? fs.readFileSync(localPath, 'utf8') : null;
      const text = await res.text();
      fs.writeFileSync(localPath, text, 'utf8');
      return text;
    } catch {
      return fs.existsSync(localPath) ? fs.readFileSync(localPath, 'utf8') : null;
    }
  }

  private async loadAll(): Promise<void> {
    const [aptsCsv, rwysCsv, freqsCsv, navsCsv] = await Promise.all([
      this.fetchOrReadCsv('airports.csv'),
      this.fetchOrReadCsv('runways.csv'),
      this.fetchOrReadCsv('airport-frequencies.csv'),
      this.fetchOrReadCsv('navaids.csv'),
    ]);

    if (!aptsCsv) return;

    const byIdent = new Map<string, NavAirport>();
    const aptLines = aptsCsv.split(/\r?\n/);
    for (let i = 1; i < aptLines.length; i++) {
      const line = aptLines[i];
      if (!line) continue;
      const cols = parseCsvLine(line);
      const rawType = cols[2];
      if (
        rawType !== 'large_airport' &&
        rawType !== 'medium_airport' &&
        rawType !== 'small_airport' &&
        rawType !== 'heliport'
      ) {
        continue;
      }
      const ident = cols[1];
      const name = cols[3];
      const lat = parseFloat(cols[4]);
      const lon = parseFloat(cols[5]);
      const elevFt = parseFloat(cols[6]) || 0;
      if (!ident || Number.isNaN(lat) || Number.isNaN(lon)) continue;

      const mappedType: NavAirport['type'] =
        rawType === 'large_airport'
          ? 'large'
          : rawType === 'medium_airport'
            ? 'medium'
            : rawType === 'heliport'
              ? 'heliport'
              : 'small';

      const apt: NavAirport = {
        ident,
        name: name.replace(/\s+(Airport|Municipal|Regional|Field|Airfield|International)$/i, '').trim() || name,
        type: mappedType,
        towered: mappedType === 'large' || mappedType === 'medium',
        lat,
        lon,
        elevFt: Math.round(elevFt),
        longestRunwayFt: 0,
        ctafMhz: null,
        towerMhz: null,
        atisMhz: null,
        runways: [],
      };
      byIdent.set(ident, apt);
    }

    // Attach runways (exact threshold coordinates for SVT 3D runways & close-zoom Moving Map!)
    if (rwysCsv) {
      const rwyLines = rwysCsv.split(/\r?\n/);
      for (let i = 1; i < rwyLines.length; i++) {
        const line = rwyLines[i];
        if (!line) continue;
        const cols = parseCsvLine(line);
        const closed = cols[7] === '1';
        if (closed) continue;
        const apt = byIdent.get(cols[2]);
        if (!apt) continue;
        const lengthFt = parseFloat(cols[3]) || 0;
        const widthFt = parseFloat(cols[4]) || 75;
        const surface = cols[5] || 'ASP';
        const leIdent = cols[8] || '';
        const leLat = parseFloat(cols[9]);
        const leLon = parseFloat(cols[10]);
        const leHdg = parseFloat(cols[12]) || 0;
        const heIdent = cols[14] || '';
        const heLat = parseFloat(cols[15]);
        const heLon = parseFloat(cols[16]);

        if (lengthFt > apt.longestRunwayFt) {
          apt.longestRunwayFt = Math.round(lengthFt);
        }

        if (!Number.isNaN(leLat) && !Number.isNaN(leLon) && !Number.isNaN(heLat) && !Number.isNaN(heLon)) {
          apt.runways.push({
            leIdent,
            heIdent,
            lengthFt: Math.round(lengthFt),
            widthFt: Math.round(widthFt),
            surface,
            leLat,
            leLon,
            heLat,
            heLon,
            leHeadingDeg: Math.round(leHdg),
          });
        }
      }
    }

    // Attach Tower / CTAF / ATIS frequencies
    if (freqsCsv) {
      const fLines = freqsCsv.split(/\r?\n/);
      for (let i = 1; i < fLines.length; i++) {
        const line = fLines[i];
        if (!line) continue;
        const cols = parseCsvLine(line);
        const apt = byIdent.get(cols[2]);
        if (!apt) continue;
        const fType = (cols[3] || '').toUpperCase();
        const mhz = parseFloat(cols[5]);
        if (Number.isNaN(mhz) || mhz < 108 || mhz > 137) continue;

        if (fType === 'TWR' || fType === 'TOWER') {
          apt.towered = true;
          if (!apt.towerMhz) apt.towerMhz = mhz;
        } else if (fType === 'CTAF' || fType === 'UNIC' || fType === 'UNICOM' || fType === 'MULTICOM') {
          if (!apt.ctafMhz) apt.ctafMhz = mhz;
        } else if (fType === 'ATIS' || fType === 'AWOS' || fType === 'ASOS') {
          if (!apt.atisMhz) apt.atisMhz = mhz;
        }
      }
    }

    // Index airports by 1°×1° grid cell
    this.allAirports.length = 0;
    for (const apt of byIdent.values()) {
      this.allAirports.push(apt);
      const key = `${Math.floor(apt.lat)},${Math.floor(apt.lon)}`;
      let cell = this.airportCells.get(key);
      if (!cell) {
        cell = [];
        this.airportCells.set(key, cell);
      }
      cell.push(apt);
    }

    // Load VOR/VORTAC/NDB navaids
    this.allNavaids.length = 0;
    if (navsCsv) {
      const nLines = navsCsv.split(/\r?\n/);
      for (let i = 1; i < nLines.length; i++) {
        const line = nLines[i];
        if (!line) continue;
        const cols = parseCsvLine(line);
        const ident = cols[2];
        const name = cols[3];
        const rawType = (cols[4] || '').toUpperCase();
        const freqKhz = parseFloat(cols[5]) || 0;
        const lat = parseFloat(cols[6]);
        const lon = parseFloat(cols[7]);
        if (!ident || Number.isNaN(lat) || Number.isNaN(lon)) continue;
        if (
          rawType !== 'VOR' &&
          rawType !== 'VORTAC' &&
          rawType !== 'VOR-DME' &&
          rawType !== 'NDB' &&
          rawType !== 'DME'
        ) {
          continue;
        }
        const key = `${Math.floor(lat)},${Math.floor(lon)}`;
        let cell = this.navaidCells.get(key);
        if (!cell) {
          cell = [];
          this.navaidCells.set(key, cell);
        }
        const navObj: NavNavaid = {
          ident,
          name,
          type: rawType as NavNavaid['type'],
          lat,
          lon,
          freqKhz: Math.round(freqKhz),
        };
        cell.push(navObj);
        this.allNavaids.push(navObj);
      }
    }

    this.ready = true;
    console.log(
      `[Navdata] Loaded ${byIdent.size} worldwide airports + runways + navaids into spatial index`
    );
  }
}
