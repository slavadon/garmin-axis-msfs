import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type OverlayTileKind = 'roads' | 'labels' | 'nexrad';

/**
 * Local caching proxy for transparent cartographic overlay PNG tiles (highways/roads,
 * place names, and live NOAA IEM NEXRAD base reflectivity weather radar)
 * so both MSFS Coherent GT and iPad Safari render crisp overlays with zero CORS issues.
 */
export class TileProxyService {
  private readonly cacheDir: string;

  constructor(cacheDir = path.join(os.homedir(), '.axis-cache', 'tiles')) {
    this.cacheDir = cacheDir;
    fs.mkdirSync(path.join(this.cacheDir, 'roads'), { recursive: true });
    fs.mkdirSync(path.join(this.cacheDir, 'labels'), { recursive: true });
    fs.mkdirSync(path.join(this.cacheDir, 'nexrad'), { recursive: true });
  }

  public async getTile(kind: OverlayTileKind, z: number, x: number, y: number): Promise<Buffer | null> {
    if (z < 4 || z > 15 || x < 0 || y < 0) return null;
    const diskPath = path.join(this.cacheDir, kind, `${z}_${x}_${y}.png`);
    if (fs.existsSync(diskPath)) {
      try {
        // NEXRAD radar expires after 3 minutes; static roads/labels stay cached
        const st = fs.statSync(diskPath);
        if (kind !== 'nexrad' || Date.now() - st.mtimeMs < 180_000) {
          return fs.readFileSync(diskPath);
        }
      } catch {
        // Re-fetch
      }
    }

    const url =
      kind === 'roads'
        ? `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`
        : kind === 'nexrad'
          ? `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/${z}/${x}/${y}.png`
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
