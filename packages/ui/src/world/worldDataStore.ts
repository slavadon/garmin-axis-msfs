import type { MetarReport, NearbyWorldNavdata, TerrainGridData, TrafficTarget } from '@axis/protocol';

const DEG2RAD = Math.PI / 180;

export function wsUrlToHttpBase(wsUrl: string): string {
  try {
    const u = new URL(wsUrl);
    const proto = u.protocol === 'wss:' ? 'https:' : 'http:';
    return `${proto}//${u.host}`;
  } catch {
    return 'http://127.0.0.1:18116';
  }
}

/**
 * Fast bilinear terrain elevation lookup (feet MSL) from a single TerrainGridData snapshot.
 * Returns null if (lat, lon) lies outside the grid bounds.
 */
export function sampleGridElevFt(grid: TerrainGridData | null, lat: number, lon: number): number | null {
  if (!grid || grid.rows < 2 || grid.cols < 2 || grid.elevFt.length < grid.rows * grid.cols) {
    return null;
  }
  const u = (lon - grid.lonMin) / (grid.lonMax - grid.lonMin);
  const v = (grid.latMax - lat) / (grid.latMax - grid.latMin);
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;

  const fc = u * (grid.cols - 1);
  const fr = v * (grid.rows - 1);
  const c0 = Math.min(grid.cols - 2, Math.max(0, Math.floor(fc)));
  const r0 = Math.min(grid.rows - 2, Math.max(0, Math.floor(fr)));
  const dc = fc - c0;
  const dr = fr - r0;

  const e00 = grid.elevFt[r0 * grid.cols + c0];
  const e10 = grid.elevFt[r0 * grid.cols + c0 + 1];
  const e01 = grid.elevFt[(r0 + 1) * grid.cols + c0];
  const e11 = grid.elevFt[(r0 + 1) * grid.cols + c0 + 1];

  const top = e00 + (e10 - e00) * dc;
  const bot = e01 + (e11 - e01) * dc;
  return top + (bot - top) * dr;
}

export function sampleTerrainElevFt(grid: TerrainGridData | null, lat: number, lon: number): number {
  return sampleGridElevFt(grid, lat, lon) ?? 0;
}

/**
 * Dual-resolution terrain lookup: prefers high-res zoom-12 nearTerrain (~35m/px) when inside bounds,
 * falling back seamlessly to the wider far-field DEM grid.
 */
export function sampleBestElevFt(world: WorldSnapshot, lat: number, lon: number): number {
  if (world.nearTerrain && world.nearTerrain.source === 'terrarium') {
    const near = sampleGridElevFt(world.nearTerrain, lat, lon);
    if (near !== null) return near;
  }
  return sampleGridElevFt(world.terrain, lat, lon) ?? 0;
}

export function approxDistNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * 60;
  const dLon = (lon2 - lon1) * 60 * Math.cos(((lat1 + lat2) * 0.5) * DEG2RAD);
  return Math.hypot(dLat, dLon);
}

export interface WorldSnapshot {
  httpBase: string;
  terrain: TerrainGridData | null;
  nearTerrain: TerrainGridData | null;
  navdata: NearbyWorldNavdata;
  weather: MetarReport[];
  traffic: TrafficTarget[];
  version: number;
}

/**
 * Fetches and caches live worldwide dual-resolution DEM terrain grids (zoom 12 near + zoom 9 far)
 * and OurAirports + FAA Airspaces/Fixes navdata from @axis/bridge.
 */
export class WorldDataClient {
  private readonly httpBase: string;
  private snapshot: WorldSnapshot;
  private lastTerrainCenter: { lat: number; lon: number; radiusNm: number } | null = null;
  private lastNearCenter: { lat: number; lon: number } | null = null;
  private lastNavCenter: { lat: number; lon: number; radiusNm: number } | null = null;
  private lastLocalNavCenter: { lat: number; lon: number } | null = null;
  private localAirportsCache: NearbyWorldNavdata['airports'] = [];
  private terrainFetching = false;
  private nearFetching = false;
  private navFetching = false;
  private localNavFetching = false;
  private weatherFetching = false;
  private trafficFetching = false;
  private lastWeatherMs = 0;
  private lastWeatherKey = '';
  private lastTrafficMs = 0;
  private lastTrafficPos: { lat: number; lon: number } | null = null;
  private navRetryTimer: number | null = null;
  private listeners = new Set<(snap: WorldSnapshot) => void>();

  constructor(wsUrl: string) {
    this.httpBase = wsUrlToHttpBase(wsUrl);
    this.snapshot = {
      httpBase: this.httpBase,
      terrain: null,
      nearTerrain: null,
      navdata: { ready: false, airports: [], navaids: [], fixes: [], airspaces: [] },
      weather: [],
      traffic: [],
      version: 0,
    };
  }

  public getSnapshot(): WorldSnapshot {
    return this.snapshot;
  }

  public subscribe(fn: (snap: WorldSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public dispose(): void {
    if (this.navRetryTimer !== null) {
      window.clearTimeout(this.navRetryTimer);
      this.navRetryTimer = null;
    }
    this.listeners.clear();
  }

  public ensureFresh(lat: number, lon: number, mapRadiusNm = 15, altFt = 1000): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return;
    const reqRadius = Math.max(55, Math.min(95, mapRadiusNm * 2.2));

    // 1. Far-field DEM (22-70 NM) for Moving Map + distant SVT peaks
    const needsTerrain =
      !this.lastTerrainCenter ||
      approxDistNm(lat, lon, this.lastTerrainCenter.lat, this.lastTerrainCenter.lon) >
        Math.max(2.5, this.lastTerrainCenter.radiusNm * 0.25) ||
      Math.abs(reqRadius - this.lastTerrainCenter.radiusNm) > reqRadius * 0.35;

    if (needsTerrain && !this.terrainFetching) {
      this.terrainFetching = true;
      const tLat = lat;
      const tLon = lon;
      const url = `${this.httpBase}/api/terrain/grid?lat=${tLat.toFixed(5)}&lon=${tLon.toFixed(5)}&radiusNm=${reqRadius.toFixed(1)}&size=96`;
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<TerrainGridData>) : null))
        .then((grid) => {
          if (grid && grid.rows > 1) {
            this.lastTerrainCenter = { lat: tLat, lon: tLon, radiusNm: reqRadius };
            this.snapshot = { ...this.snapshot, terrain: grid, version: this.snapshot.version + 1 };
            this.emit();
          }
        })
        .catch(() => {})
        .finally(() => {
          this.terrainFetching = false;
        });
    }

    // 2. High-res zoom-12 near-field DEM (3.5 NM, ~35m/px) for smooth SVT on ground & final approach
    const needsNear =
      !this.lastNearCenter || approxDistNm(lat, lon, this.lastNearCenter.lat, this.lastNearCenter.lon) > 1.2;

    if (needsNear && !this.nearFetching) {
      this.nearFetching = true;
      const nLat = lat;
      const nLon = lon;
      const url = `${this.httpBase}/api/terrain/grid?lat=${nLat.toFixed(5)}&lon=${nLon.toFixed(5)}&radiusNm=3.5&size=80`;
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<TerrainGridData>) : null))
        .then((grid) => {
          if (grid && grid.rows > 1) {
            this.lastNearCenter = { lat: nLat, lon: nLon };
            this.snapshot = { ...this.snapshot, nearTerrain: grid, version: this.snapshot.version + 1 };
            this.emit();
          }
        })
        .catch(() => {})
        .finally(() => {
          this.nearFetching = false;
        });
    }

    // 3. Worldwide Airports, Runways, Navaids + FAA Airspaces & 5-Letter IFR Fixes
    const navRadius = Math.max(30, Math.min(75, mapRadiusNm * 1.8));
    const needsNav =
      !this.snapshot.navdata.ready ||
      !this.lastNavCenter ||
      approxDistNm(lat, lon, this.lastNavCenter.lat, this.lastNavCenter.lon) > 6 ||
      Math.abs(navRadius - this.lastNavCenter.radiusNm) > 15;

    if (needsNav && !this.navFetching) {
      this.navFetching = true;
      const tLat = lat;
      const tLon = lon;
      const url = `${this.httpBase}/api/navdata/nearby?lat=${tLat.toFixed(5)}&lon=${tLon.toFixed(5)}&radiusNm=${navRadius.toFixed(1)}&maxAirports=75&maxNavaids=45`;
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<NearbyWorldNavdata>) : null))
        .then((data) => {
          if (data) {
            if (data.ready) {
              this.lastNavCenter = { lat: tLat, lon: tLon, radiusNm: navRadius };
            } else if (this.navRetryTimer === null) {
              this.navRetryTimer = window.setTimeout(() => {
                this.navRetryTimer = null;
                this.ensureFresh(tLat, tLon, mapRadiusNm);
              }, 2500);
            }
            const incomingAirports = data.airports ?? [];
            const keepPrev = !data.ready && this.snapshot.navdata.airports.length > 0 && incomingAirports.length === 0;
            // Merge cached local airports (<= 12 NM) at the front so SVT runways never vanish on wide map zooms!
            const mergedAirports = keepPrev
              ? this.snapshot.navdata.airports
              : (() => {
                  const seen = new Set<string>();
                  const out: NearbyWorldNavdata['airports'] = [];
                  for (const a of this.localAirportsCache) {
                    if (!seen.has(a.ident)) {
                      seen.add(a.ident);
                      out.push(a);
                    }
                  }
                  for (const a of incomingAirports) {
                    if (!seen.has(a.ident)) {
                      seen.add(a.ident);
                      out.push(a);
                    }
                  }
                  return out;
                })();
            this.snapshot = {
              ...this.snapshot,
              navdata: keepPrev
                ? this.snapshot.navdata
                : {
                    ready: data.ready,
                    airports: mergedAirports,
                    navaids: data.navaids ?? [],
                    fixes: data.fixes ?? [],
                    airspaces: data.airspaces ?? [],
                  },
              version: this.snapshot.version + 1,
            };
            this.emit();
            this.maybeFetchWeather();
          }
        })
        .catch(() => {})
        .finally(() => {
          this.navFetching = false;
        });
    }

    // 3B. Dedicated local-radius (12 NM) airport/runway lock so SVT runways NEVER vanish when zoomed out!
    const needsLocalNav =
      !this.lastLocalNavCenter ||
      approxDistNm(lat, lon, this.lastLocalNavCenter.lat, this.lastLocalNavCenter.lon) > 3.0;
    if (needsLocalNav && !this.localNavFetching) {
      this.localNavFetching = true;
      const lLat = lat;
      const lLon = lon;
      const lUrl = `${this.httpBase}/api/navdata/nearby?lat=${lLat.toFixed(5)}&lon=${lLon.toFixed(5)}&radiusNm=12&maxAirports=25&maxNavaids=10`;
      fetch(lUrl)
        .then((r) => (r.ok ? (r.json() as Promise<NearbyWorldNavdata>) : null))
        .then((d) => {
          if (d?.ready && Array.isArray(d.airports) && d.airports.length > 0) {
            this.lastLocalNavCenter = { lat: lLat, lon: lLon };
            this.localAirportsCache = d.airports;
            const seen = new Set<string>(d.airports.map((a) => a.ident));
            const merged = [...d.airports, ...this.snapshot.navdata.airports.filter((a) => !seen.has(a.ident))];
            this.snapshot = {
              ...this.snapshot,
              navdata: { ...this.snapshot.navdata, ready: true, airports: merged },
              version: this.snapshot.version + 1,
            };
            this.emit();
          }
        })
        .catch(() => {})
        .finally(() => {
          this.localNavFetching = false;
        });
    }

    // 4. Live NOAA METAR / TAF Weather for nearby ICAO stations
    this.maybeFetchWeather();

    // 5. Live ADS-B Traffic (6s refresh or immediate if aircraft moved > 2 NM)
    const now = Date.now();
    const movedFar =
      !this.lastTrafficPos || approxDistNm(lat, lon, this.lastTrafficPos.lat, this.lastTrafficPos.lon) > 2.0;
    if (!this.trafficFetching && (movedFar || now - this.lastTrafficMs > 6_000)) {
      this.trafficFetching = true;
      this.lastTrafficMs = now;
      this.lastTrafficPos = { lat, lon };
      fetch(`${this.httpBase}/api/traffic?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&alt=${Math.round(altFt)}`)
        .then((r) => (r.ok ? (r.json() as Promise<{ targets?: TrafficTarget[] }>) : null))
        .then((d) => {
          if (d?.targets) {
            this.snapshot = { ...this.snapshot, traffic: d.targets, version: this.snapshot.version + 1 };
            this.emit();
          }
        })
        .catch(() => {})
        .finally(() => {
          this.trafficFetching = false;
        });
    }
  }

  private maybeFetchWeather(): void {
    const now = Date.now();
    if (this.weatherFetching || this.snapshot.navdata.airports.length === 0) return;
    const icaos = this.snapshot.navdata.airports
      .filter((a) => /^[A-Z]{4}$/.test(a.ident))
      .slice(0, 8)
      .map((a) => a.ident);
    const wxKey = icaos.join(',');
    if (icaos.length === 0) return;
    if (wxKey === this.lastWeatherKey && now - this.lastWeatherMs <= 60_000) return;

    this.weatherFetching = true;
    this.lastWeatherMs = now;
    this.lastWeatherKey = wxKey;
    fetch(`${this.httpBase}/api/weather?ids=${encodeURIComponent(wxKey)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ reports?: MetarReport[] }>) : null))
      .then((d) => {
        if (d?.reports && d.reports.length > 0) {
          this.snapshot = { ...this.snapshot, weather: d.reports, version: this.snapshot.version + 1 };
          this.emit();
        }
      })
      .catch(() => {})
      .finally(() => {
        this.weatherFetching = false;
      });
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.snapshot);
  }
}
