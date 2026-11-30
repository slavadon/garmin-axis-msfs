import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

function resizeNearest(src: PNG, targetW: number, targetH: number): PNG {
  if (src.width === targetW && src.height === targetH) return src;
  const dst = new PNG({ width: targetW, height: targetH });
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / targetH));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / targetW));
      const si = (sy * src.width + sx) * 4;
      const di = (y * targetW + x) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = src.data[si + 3];
    }
  }
  return dst;
}

export interface DiffResult {
  width: number;
  height: number;
  mismatchedPixels: number;
  mismatchPct: number;
  diffPath: string;
}

export function compareScreenshots(
  refPath: string,
  actualPath: string,
  diffPath: string
): DiffResult {
  const refRaw = PNG.sync.read(fs.readFileSync(refPath));
  const actRaw = PNG.sync.read(fs.readFileSync(actualPath));

  const width = refRaw.width;
  const height = refRaw.height;
  const actAligned = resizeNearest(actRaw, width, height);
  const diff = new PNG({ width, height });

  const mismatchedPixels = pixelmatch(refRaw.data, actAligned.data, diff.data, width, height, {
    threshold: 0.15,
    includeAA: true,
  });

  fs.mkdirSync(path.dirname(diffPath), { recursive: true });
  fs.writeFileSync(diffPath, PNG.sync.write(diff));

  const mismatchPct = Number(((mismatchedPixels / (width * height)) * 100).toFixed(2));
  return { width, height, mismatchedPixels, mismatchPct, diffPath };
}

if (process.argv[1] && process.argv[1].endsWith('compare.js')) {
  const [, , refPath, actualPath, diffPath = 'captures/diff.png'] = process.argv;
  if (!refPath || !actualPath) {
    console.error('Usage: node dist/compare.js <trainer.png> <ours.png> [diff.png]');
    process.exit(1);
  }
  const result = compareScreenshots(refPath, actualPath, diffPath);
  console.log(JSON.stringify(result, null, 2));
}
