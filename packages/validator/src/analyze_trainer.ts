import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

function resizeBilinear(src: PNG, targetW: number, targetH: number): PNG {
  const dst = new PNG({ width: targetW, height: targetH });
  for (let y = 0; y < targetH; y++) {
    const sy = (y * (src.height - 1)) / Math.max(1, targetH - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < targetW; x++) {
      const sx = (x * (src.width - 1)) / Math.max(1, targetW - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const fx = sx - x0;

      const di = (y * targetW + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const c00 = src.data[(y0 * src.width + x0) * 4 + ch];
        const c10 = src.data[(y0 * src.width + x1) * 4 + ch];
        const c01 = src.data[(y1 * src.width + x0) * 4 + ch];
        const c11 = src.data[(y1 * src.width + x1) * 4 + ch];
        const top = c00 + (c10 - c00) * fx;
        const bot = c01 + (c11 - c01) * fx;
        dst.data[di + ch] = Math.round(top + (bot - top) * fy);
      }
      dst.data[di + 3] = 255;
    }
  }
  return dst;
}

function cropPng(src: PNG, x: number, y: number, w: number, h: number): PNG {
  const dst = new PNG({ width: w, height: h });
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const si = ((y + r) * src.width + (x + c)) * 4;
      const di = (r * w + c) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = 255;
    }
  }
  return dst;
}

function getPx(png: PNG, x: number, y: number): [number, number, number] {
  const i = (y * png.width + x) * 4;
  return [png.data[i], png.data[i + 1], png.data[i + 2]];
}

/**
 * Finds the active LCD bounds inside a full-bezel Garmin AXIS Trainer capture
 * by scanning from the bezel edges inward for the top CNS bar & bottom status strip.
 */
function findLcdBounds(png: PNG) {
  const w = png.width;
  const h = png.height;

  // Scan top-down near center-left (x = 20%..80%) to find the top of the CNS bar (first non-black row after GARMIN wordmark)
  // First find the pure black glass area below top bezel (> 8% of height)
  let topY = Math.floor(h * 0.11);
  for (let y = Math.floor(h * 0.1); y < Math.floor(h * 0.2); y++) {
    let bright = 0;
    for (let x = Math.floor(w * 0.05); x < Math.floor(w * 0.95); x += 4) {
      const [r, g, b] = getPx(png, x, y);
      if (r + g + b > 75) bright++;
    }
    if (bright > 40) {
      topY = y - 2;
      break;
    }
  }

  // Scan left-to-right at top CNS bar mid-height to find left/right edges of LCD
  const cnsMidY = topY + 24;
  let leftX = 0;
  for (let x = Math.floor(w * 0.02); x < Math.floor(w * 0.15); x++) {
    const [r, g, b] = getPx(png, x, cnsMidY);
    if (r + g + b > 55) {
      leftX = x - 2;
      break;
    }
  }

  let rightX = w - 1;
  for (let x = Math.floor(w * 0.98); x > Math.floor(w * 0.85); x--) {
    const [r, g, b] = getPx(png, x, cnsMidY);
    if (r + g + b > 55) {
      rightX = x + 2;
      break;
    }
  }

  // Scan bottom-up from bezel (85%..78%) for the bottom status strip ("Altitude ... Heading ... System")
  let bottomY = Math.floor(h * 0.83);
  for (let y = Math.floor(h * 0.85); y > Math.floor(h * 0.72); y--) {
    let bright = 0;
    for (let x = Math.floor(w * 0.45); x < Math.floor(w * 0.65); x += 2) {
      const [r, g, b] = getPx(png, x, y);
      if (r > 180 && g > 180 && b > 180) bright++;
    }
    if (bright > 15) {
      bottomY = y + 4;
      break;
    }
  }

  return { x: leftX, y: topY, w: rightX - leftX, h: bottomY - topY };
}

function measureSplitRegions(lcd: PNG) {
  const w = lcd.width;
  const h = lcd.height;

  // Find bottom of CNS bar (where blue sky starts around x = 35%)
  const skyProbeX = Math.floor(w * 0.35);
  let pfwTopY = 0;
  for (let y = 10; y < Math.floor(h * 0.25); y++) {
    const [r, g, b] = getPx(lcd, skyProbeX, y);
    if (b > 120 && r < 40) {
      pfwTopY = y;
      break;
    }
  }

  // Find left and right edge of PFW at y = pfwTopY + 40
  const rowY = pfwTopY + 40;
  let pfwLeftX = 0;
  for (let x = 0; x < Math.floor(w * 0.3); x++) {
    const [r, g, b] = getPx(lcd, x, rowY);
    if (b > 110 && r < 45) {
      pfwLeftX = x;
      break;
    }
  }

  let pfwRightX = w - 1;
  for (let x = pfwLeftX + 100; x < w; x++) {
    const [r, g, b] = getPx(lcd, x, rowY);
    if (r < 20 && g < 20 && b < 20) {
      pfwRightX = x;
      break;
    }
  }

  // Find bottom of PFW (where bottom status bar starts)
  let pfwBottomY = h - 1;
  for (let y = h - 1; y > Math.floor(h * 0.7); y--) {
    const [r, g, b] = getPx(lcd, pfwLeftX + 30, y);
    if (g > 45 || b > 45 || r > 45) {
      pfwBottomY = y;
      break;
    }
  }

  // Find horizon Y in PFW (white horizon line near center of PFW)
  const pfwCx = Math.floor((pfwLeftX + pfwRightX) * 0.5);
  let horizonY = 0;
  for (let y = pfwTopY + 40; y < pfwBottomY - 40; y++) {
    const [r, g, b] = getPx(lcd, pfwLeftX + 140, y);
    if (r > 210 && g > 210 && b > 210) {
      horizonY = y;
      break;
    }
  }

  // Sample exact sky RGB, ground RGB, FMA box height
  const skyRgb = getPx(lcd, pfwLeftX + 20, pfwTopY + 20);
  const gndRgb = getPx(lcd, pfwLeftX + 20, pfwBottomY - 20);
  const fmaRgb = getPx(lcd, pfwCx, pfwTopY + 12);

  return {
    lcdSize: { w, h, aspect: Number((w / h).toFixed(3)) },
    cnsBarHeightPx: pfwTopY,
    cnsBarHeightPct: Number(((pfwTopY / h) * 100).toFixed(2)),
    eisWidthPx: pfwLeftX,
    eisWidthPct: Number(((pfwLeftX / w) * 100).toFixed(2)),
    pfwRect: {
      x: pfwLeftX,
      y: pfwTopY,
      w: pfwRightX - pfwLeftX,
      h: pfwBottomY - pfwTopY,
      wPct: Number((((pfwRightX - pfwLeftX) / w) * 100).toFixed(2)),
    },
    mfwRect: {
      x: pfwRightX,
      w: w - pfwRightX,
      wPct: Number((((w - pfwRightX) / w) * 100).toFixed(2)),
    },
    bottomStatusHeightPx: h - pfwBottomY,
    bottomStatusHeightPct: Number((((h - pfwBottomY) / h) * 100).toFixed(2)),
    horizonRelPfwPct: horizonY ? Number((((horizonY - pfwTopY) / (pfwBottomY - pfwTopY)) * 100).toFixed(2)) : null,
    colors: { skyRgb, gndRgb, fmaRgb },
  };
}

const root = path.resolve(import.meta.dirname, '..');
const trainerSplit = PNG.sync.read(fs.readFileSync(path.join(root, 'captures/trainer/02_split_pfd.png')));
const oursFull = PNG.sync.read(fs.readFileSync(path.join(root, 'captures/ours_svt_v3.png')));

const lcdRect = findLcdBounds(trainerSplit);
const trainerLcd = cropPng(trainerSplit, lcdRect.x, lcdRect.y, lcdRect.w, lcdRect.h);
const measurements = measureSplitRegions(trainerLcd);

// Crop our active LCD area (above the 62px bottom bezel in our 1280x800 capture)
const oursLcd = cropPng(oursFull, 0, 0, oursFull.width, oursFull.height - 62);
const trainerScaled = resizeBilinear(trainerLcd, oursLcd.width, oursLcd.height);

// Produce 50/50 tinted overlay: Trainer in warm tint (R+G) vs Ours in cool tint (G+B) so any 1px offset jumps right out!
const overlay = new PNG({ width: oursLcd.width, height: oursLcd.height });
for (let i = 0; i < oursLcd.width * oursLcd.height; i++) {
  const p = i * 4;
  // Blend 55% trainer + 45% ours with subtle edge tinting
  const tr = trainerScaled.data[p];
  const tg = trainerScaled.data[p + 1];
  const tb = trainerScaled.data[p + 2];
  const or = oursLcd.data[p];
  const og = oursLcd.data[p + 1];
  const ob = oursLcd.data[p + 2];

  overlay.data[p] = Math.round(tr * 0.55 + or * 0.45);
  overlay.data[p + 1] = Math.round(tg * 0.55 + og * 0.45);
  overlay.data[p + 2] = Math.round(tb * 0.55 + ob * 0.45);
  overlay.data[p + 3] = 255;
}

fs.writeFileSync(path.join(root, 'captures/trainer_lcd_split.png'), PNG.sync.write(trainerScaled));
fs.writeFileSync(path.join(root, 'captures/overlay_split.png'), PNG.sync.write(overlay));

console.log(JSON.stringify({ trainerFullSize: { w: trainerSplit.width, h: trainerSplit.height }, lcdRect, measurements }, null, 2));
