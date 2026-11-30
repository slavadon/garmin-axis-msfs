import type { NearbyWorldNavdata, TerrainGridData } from '@axis/protocol';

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
 * Fast bilinear terrain elevation lookup (feet MSL) from a TerrainGridData snapshot.
 */
export function sampleTerrainElevFt(grid: TerrainGridData | null, lat: number, lon: number): number {
  if (!grid || grid.rows < 2 || grid.cols < 2 || grid.elevFt.length < grid.rows * grid.cols) {
    return 0;
  }
  const u = (lon - grid.lonMin) / (grid.lonMax - grid.lonMin);
  const v = (grid.latMax - lat) / (grid.latMax - grid.latMin);
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;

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

export function approxDistNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * 60;
  const dLon = (lon2 - lon1) * 60 * Math.cos(((lat1 + lat2) * 0.5) * DEG2RAD);
  return Math.hypot(dLat, dLon);
}

export interface WorldSnapshot {
  terrain: TerrainGridData | null;
  navdata: NearbyWorldNavdata;
  version: number;
}

/**
 * Fetches and caches live worldwide DEM terrain grids and OurAirports navdata from @axis/bridge.
 * Shared across SVT (PFW), Moving Map (MFW), and Nearest Airports so zero redundant fetches occur.
 */
export class WorldDataClient {
  private readonly httpBase: string;
  private snapshot: WorldSnapshot = {
    terrain: null,
    navdata: { ready: false, airports: [], navaids: [] },
    version: 0,
  };
  private lastTerrainCenter: { lat: number; lon: number; radiusNm: number } | null = null;
  private lastNavCenter: { lat: number; lon: number; radiusNm: number } | null = null;
  private terrainFetching = false;
  private navFetching = false;
  private navRetryTimer: number | null = null;
  private listeners = new Set<(snap: WorldSnapshot) => void>();

  constructor(wsUrl: string) {
    this.httpBase = wsUrlToHttpBase(wsUrl);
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

  /**
   * Called periodically with the aircraft's live position and desired map radius.
   */
  public ensureFresh(lat: number, lon: number, mapRadiusNm = 24): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return;
    const reqRadius = Math.max(22, Math.min(70, mapRadiusNm * 1.45));

    const needsTerrain =
      !this.lastTerrainCenter ||
      approxDistNm(lat, lon, this.lastTerrainCenter.lat, this.lastTerrainCenter.lon) >
        Math.max(2.5, this.lastTerrainCenter.radiusNm * 0.25) ||
      Math.abs(reqRadius - this.lastTerrainCenter.radiusNm) > reqRadius * 0.35;

    if (needsTerrain && !this.terrainFetching) {
      this.terrainFetching = true;
      const targetLat = lat;
      const targetLon = lon;
      const url = `${this.httpBase}/api/terrain/grid?lat=${targetLat.toFixed(5)}&lon=${targetLon.toFixed(5)}&radiusNm=${reqRadius.toFixed(1)}&size=96`;
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<TerrainGridData>) : null))
        .then((grid) => {
          if (grid && grid.rows > 1) {
            this.lastTerrainCenter = { lat: targetLat, lon: targetLon, radiusNm: reqRadius };
            this.snapshot = {
              ...this.snapshot,
              terrain: grid,
              version: this.snapshot.version + 1,
            };
            this.emit();
          }
        })
        .catch(() => {
          // Keep previous terrain on transient error
        })
        .finally(() => {
          this.terrainFetching = false;
        });
    }

    const navRadius = Math.max(30, Math.min(85, mapRadiusNm * 1.8));
    const needsNav =
      !this.snapshot.navdata.ready ||
      !this.lastNavCenter ||
      approxDistNm(lat, lon, this.lastNavCenter.lat, this.lastNavCenter.lon) > 6 ||
      Math.abs(navRadius - this.lastNavCenter.radiusNm) > 15;

    if (needsNav && !this.navFetching) {
      this.navFetching = true;
      const targetLat = lat;
      const targetLon = lon;
      const url = `${this.httpBase}/api/navdata/nearby?lat=${targetLat.toFixed(5)}&lon=${targetLon.toFixed(5)}&radiusNm=${navRadius.toFixed(1)}&maxAirports=75&maxNavaids=45`;
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<NearbyWorldNavdata>) : null))
        .then((data) => {
          if (data) {
            if (data.ready) {
              this.lastNavCenter = { lat: targetLat, lon: targetLon, radiusNm: navRadius };
            } else if (this.navRetryTimer === null) {
              // Bridge is still downloading OurAirports CSVs on first run; retry in 2.5s
              this.navRetryTimer = window.setTimeout(() => {
                this.navRetryTimer = null;
                this.ensureFresh(targetLat, targetLon, mapRadiusNm);
              }, 2500);
            }
            this.snapshot = {
              ...this.snapshot,
              navdata: data,
              version: this.snapshot.version + 1,
            };
            this.emit();
          }
        })
        .catch(() => {
          // Ignore transient error
        })
        .finally(() => {
          this.navFetching = false;
        });
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.snapshot);
  }
}
