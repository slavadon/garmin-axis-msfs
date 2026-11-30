import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type OverlayTileKind = 'roads' | 'labels';

/**
 * Local caching proxy for transparent cartographic overlay PNG tiles (highways/roads & place names)
 * so both MSFS Coherent GT and iPad Safari render crisp cities, rivers, and highways over our
 * Garmin hypsometric DEM terrain with zero CORS issues and instant disk caching.
 */
export class TileProxyService {
  private readonly cacheDir: string;

  constructor(cacheDir = path.join(os.homedir(), '.axis-cache', 'tiles')) {
    this.cacheDir = cacheDir;
    fs.mkdirSync(path.join(this.cacheDir, 'roads'), { recursive: true });
    fs.mkdirSync(path.join(this.cacheDir, 'labels'), { recursive: true });
  }

  public async getTile(kind: OverlayTileKind, z: number, x: number, y: number): Promise<Buffer | null> {
    if (z < 4 || z > 15 || x < 0 || y < 0) return null;
    const diskPath = path.join(this.cacheDir, kind, `${z}_${x}_${y}.png`);
    if (fs.existsSync(diskPath)) {
      try {
        return fs.readFileSync(diskPath);
      } catch {
        // Re-fetch
      }
    }

    const url =
      kind === 'roads'
        ? `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`
        : `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`;

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      try {
        fs.writeFileSync(diskPath, buf);
      } catch {
        // Ignore write error
      }
      return buf;
    } catch {
      return null;
    }
  }
}
