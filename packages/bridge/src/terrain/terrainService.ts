import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';

export interface TerrainGridResponse {
  centerLat: number;
  centerLon: number;
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
  rows: number;
  cols: number;
  /** Row-major elevation in feet MSL (row 0 = latMax north -> row rows-1 = latMin south) */
  elevFt: number[];
  source: 'terrarium' | 'fallback';
}

const TILE_SIZE = 256;
const METERS_TO_FEET = 3.280839895;

function latLonToTileFloat(lat: number, lon: number, zoom: number): { tx: number; ty: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05, Math.min(85.05, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const tx = ((lon + 180) / 360) * n;
  const ty = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

/**
 * Clean-room worldwide DEM terrain service using public AWS Mapzen Terrarium PNG elevation tiles
 * (SRTM / Copernicus open terrain data, zero API key required) with persistent disk + RAM LRU cache.
 */
export class TerrainService {
  private readonly cacheDir: string;
  private readonly tileMemCache = new Map<string, Float32Array>();
  private readonly inflight = new Map<string, Promise<Float32Array | null>>();

  constructor(cacheDir = path.join(os.homedir(), '.axis-cache', 'terrain')) {
    this.cacheDir = cacheDir;
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  public async getElevationGrid(
    centerLat: number,
    centerLon: number,
    radiusNm: number,
    size = 48
  ): Promise<TerrainGridResponse> {
    const clampedRadius = Math.max(1.5, Math.min(80, radiusNm));
    const gridSize = Math.max(16, Math.min(128, Math.round(size)));

    // Choose tile zoom based on requested radius so near-field SVT gets ~35m/px zoom-12 precision
    const zoom = clampedRadius <= 4.5 ? 12 : clampedRadius <= 12 ? 10 : clampedRadius <= 35 ? 9 : 8;

    const dLat = clampedRadius / 60;
    const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));
    const dLon = clampedRadius / (60 * cosLat);

    const latMin = centerLat - dLat;
    const latMax = centerLat + dLat;
    const lonMin = centerLon - dLon;
    const lonMax = centerLon + dLon;

    // Identify all unique Terrarium tiles covering the bounding box
    const nw = latLonToTileFloat(latMax, lonMin, zoom);
    const se = latLonToTileFloat(latMin, lonMax, zoom);
    const minTileX = Math.floor(nw.tx);
    const maxTileX = Math.floor(se.tx);
    const minTileY = Math.floor(nw.ty);
    const maxTileY = Math.floor(se.ty);

    const tileCoords: Array<{ z: number; x: number; y: number }> = [];
    const n = Math.pow(2, zoom);
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        const wrappedX = ((tx % n) + n) % n;
        tileCoords.push({ z: zoom, x: wrappedX, y: ty });
      }
    }

    const loadedTiles = await Promise.all(
      tileCoords.map(async (c) => ({
        key: `${c.z}/${c.x}/${c.y}`,
        data: await this.getTile(c.z, c.x, c.y),
      }))
    );

    const tileMap = new Map<string, Float32Array>();
    for (const item of loadedTiles) {
      if (item.data) tileMap.set(item.key, item.data);
    }

    const hasRealData = tileMap.size > 0;
    const elevFt = new Array<number>(gridSize * gridSize);

    for (let r = 0; r < gridSize; r++) {
      const lat = latMax - (r / (gridSize - 1)) * (latMax - latMin);
      for (let c = 0; c < gridSize; c++) {
        const lon = lonMin + (c / (gridSize - 1)) * (lonMax - lonMin);
        if (hasRealData) {
          const tf = latLonToTileFloat(lat, lon, zoom);
          const tx = ((Math.floor(tf.tx) % n) + n) % n;
          const ty = Math.floor(tf.ty);
          const tile = tileMap.get(`${zoom}/${tx}/${ty}`);
          if (tile) {
            const px = Math.min(TILE_SIZE - 1, Math.max(0, Math.floor((tf.tx - Math.floor(tf.tx)) * TILE_SIZE)));
            const py = Math.min(TILE_SIZE - 1, Math.max(0, Math.floor((tf.ty - Math.floor(tf.ty)) * TILE_SIZE)));
            const meters = tile[py * TILE_SIZE + px];
            elevFt[r * gridSize + c] = Math.round(meters * METERS_TO_FEET);
            continue;
          }
        }
        elevFt[r * gridSize + c] = 0;
      }
    }

    return {
      centerLat,
      centerLon,
      latMin,
      latMax,
      lonMin,
      lonMax,
      rows: gridSize,
      cols: gridSize,
      elevFt,
      source: hasRealData ? 'terrarium' : 'fallback',
    };
  }

  private async getTile(z: number, x: number, y: number): Promise<Float32Array | null> {
    const key = `${z}/${x}/${y}`;
    const cached = this.tileMemCache.get(key);
    if (cached) return cached;

    const existing = this.inflight.get(key);
    if (existing) return existing;

    const promise = this.loadTileInternal(z, x, y, key).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, promise);
    return promise;
  }

  private async loadTileInternal(
    z: number,
    x: number,
    y: number,
    key: string
  ): Promise<Float32Array | null> {
    const diskPath = path.join(this.cacheDir, `${z}_${x}_${y}.png`);
    let pngBuf: Buffer | null = null;

    if (fs.existsSync(diskPath)) {
      try {
        pngBuf = fs.readFileSync(diskPath);
      } catch {
        pngBuf = null;
      }
    }

    if (!pngBuf) {
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        pngBuf = Buffer.from(await res.arrayBuffer());
        try {
          fs.writeFileSync(diskPath, pngBuf);
        } catch {
          // Ignore cache write errors
        }
      } catch {
        return null;
      }
    }

    try {
      const parsed = PNG.sync.read(pngBuf);
      const out = new Float32Array(TILE_SIZE * TILE_SIZE);
      for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
        const idx = i * 4;
        const r = parsed.data[idx];
        const g = parsed.data[idx + 1];
        const b = parsed.data[idx + 2];
        // Terrarium encoding: meters = (R * 256 + G + B / 256) - 32768
        out[i] = r * 256 + g + b / 256 - 32768;
      }
      // Keep memory cache bounded (~64 tiles ≈ 16 MB max)
      if (this.tileMemCache.size > 64) {
        const oldest = this.tileMemCache.keys().next().value;
        if (oldest) this.tileMemCache.delete(oldest);
      }
      this.tileMemCache.set(key, out);
      return out;
    } catch {
      return null;
    }
  }
}
