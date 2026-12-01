import type { AxisState, DisplayId } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { renderSvtLayer } from './SvtRenderer.js';

const DEG2RAD = Math.PI / 180;
const FONT = '"Bahnschrift SemiCondensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif';

function padHeading(deg: number): string {
  const n = ((Math.round(deg) % 360) + 360) % 360;
  const display = n === 0 ? 360 : n;
  return String(display).padStart(3, '0');
}

function normalizeDeltaDeg(target: number, current: number): number {
  let d = ((target - current + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Pure HTML5 Canvas 2D Garmin AXIS Primary Flight Window (PFW) renderer.
 * Modeled directly from Garmin AXIS Pilot's Guide (190-03123-01) figures:
 * - Full-bleed cobalt sky & warm umber earth ADI
 * - 3D-beveled white chevron aircraft symbol & magenta FD command bars
 * - Floating translucent navy AFCS FMA status box
 * - Floating glass Airspeed & Altimeter tapes with notched rolling-drum readouts
 * - Chamfered right-docked VSI tape with pointed black flag
 * - Floating circular radial-dark HSI with Turn Rate arc & HDG/DTK corner pills
 * Zero WebGL — 100% compatible with MSFS Coherent GT and iPad Safari.
 */
export function renderPfwCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AxisState,
  displayId: DisplayId,
  world?: WorldSnapshot,
  svtEnabled = true
): void {
  const t = state.telemetry;
  const bugs = state.bugs;
  const afcs = state.afcs;
  const airframe = state.airframe;
  const disp = state.displays[displayId];

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  // Exact 1:1 Trainer calibration measured from 11_map.png (566x640 PFD):
  const adiCy = height * 0.3333;
  const pxPerDegPitch = Math.max(8.5, height * 0.0176);

  // =========================================================================
  // 1. FULL-BLEED SKY & EARTH ADI + PITCH LADDER
  // =========================================================================
  const bankRad = -t.bankDeg * DEG2RAD;
  const pitchOffset = t.pitchDeg * pxPerDegPitch;

  ctx.save();
  ctx.translate(cx, adiCy);
  ctx.rotate(bankRad);
  ctx.translate(0, pitchOffset);

  const diag = Math.hypot(width, height) * 1.8;

  // Exact Garmin AXIS Trainer cobalt sky measured at [0, 87, 190]
  const skyGrad = ctx.createLinearGradient(0, -height * 0.55, 0, 0);
  skyGrad.addColorStop(0, '#0051b8');
  skyGrad.addColorStop(0.6, '#055ed1');
  skyGrad.addColorStop(1, '#126be6');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-diag, -diag, diag * 2, diag);

  // Ground gradient: rich Garmin SVT olive-green when SVT is active, classic umber brown when SVT is off
  const gndGrad = ctx.createLinearGradient(0, 0, 0, height * 0.85);
  if (svtEnabled && world && (world.terrain?.source === 'terrarium' || world.nearTerrain?.source === 'terrarium')) {
    gndGrad.addColorStop(0, '#5a6e34');
    gndGrad.addColorStop(0.45, '#465826');
    gndGrad.addColorStop(1, '#2b3816');
  } else {
    gndGrad.addColorStop(0, '#6a441e');
    gndGrad.addColorStop(0.5, '#553415');
    gndGrad.addColorStop(1, '#3d240d');
  }
  ctx.fillStyle = gndGrad;
  ctx.fillRect(-diag, 0, diag * 2, diag);

  // Crisp horizon line (black border + bright white core)
  ctx.fillStyle = '#000000';
  ctx.fillRect(-diag, -2.2, diag * 2, 4.4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-diag, -1.3, diag * 2, 2.6);
  ctx.restore();

  // 1B. TRUE PER-PIXEL VOXELSPACE 2.5D SYNTHETIC VISION
  if (svtEnabled && world) {
    renderSvtLayer(ctx, width, height, cx, adiCy, pxPerDegPitch, t, world);
  }

  // Exact 1:1 Trainer calibration measured from 11_map.png (566x640 PFD):
  const rollRadius = Math.min(width * 0.285, height * 0.252);
  const hsiR = Math.min(width * 0.285, height * 0.248);
  const hsiCy = height * 0.795;
  const hdgBoxW = 78;
  const hdgBoxH = 34;
  const hdgBoxTop = hsiCy - hsiR - 35;
  const latDevY = hdgBoxTop - 16;

  // Clip pitch ladder strictly inside the clear ADI window (below roll pointer, above NO DTK bar)
  const pitchClipTop = adiCy - rollRadius + 28;
  const pitchClipBot = Math.max(adiCy + 42, latDevY - 10);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - width * 0.22, pitchClipTop, width * 0.44, pitchClipBot - pitchClipTop);
  ctx.clip();

  ctx.translate(cx, adiCy);
  ctx.rotate(bankRad);
  ctx.translate(0, pitchOffset);

  ctx.font = `500 18px ${FONT}`;
  ctx.textBaseline = 'middle';

  for (let deg = -25; deg <= 25; deg += 2.5) {
    if (deg === 0) continue;
    const y = -deg * pxPerDegPitch;
    const isTen = deg % 10 === 0;
    const isFive = deg % 5 === 0 && !isTen;
    const halfLen = isTen ? 44 : isFive ? 28 : 13;
    const endTick = deg > 0 ? 5 : -5; // inward ticks pointing toward horizon (exact AXIS style!)

    ctx.lineCap = 'square';
    // Black halo
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-halfLen, y);
    ctx.lineTo(halfLen, y);
    if (isTen || isFive) {
      ctx.moveTo(-halfLen, y);
      ctx.lineTo(-halfLen, y + endTick);
      ctx.moveTo(halfLen, y);
      ctx.lineTo(halfLen, y + endTick);
    }
    ctx.stroke();

    // Crisp white bar
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-halfLen, y);
    ctx.lineTo(halfLen, y);
    if (isTen || isFive) {
      ctx.moveTo(-halfLen, y);
      ctx.lineTo(-halfLen, y + endTick);
      ctx.moveTo(halfLen, y);
      ctx.lineTo(halfLen, y + endTick);
    }
    ctx.stroke();

    if (isTen || isFive) {
      const label = String(Math.abs(deg));
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.strokeText(label, -halfLen - 8, y);
      ctx.fillText(label, -halfLen - 8, y);
      ctx.textAlign = 'left';
      ctx.strokeText(label, halfLen + 8, y);
      ctx.fillText(label, halfLen + 8, y);
    }
  }
  ctx.restore();

  // =========================================================================
  // 2. ROLL SCALE ARC + BANK POINTER + TRAPEZOIDAL SLIP/SKID
  // =========================================================================
  ctx.save();
  ctx.translate(cx, adiCy);

  // Arc halo + white arc
  ctx.lineWidth = 3.8;
  ctx.strokeStyle = '#000000';
  ctx.beginPath();
  ctx.arc(0, 0, rollRadius, -150 * DEG2RAD, -30 * DEG2RAD);
  ctx.stroke();

  ctx.lineWidth = 2.0;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, rollRadius, -150 * DEG2RAD, -30 * DEG2RAD);
  ctx.stroke();

  const rollTicks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
  for (const rDeg of rollTicks) {
    if (rDeg === 0) {
      // Fixed white downward apex triangle (Exact 02_split_pfd.png size!)
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, -rollRadius + 1);
      ctx.lineTo(-9, -rollRadius - 14);
      ctx.lineTo(9, -rollRadius - 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      continue;
    }
    const rad = (-90 + rDeg) * DEG2RAD;
    if (Math.abs(rDeg) === 45) {
      // Exact Garmin AXIS bold green ±45° ESP/Roll-limit ticks cutting across arc!
      const gx1 = Math.cos(rad) * (rollRadius - 8);
      const gy1 = Math.sin(rad) * (rollRadius - 8);
      const gx2 = Math.cos(rad) * (rollRadius + 11);
      const gy2 = Math.sin(rad) * (rollRadius + 11);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(gx1, gy1);
      ctx.lineTo(gx2, gy2);
      ctx.stroke();
      ctx.strokeStyle = '#00e600';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(gx1, gy1);
      ctx.lineTo(gx2, gy2);
      ctx.stroke();
      continue;
    }
    const len = Math.abs(rDeg) === 30 || Math.abs(rDeg) === 60 ? 14 : 9;
    const x1 = Math.cos(rad) * rollRadius;
    const y1 = Math.sin(rad) * rollRadius;
    const x2 = Math.cos(rad) * (rollRadius + len);
    const y2 = Math.sin(rad) * (rollRadius + len);

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Moving roll pointer + trapezoidal slip/skid bar (Exact 02_split_pfd.png size!)
  ctx.save();
  ctx.rotate(bankRad);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, -rollRadius + 2);
  ctx.lineTo(-9, -rollRadius + 16);
  ctx.lineTo(9, -rollRadius + 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const slipPx = Math.max(-22, Math.min(22, t.slipSkidBall * 22));
  ctx.beginPath();
  ctx.moveTo(-9 + slipPx, -rollRadius + 18);
  ctx.lineTo(9 + slipPx, -rollRadius + 18);
  ctx.lineTo(11.5 + slipPx, -rollRadius + 24.5);
  ctx.lineTo(-11.5 + slipPx, -rollRadius + 24.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // =========================================================================
  // 3. FLIGHT DIRECTOR (MAGENTA) & 3D-BEVELED WHITE AIRCRAFT SYMBOL
  // =========================================================================
  if (afcs.fdActive) {
    ctx.save();
    ctx.translate(cx, adiCy);
    const fdY = Math.max(-46, Math.min(46, -(afcs.fdPitchDeg - t.pitchDeg) * pxPerDegPitch));
    ctx.rotate((afcs.fdBankDeg - t.bankDeg) * DEG2RAD);
    ctx.translate(0, fdY);

    ctx.fillStyle = '#f265ff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.3;
    // Left magenta wing
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-56, 13);
    ctx.lineTo(-47, 17);
    ctx.lineTo(0, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Right magenta wing
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(56, 13);
    ctx.lineTo(47, 17);
    ctx.lineTo(0, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Exact Garmin AXIS White/Silver Beveled Aircraft Chevron + Wing Bars
  ctx.save();
  ctx.translate(cx, adiCy);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.3;

  // Left chevron wing (white top bevel + silver bottom bevel)
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-48, 15);
  ctx.lineTo(-24, 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right chevron wing
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(48, 15);
  ctx.lineTo(24, 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Outer horizontal wing reference bars (pointed inner tips, beveled silver — exact 02_split_pfd.png!)
  const wingX = Math.min(108, width * 0.17);
  const drawWingBar = (dir: -1 | 1) => {
    const inner = dir * (wingX - 36);
    const outer = dir * wingX;
    ctx.fillStyle = '#edf0f5';
    ctx.beginPath();
    ctx.moveTo(inner, 0);
    ctx.lineTo(inner + dir * 7, -4.5);
    ctx.lineTo(outer, -4.5);
    ctx.lineTo(outer, 4.5);
    ctx.lineTo(inner + dir * 7, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  drawWingBar(-1);
  drawWingBar(1);
  ctx.restore();

  // =========================================================================
  // 4. FLOATING TRANSLUCENT NAVY AFCS STATUS BOX (Exact AFCS_Status_Box Match!)
  // =========================================================================
  const fmaW = Math.min(352, width * 0.49);
  const fmaH = 38;
  const fmaX = cx - fmaW * 0.5;
  ctx.save();
  drawRoundedRect(ctx, fmaX, -4, fmaW, fmaH + 4, 6);
  ctx.fillStyle = afcs.fdActive || afcs.apEngaged ? 'rgba(0, 22, 54, 0.78)' : 'rgba(0, 32, 84, 0.36)';
  ctx.fill();

  // Crisp vertical black dividers
  ctx.fillStyle = '#000000';
  ctx.fillRect(fmaX + fmaW * 0.30, 3, 2, fmaH - 6);
  ctx.fillRect(fmaX + fmaW * 0.60, 3, 2, fmaH - 6);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 14.5px ${FONT}`;

  // Lateral active + armed
  ctx.fillStyle = afcs.fdActive || afcs.apEngaged ? '#00ff00' : 'rgba(150,166,189,0.55)';
  ctx.fillText(afcs.lateralActive, fmaX + fmaW * 0.15, 13);
  if (afcs.lateralArmed) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 10.5px ${FONT}`;
    ctx.fillText(afcs.lateralArmed, fmaX + fmaW * 0.15, 29);
  }

  // AP / YD / ESP / USP center
  ctx.font = `700 14.5px ${FONT}`;
  const apWarn = afcs.uspActive || afcs.espActive;
  ctx.fillStyle = apWarn
    ? '#ffd000'
    : afcs.apEngaged
      ? '#00ff00'
      : afcs.fdActive
        ? '#d8e0eb'
        : 'rgba(130,145,165,0.45)';
  const apText = afcs.uspActive
    ? 'USP'
    : afcs.espActive
      ? 'ESP'
      : afcs.apEngaged
        ? afcs.ydEngaged
          ? 'AP  YD'
          : 'AP'
        : afcs.fdActive
          ? 'FD'
          : '';
  ctx.fillText(apText, fmaX + fmaW * 0.45, 14);

  // Vertical active + live reference (VS ↑600FPM, IAS 74KT, ALT 3500FT) + armed below
  ctx.font = `700 13.5px ${FONT}`;
  ctx.fillStyle = afcs.fdActive || afcs.apEngaged ? '#00ff00' : 'rgba(150,166,189,0.55)';
  const vertText =
    (afcs.fdActive || afcs.apEngaged) && afcs.verticalRefLabel
      ? `${afcs.verticalActive} ${afcs.verticalRefLabel}`
      : afcs.verticalActive;
  ctx.fillText(vertText, fmaX + fmaW * 0.80, 13);
  if (afcs.verticalArmed && (afcs.fdActive || afcs.apEngaged)) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 10.5px ${FONT}`;
    ctx.fillText(afcs.verticalArmed, fmaX + fmaW * 0.80, 29);
  }
  ctx.restore();

  // =========================================================================
  // 5. FLOATING BORDERLESS GLASS AIRSPEED TAPE (Exact 11_map.png 1:1 Alignment!)
  // =========================================================================
  const marginX = Math.round(width * 0.048); // 27px on 566px PFD (exact Trainer match!)
  const tapeW = Math.max(94, Math.min(108, Math.round(width * 0.184))); // 104px on 566px PFD
  const tapeTop = Math.max(40, Math.round(height * 0.072)); // 46px on 640px PFD
  const headerH = 30;
  const iasBodyY = tapeTop + headerH;
  const tapeMidY = adiCy; // Align airspeed & altimeter centers EXACTLY with the horizon line!
  const tapeH = Math.max(210, Math.round((tapeMidY - iasBodyY) * 2)); // 274px symmetric around horizon!
  const pxPerKt = tapeH / 52;

  // Selected IAS rounded header (borderless satin dark pill)
  ctx.save();
  drawRoundedRect(ctx, marginX, tapeTop, tapeW, headerH, 6);
  ctx.fillStyle = 'rgba(0, 10, 26, 0.78)';
  ctx.fill();

  ctx.fillStyle = '#00ffff';
  ctx.font = `500 20px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(bugs.selectedIasKt)}`, marginX + tapeW - 30, tapeTop + headerH * 0.5 + 1);
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText('KT', marginX + tapeW - 13, tapeTop + headerH * 0.5 + 2);

  // Cyan IAS bug icon on top-right of header
  const bugIconX = marginX + tapeW - 10;
  const bugIconY = tapeTop + headerH * 0.5;
  ctx.fillStyle = '#00ffff';
  ctx.beginPath();
  ctx.moveTo(bugIconX, bugIconY - 8);
  ctx.lineTo(bugIconX + 7, bugIconY - 8);
  ctx.lineTo(bugIconX + 7, bugIconY + 8);
  ctx.lineTo(bugIconX, bugIconY + 8);
  ctx.lineTo(bugIconX, bugIconY + 3.5);
  ctx.lineTo(bugIconX + 3.5, bugIconY);
  ctx.lineTo(bugIconX, bugIconY - 3.5);
  ctx.closePath();
  ctx.fill();

  // Borderless dark glass airspeed tape body (matches Trainer's soft glass tint!)
  ctx.fillStyle = 'rgba(0, 8, 22, 0.50)';
  ctx.fillRect(marginX, iasBodyY, tapeW, tapeH);

  ctx.save();
  ctx.beginPath();
  ctx.rect(marginX, iasBodyY, tapeW, tapeH);
  ctx.clip();

  // V-speed color bars along right edge of airspeed tape
  const vBandX = marginX + tapeW - 5;
  const drawSpeedBand = (lo: number, hi: number, color: string, xOff = 0, bw = 5) => {
    const y1 = tapeMidY - (hi - t.iasKt) * pxPerKt;
    const y2 = tapeMidY - (lo - t.iasKt) * pxPerKt;
    if (y2 > y1) {
      ctx.fillStyle = color;
      ctx.fillRect(vBandX + xOff, y1, bw, y2 - y1);
    }
  };
  drawSpeedBand(airframe.vSpeeds.vs1, airframe.vSpeeds.vno, '#00e600');
  drawSpeedBand(airframe.vSpeeds.vno, airframe.vSpeeds.vne, '#ffbe00');
  drawSpeedBand(airframe.vSpeeds.vne, airframe.vSpeeds.vne + 80, '#ff2b2b');
  drawSpeedBand(airframe.vSpeeds.vs0, airframe.vSpeeds.vfe, '#ffffff', -3, 3);

  // Ticks & numerals
  const iasMin = Math.max(20, Math.floor((t.iasKt - 45) / 5) * 5);
  const iasMax = Math.ceil((t.iasKt + 45) / 5) * 5;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 25px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let kt = iasMin; kt <= iasMax; kt += 5) {
    const y = tapeMidY - (kt - t.iasKt) * pxPerKt;
    const isMajor = kt % 10 === 0;
    ctx.lineWidth = isMajor ? 2.2 : 1.6;
    ctx.beginPath();
    ctx.moveTo(marginX + tapeW - 6, y);
    ctx.lineTo(marginX + tapeW - (isMajor ? 20 : 14), y);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(kt), marginX + tapeW - 23, y + 1);
    }
  }

  // Cyan Selected IAS bug on tape edge
  const iasBugY = Math.max(
    iasBodyY + 6,
    Math.min(iasBodyY + tapeH - 6, tapeMidY - (bugs.selectedIasKt - t.iasKt) * pxPerKt)
  );
  ctx.fillStyle = '#00ffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX + tapeW - 7, iasBugY - 8);
  ctx.lineTo(marginX + tapeW, iasBugY - 8);
  ctx.lineTo(marginX + tapeW, iasBugY + 8);
  ctx.lineTo(marginX + tapeW - 7, iasBugY + 8);
  ctx.lineTo(marginX + tapeW - 7, iasBugY + 3);
  ctx.lineTo(marginX + tapeW - 3, iasBugY);
  ctx.lineTo(marginX + tapeW - 7, iasBugY - 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // V-speed cyan pills (G, Y, X)
  const vSpeedBugs: Array<[string, number]> = [
    ['G', airframe.vSpeeds.vg],
    ['Y', airframe.vSpeeds.vy],
    ['X', airframe.vSpeeds.vx],
  ];
  ctx.font = `700 10px ${FONT}`;
  ctx.textAlign = 'center';
  for (const [tag, spd] of vSpeedBugs) {
    const y = tapeMidY - (spd - t.iasKt) * pxPerKt;
    if (y >= iasBodyY + 8 && y <= iasBodyY + tapeH - 8) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(marginX + 3, y - 7, 13, 14);
      ctx.strokeStyle = '#00ffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(marginX + 3, y - 7, 13, 14);
      ctx.fillStyle = '#00ffff';
      ctx.fillText(tag, marginX + 9.5, y + 0.5);
    }
  }
  ctx.restore();

  // Classic Garmin AXIS Notched Rolling-Drum Airspeed Box (Exact 11_map.png Scale, Zero Overlap!)
  const spdVal = Math.max(0, t.iasKt);
  const spdInt = Math.floor(spdVal);
  const spdFrac = spdVal - spdInt;
  const boxX = marginX + 4;
  const boxW = tapeW - 14;
  const drumW = 28;
  const ptrTipX = marginX + tapeW + 2;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#e0e5ec';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(boxX, tapeMidY - 21);
  ctx.lineTo(boxX + boxW - drumW, tapeMidY - 21);
  ctx.lineTo(boxX + boxW - drumW, tapeMidY - 32);
  ctx.lineTo(boxX + boxW, tapeMidY - 32);
  ctx.lineTo(boxX + boxW, tapeMidY - 10);
  ctx.lineTo(ptrTipX, tapeMidY);
  ctx.lineTo(boxX + boxW, tapeMidY + 10);
  ctx.lineTo(boxX + boxW, tapeMidY + 32);
  ctx.lineTo(boxX + boxW - drumW, tapeMidY + 32);
  ctx.lineTo(boxX + boxW - drumW, tapeMidY + 21);
  ctx.lineTo(boxX, tapeMidY + 21);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Hundreds/tens digits + Rolling ones-digit wheel (matches Trainer: shows --- below 20 KT!)
  if (spdVal < 20) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('---', boxX + boxW * 0.48, tapeMidY + 1);
  } else {
    const tensStr = String(Math.floor(spdInt / 10));
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 29px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(tensStr, boxX + boxW - drumW - 5, tapeMidY + 1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(boxX + boxW - drumW + 1, tapeMidY - 30, drumW - 2, 60);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.font = `500 26px ${FONT}`;
    const onesCx = boxX + boxW - drumW * 0.5;
    for (let off = -1; off <= 1; off++) {
      const digit = (((spdInt + off) % 10) + 10) % 10;
      const dy = (spdFrac - off) * 24;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(digit), onesCx, tapeMidY + dy + 1);
    }
    const spdFade = ctx.createLinearGradient(0, tapeMidY - 30, 0, tapeMidY + 30);
    spdFade.addColorStop(0, 'rgba(0,0,0,0.88)');
    spdFade.addColorStop(0.28, 'rgba(0,0,0,0)');
    spdFade.addColorStop(0.72, 'rgba(0,0,0,0)');
    spdFade.addColorStop(1, 'rgba(0,0,0,0.88)');
    ctx.fillStyle = spdFade;
    ctx.fillRect(boxX + boxW - drumW + 1, tapeMidY - 30, drumW - 2, 60);
    ctx.restore();
  }
  ctx.restore();

  // TAS / GS dark footer under airspeed tape (Exact 02_split_pfd.png: height 42px)
  const iasFooterY = iasBodyY + tapeH;
  const iasFooterH = 42;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.74)';
  ctx.fillRect(marginX, iasFooterY, tapeW, iasFooterH);
  ctx.font = `500 15px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#d4d8df';
  ctx.textAlign = 'left';
  ctx.fillText('TAS', marginX + 5, iasFooterY + 12);
  ctx.fillText('GS', marginX + 5, iasFooterY + 31);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.font = `500 18px ${FONT}`;
  ctx.fillText(String(Math.round(t.tasKt)), marginX + tapeW - 6, iasFooterY + 12);
  ctx.fillText(String(Math.round(t.groundSpeedKt)), marginX + tapeW - 6, iasFooterY + 31);

  // METAR °M / Wind Box directly below TAS/GS (Exact 02_split_pfd.png: 80px wide x 72px tall!)
  const windBoxY = iasFooterY + iasFooterH + 5;
  const windBoxW = Math.round(tapeW * 0.80);
  const windBoxH = 72;
  drawRoundedRect(ctx, marginX, windBoxY, windBoxW, windBoxH, 5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fill();

  // Header strip ("METAR °M" on ground / "WIND" airborne) + crisp divider
  ctx.fillStyle = '#d0d5dd';
  ctx.font = `500 13.5px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t.onGround ? 'METAR °M' : 'WIND', marginX + windBoxW * 0.5, windBoxY + 11);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(marginX + 3, windBoxY + 21, windBoxW - 6, 1);

  if (t.windSpeedKt < 2) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 18px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('Calm', marginX + windBoxW * 0.5, windBoxY + 39);
    ctx.fillText('Wind', marginX + windBoxW * 0.5, windBoxY + 58);
  } else {
    const relWind = normalizeDeltaDeg(t.windDirTrueDeg + 180, t.headingTrueDeg);
    ctx.save();
    ctx.translate(marginX + 20, windBoxY + 46);
    ctx.rotate(relWind * DEG2RAD);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.lineTo(0, -10);
    ctx.lineTo(-4.5, -4);
    ctx.moveTo(0, -10);
    ctx.lineTo(4.5, -4);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = `500 17px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(t.windSpeedKt)}KT`, marginX + windBoxW - 6, windBoxY + 46);
  }

  // Exact Garmin AXIS Flaps + Elevator Trim + Aileron Trim Bounding Box (Exact 02_split_pfd.png!)
  // Tucked tight to left edge (x = 6, width = 68px, height = 142px) so it NEVER touches HSI!
  const trimX = Math.max(4, marginX - 2);
  const trimW = 68;
  const trimY = windBoxY + windBoxH + 6;
  const trimH = Math.min(142, height - trimY - 4);
  if (trimH >= 96) {
    ctx.save();
    // Dark semi-transparent rounded bounding box (exact trainer backdrop!)
    drawRoundedRect(ctx, trimX, trimY, trimW, trimH, 5);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.70)';
    ctx.fill();

    const railTop = trimY + 21;
    const railBot = trimY + trimH - 42;
    const railLen = Math.max(36, railBot - railTop);

    // Helper: crisp white home-plate pentagon pointer pointing RIGHT (for F and E)
    const drawRightPointer = (tipX: number, cyPtr: number, letter: string) => {
      const pw = 14;
      const ph = 14;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tipX, cyPtr);
      ctx.lineTo(tipX - 5, cyPtr - ph * 0.5);
      ctx.lineTo(tipX - pw, cyPtr - ph * 0.5);
      ctx.lineTo(tipX - pw, cyPtr + ph * 0.5);
      ctx.lineTo(tipX - 5, cyPtr + ph * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#000000';
      ctx.font = `800 10.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, tipX - pw * 0.58, cyPtr + 0.5);
    };

    // 1. Flaps vertical rail (left)
    const fx = trimX + 18;
    ctx.strokeStyle = '#d4d8df';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fx - 5, railTop);
    ctx.lineTo(fx, railTop);
    ctx.lineTo(fx, railBot);
    ctx.lineTo(fx - 5, railBot);
    ctx.stroke();

    ctx.fillStyle = '#e0e4eb';
    ctx.font = `600 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('0', fx - 2, trimY + 11);
    ctx.fillText('30', fx - 2, railBot + 11);
    drawRightPointer(fx - 1, railTop + 2, 'F');

    // 2. Elevator trim vertical rail (right) with bright green takeoff band
    const ex = trimX + 52;
    ctx.strokeStyle = '#d4d8df';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ex - 9, railTop);
    ctx.lineTo(ex, railTop);
    ctx.lineTo(ex, railBot);
    ctx.lineTo(ex - 9, railBot);
    ctx.stroke();

    // Green takeoff trim band along left side of rail
    ctx.fillStyle = '#00d800';
    ctx.fillRect(ex - 5, railTop + railLen * 0.40, 4, railLen * 0.28);

    ctx.fillStyle = '#e0e4eb';
    ctx.font = `600 10.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DN', ex - 4, trimY + 11);
    ctx.fillText('UP', ex - 4, railBot + 11);

    const trimFrac = Math.max(0, Math.min(1, 0.54 + (t.controls.elevatorTrimPct / 100) * 0.44));
    const ey = railTop + trimFrac * railLen;
    drawRightPointer(ex - 1, ey, 'E');

    // 3. Aileron trim horizontal U-bracket rail (bottom) + upward-pointing pentagon [A]
    const ay = trimY + trimH - 7;
    const axL = trimX + 5;
    const axR = trimX + trimW - 5;
    ctx.strokeStyle = '#d4d8df';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(axL, ay - 9);
    ctx.lineTo(axL, ay);
    ctx.lineTo(axR, ay);
    ctx.lineTo(axR, ay - 9);
    ctx.stroke();

    const aMid = (axL + axR) * 0.5;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(aMid, ay - 1);
    ctx.lineTo(aMid - 6.5, ay - 6);
    ctx.lineTo(aMid - 6.5, ay - 16);
    ctx.lineTo(aMid + 6.5, ay - 16);
    ctx.lineTo(aMid + 6.5, ay - 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#000000';
    ctx.font = `800 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('A', aMid, ay - 10);
    ctx.restore();
  }
  ctx.restore();

  // =========================================================================
  // 6. FLOATING BORDERLESS ALTIMETER + CHAMFERED VSI TAPE (RIGHT — Exact 11_map.png 1:1 Match!)
  // =========================================================================
  const vsiW = 28;
  const altW = Math.max(94, Math.min(106, Math.round(width * 0.177))); // 100px on 566px PFD
  const altX = width - 4 - vsiW - altW; // 434px on 566px PFD (exact match to altL=433.9!)
  const vsiX = altX + altW; // 534px -> rightEnd=562px (exact match to 561.3!)
  const altBodyY = tapeTop + headerH;
  const pxPerFt = tapeH / 720;

  ctx.save();
  // Selected Altitude rounded header (borderless dark pill)
  drawRoundedRect(ctx, altX, tapeTop, altW, headerH, 6);
  ctx.fillStyle = 'rgba(0, 10, 26, 0.80)';
  ctx.fill();

  // Cyan alt-bug icon on left of header
  ctx.fillStyle = '#00ffff';
  ctx.beginPath();
  ctx.moveTo(altX + 5, tapeTop + 6);
  ctx.lineTo(altX + 12, tapeTop + 6);
  ctx.lineTo(altX + 12, tapeTop + 10.5);
  ctx.lineTo(altX + 8.5, tapeTop + 14);
  ctx.lineTo(altX + 12, tapeTop + 17.5);
  ctx.lineTo(altX + 12, tapeTop + 22);
  ctx.lineTo(altX + 5, tapeTop + 22);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#00ffff';
  ctx.font = `500 20px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.round(bugs.selectedAltitudeFt)), altX + altW - 23, tapeTop + headerH * 0.5 + 1);
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText('FT', altX + altW - 6, tapeTop + headerH * 0.5 + 2);

  // Borderless dark glass Altimeter tape body
  ctx.fillStyle = 'rgba(0, 8, 22, 0.50)';
  ctx.fillRect(altX, altBodyY, altW, tapeH);

  // VNAV / Glideslope Vertical Deviation Indicator (VDI) — only when active VNAV constraint or ILS GS!
  const fplNav = state.flightPlan.nav;
  const hasValidVdi =
    (fplNav.nextConstraintAltFt !== null &&
      fplNav.vdiDeflection !== null &&
      Number.isFinite(fplNav.vdiDeflection) &&
      Math.abs(fplNav.vdiDeflection) <= 2.0) ||
    (state.cdiSource === 'LOC1' && t.radios.nav1HasGs);
  if (hasValidVdi) {
    const vdiW = 15;
    const vdiX = altX - vdiW - 4;
    const vdiH = tapeH * 0.54;
    const vdiTop = tapeMidY - vdiH * 0.5;
    const isGs = state.cdiSource === 'LOC1' && t.radios.nav1HasGs;
    const vdiDefl = isGs ? t.radios.nav1GsDeflection : fplNav.vdiDeflection ?? 0;
    const vdiCol = isGs ? '#00ff00' : '#f265ff';

    ctx.save();
    ctx.fillStyle = 'rgba(0, 10, 26, 0.72)';
    ctx.fillRect(vdiX, vdiTop, vdiW, vdiH);
    // Top mode tag (V for VNAV, G for Glidepath/Glideslope)
    ctx.fillStyle = vdiCol;
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isGs ? 'G' : fplNav.cdiPhase === 'LPV' ? 'G' : 'V', vdiX + vdiW * 0.5, vdiTop - 9);

    // 4 hollow white dots
    for (const step of [-2, -1, 1, 2]) {
      const dy = step * (vdiH * 0.21);
      ctx.beginPath();
      ctx.arc(vdiX + vdiW * 0.5, tapeMidY + dy, 3, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // Center tick
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(vdiX + 3, tapeMidY);
    ctx.lineTo(vdiX + vdiW - 3, tapeMidY);
    ctx.stroke();

    // Moving VDI chevron / diamond
    const ptrY = tapeMidY - Math.max(-1, Math.min(1, vdiDefl)) * (vdiH * 0.42);
    ctx.fillStyle = vdiCol;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(vdiX + 2, ptrY);
    ctx.lineTo(vdiX + vdiW * 0.5, ptrY - 6);
    ctx.lineTo(vdiX + vdiW - 2, ptrY);
    ctx.lineTo(vdiX + vdiW * 0.5, ptrY + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Magenta VNAV Altitude Constraint Pill beside top Selected Altitude box (exact PFW_Navigation_Status!)
  if (fplNav.nextConstraintAltFt !== null) {
    const cText = `${Math.round(fplNav.nextConstraintAltFt)}FT`;
    ctx.save();
    ctx.font = `700 11px ${FONT}`;
    const cw = ctx.measureText(cText).width + 10;
    const cxBox = altX - cw - 4;
    drawRoundedRect(ctx, cxBox, tapeTop + 3, cw, 20, 4);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#f265ff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#f265ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cText, cxBox + cw * 0.5, tapeTop + 13);
    ctx.restore();
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(altX, altBodyY, altW, tapeH);
  ctx.clip();

  const altMin = Math.floor((t.indicatedAltFt - 460) / 20) * 20;
  const altMax = Math.ceil((t.indicatedAltFt + 460) / 20) * 20;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';

  for (let alt = altMin; alt <= altMax; alt += 20) {
    const y = tapeMidY - (alt - t.indicatedAltFt) * pxPerFt;
    const isMajor = alt % 100 === 0;
    const is500 = alt % 500 === 0;
    ctx.lineWidth = isMajor ? 2 : 1.3;
    ctx.beginPath();
    ctx.moveTo(altX, y);
    ctx.lineTo(altX + (is500 ? 18 : isMajor ? 12 : 7), y);
    ctx.stroke();

    if (isMajor) {
      // Garmin AXIS style: larger condensed thousands digit + slightly smaller 3-digit hundreds
      const absAlt = Math.abs(alt);
      const sign = alt < 0 ? '-' : '';
      const thou = Math.floor(absAlt / 1000);
      const hund = String(absAlt % 1000).padStart(3, '0');
      ctx.textAlign = 'right';
      if (thou > 0) {
        ctx.font = `500 20px ${FONT}`;
        ctx.fillText(hund, altX + altW - 5, y + 1);
        ctx.font = `500 25px ${FONT}`;
        ctx.fillText(`${sign}${thou}`, altX + altW - 35, y);
      } else {
        ctx.font = `500 22px ${FONT}`;
        ctx.fillText(`${sign}${absAlt}`, altX + altW - 5, y + 1);
      }
    }
  }

  // Cyan Selected Altitude bug on left edge of tape
  const altBugY = Math.max(
    altBodyY + 8,
    Math.min(altBodyY + tapeH - 8, tapeMidY - (bugs.selectedAltitudeFt - t.indicatedAltFt) * pxPerFt)
  );
  ctx.fillStyle = '#00ffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(altX, altBugY - 9);
  ctx.lineTo(altX + 8, altBugY - 9);
  ctx.lineTo(altX + 8, altBugY - 4);
  ctx.lineTo(altX + 3, altBugY);
  ctx.lineTo(altX + 8, altBugY + 4);
  ctx.lineTo(altX + 8, altBugY + 9);
  ctx.lineTo(altX, altBugY + 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Classic Garmin AXIS Notched Rolling-Drum Altitude Box (Exact 11_map.png Scale, Zero Overlap!)
  const altRounded = t.indicatedAltFt;
  const alt20Base = Math.floor(altRounded / 20) * 20;
  const alt20Frac = (altRounded - alt20Base) / 20;
  const aBoxLeft = altX + 8;
  const aBoxRight = altX + altW - 2;
  const aDrumW = 33;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#e0e5ec';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(altX - 1, tapeMidY);
  ctx.lineTo(aBoxLeft, tapeMidY - 10);
  ctx.lineTo(aBoxLeft, tapeMidY - 21);
  ctx.lineTo(aBoxRight - aDrumW, tapeMidY - 21);
  ctx.lineTo(aBoxRight - aDrumW, tapeMidY - 32);
  ctx.lineTo(aBoxRight, tapeMidY - 32);
  ctx.lineTo(aBoxRight, tapeMidY + 32);
  ctx.lineTo(aBoxRight - aDrumW, tapeMidY + 32);
  ctx.lineTo(aBoxRight - aDrumW, tapeMidY + 21);
  ctx.lineTo(aBoxLeft, tapeMidY + 21);
  ctx.lineTo(aBoxLeft, tapeMidY + 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Thousands + hundreds static digits (cleanly spaced left of rolling 20-ft drum!)
  const signAlt = alt20Base < 0 ? '-' : '';
  const absBase = Math.abs(alt20Base);
  const aThou = Math.floor(absBase / 1000);
  const aHund = Math.floor((absBase % 1000) / 100);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `500 24px ${FONT}`;
  ctx.fillText(String(aHund), aBoxRight - aDrumW - 5, tapeMidY + 1);
  if (aThou > 0 || signAlt) {
    ctx.font = `500 29px ${FONT}`;
    ctx.fillText(`${signAlt}${aThou}`, aBoxRight - aDrumW - 19, tapeMidY + 1);
  }

  // Rolling 20-ft wheel with smooth top/bottom drum shadow vignette
  ctx.save();
  ctx.beginPath();
  ctx.rect(aBoxRight - aDrumW + 1, tapeMidY - 30, aDrumW - 2, 60);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.font = `500 22px ${FONT}`;
  const aDrumCx = aBoxRight - aDrumW * 0.5;
  for (let off = -1; off <= 1; off++) {
    const val20 = (((Math.floor(absBase / 20) + off) * 20) % 100 + 100) % 100;
    const dy = (alt20Frac - off) * 23;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(val20).padStart(2, '0'), aDrumCx, tapeMidY + dy + 1);
  }
  const altFade = ctx.createLinearGradient(0, tapeMidY - 30, 0, tapeMidY + 30);
  altFade.addColorStop(0, 'rgba(0,0,0,0.88)');
  altFade.addColorStop(0.28, 'rgba(0,0,0,0)');
  altFade.addColorStop(0.72, 'rgba(0,0,0,0)');
  altFade.addColorStop(1, 'rgba(0,0,0,0.88)');
  ctx.fillStyle = altFade;
  ctx.fillRect(aBoxRight - aDrumW + 1, tapeMidY - 30, aDrumW - 2, 60);
  ctx.restore();
  ctx.restore();

  // Borderless Satin Dark-Gray Baro Touch Button below Altimeter (Exact 02_split_pfd.png!)
  const baroY = altBodyY + tapeH + 2;
  drawRoundedRect(ctx, altX, baroY, altW, 32, 6);
  ctx.fillStyle = 'rgba(30, 32, 36, 0.85)';
  ctx.fill();

  ctx.fillStyle = '#00ffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 22px ${FONT}`;
  const baroStr = bugs.baroStd ? 'STD' : bugs.baroInHg.toFixed(2);
  ctx.fillText(baroStr, altX + altW * 0.5 - (bugs.baroStd ? 0 : 9), baroY + 16);
  if (!bugs.baroStd) {
    ctx.font = `500 13.5px ${FONT}`;
    ctx.fillText('IN', altX + altW * 0.5 + 26, baroY + 18);
  }

  // DALT readout below baro
  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  ctx.fillRect(altX, baroY + 37, altW, 23);
  ctx.fillStyle = '#cfd4dc';
  ctx.font = `500 15px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('DALT', altX + 5, baroY + 49);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  const dalt = Math.round(t.pressureAltFt + 120 * (t.oatC - (15 - 2 * (t.pressureAltFt / 1000))));
  ctx.fillText(String(dalt), altX + altW - 5, baroY + 49);

  // Baro Minimums Bug & Readout Pill (Cyan above minimums, Amber when at/below!)
  if (bugs.minimumsFt !== null) {
    const belowMin = !t.onGround && t.indicatedAltFt <= bugs.minimumsFt;
    const minCol = belowMin ? '#ffbe00' : '#00ffff';
    const minY = tapeMidY - (bugs.minimumsFt - t.indicatedAltFt) * (tapeH / 640);
    if (minY >= altBodyY + 4 && minY <= altBodyY + tapeH - 4) {
      ctx.save();
      ctx.strokeStyle = minCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(altX + 12, minY - 6);
      ctx.lineTo(altX + 3, minY);
      ctx.lineTo(altX + 12, minY + 6);
      ctx.stroke();
      ctx.restore();
    }

    const minBoxY = baroY + 54;
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillRect(altX, minBoxY, altW, 18);
    ctx.fillStyle = minCol;
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('MIN', altX + 4, minBoxY + 9);
    ctx.textAlign = 'right';
    ctx.fillText(`${bugs.minimumsFt}`, altX + altW - 4, minBoxY + 9);
  }

  // Amber XPDR STBY CAS pill (exact 01_full_pfd.png positioning below DALT!)
  if (t.radios.xpdrMode === 'STBY' || t.radios.xpdrMode === 'OFF') {
    const casY = bugs.minimumsFt !== null ? baroY + 76 : baroY + 58;
    drawRoundedRect(ctx, altX, casY, altW + vsiW * 0.5, 20, 5);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.fill();
    ctx.fillStyle = '#ffbe00';
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`XPDR ${t.radios.xpdrMode}`, altX + (altW + vsiW * 0.5) * 0.5, casY + 10.5);
  }

  // Chamfered VSI Tape docked on right edge of Altimeter (exact AXIS cutout shape!)
  const vsHalfH = tapeH * 0.44;
  ctx.save();
  ctx.fillStyle = 'rgba(0, 12, 34, 0.54)';
  ctx.beginPath();
  ctx.moveTo(vsiX, altBodyY);
  ctx.lineTo(vsiX + vsiW, altBodyY);
  ctx.lineTo(vsiX + vsiW, tapeMidY - 24);
  ctx.lineTo(vsiX + 10, tapeMidY - 8);
  ctx.lineTo(vsiX + 10, tapeMidY + 8);
  ctx.lineTo(vsiX + vsiW, tapeMidY + 24);
  ctx.lineTo(vsiX + vsiW, altBodyY + tapeH);
  ctx.lineTo(vsiX, altBodyY + tapeH);
  ctx.closePath();
  ctx.fill();

  const vsMax = 3000;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 18px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const fpm of [-3000, -2500, -2000, -1500, -1000, -500, 500, 1000, 1500, 2000, 2500, 3000]) {
    const y = tapeMidY - (fpm / vsMax) * vsHalfH;
    const isMajor = fpm % 1000 === 0;
    ctx.lineWidth = isMajor ? 2 : 1.3;
    ctx.beginPath();
    ctx.moveTo(vsiX + 1, y);
    ctx.lineTo(vsiX + (isMajor ? 9 : 5), y);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(Math.abs(fpm / 1000)), vsiX + 11, y + 0.5);
    }
  }

  // Pointed black-with-white-outline VSI flag
  const clampedVs = Math.max(-vsMax, Math.min(vsMax, t.verticalSpeedFpm));
  const vsY = tapeMidY - (clampedVs / vsMax) * vsHalfH;
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(vsiX + 1, vsY);
  ctx.lineTo(vsiX + 11, vsY - 9);
  ctx.lineTo(vsiX + vsiW + 4, vsY - 9);
  ctx.lineTo(vsiX + vsiW + 4, vsY + 9);
  ctx.lineTo(vsiX + 11, vsY + 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (Math.abs(t.verticalSpeedFpm) >= 50) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(Math.abs(t.verticalSpeedFpm) / 50) * 50), vsiX + vsiW + 2, vsY + 0.5);
  }
  ctx.restore();
  ctx.restore();

  // =========================================================================
  // 7. FLOATING CIRCULAR RADIAL-DARK HSI (OVER FULL-BLEED GROUND)
  // =========================================================================
  const drawR = disp.hsiMode === 'ARC' ? hsiR * 1.45 : hsiR;
  const cardCy = disp.hsiMode === 'ARC' ? height + hsiR * 0.32 : hsiCy;

  ctx.save();
  if (disp.hsiMode === 'ARC') {
    ctx.beginPath();
    ctx.rect(0, hsiCy - hsiR - 24, width, height - (hsiCy - hsiR - 24));
    ctx.clip();
  }

  ctx.save();
  ctx.translate(cx, cardCy);

  // Radial semi-transparent dark disk (exact AXIS HSI translucent glass look!)
  const hsiGrad = ctx.createRadialGradient(0, 0, drawR * 0.15, 0, 0, drawR);
  hsiGrad.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
  hsiGrad.addColorStop(0.75, 'rgba(0, 0, 0, 0.68)');
  hsiGrad.addColorStop(1, 'rgba(0, 0, 0, 0.90)');
  ctx.fillStyle = hsiGrad;
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.fill();

  // Turn Rate Indicator curved dark strip above compass top
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(0, 0, drawR + 6, -116 * DEG2RAD, -64 * DEG2RAD);
  ctx.stroke();

  // Standard rate ticks (±3 deg/s at ±12 deg, ±24 deg)
  for (const aDeg of [-24, -12, 12, 24]) {
    const r = (-90 + aDeg) * DEG2RAD;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(r) * (drawR + 1), Math.sin(r) * (drawR + 1));
    ctx.lineTo(Math.cos(r) * (drawR + 11), Math.sin(r) * (drawR + 11));
    ctx.stroke();
  }

  // Magenta Turn Rate arc
  const clampedTurn = Math.max(-4.5, Math.min(4.5, t.turnRateDegPerSec));
  if (Math.abs(clampedTurn) > 0.15) {
    const endRad = (-90 + (clampedTurn / 3.0) * 12) * DEG2RAD;
    ctx.strokeStyle = '#f265ff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, drawR + 6, -90 * DEG2RAD, endRad, clampedTurn < 0);
    ctx.stroke();
  }
  ctx.restore();

  // Inner white range ring + HSI Map Inset (Exact 02_split_pfd.png 2.5NM mini-map!)
  const innerR = drawR * 0.56;
  if (state.pfwOptions?.hsiMapInset && world) {
    const insetRangeNm = 2.5;
    const insetPxPerNm = innerR / insetRangeNm;
    const cosLat = Math.max(0.2, Math.cos(t.latDeg * DEG2RAD));
    const hdgRad = -t.headingTrueDeg * DEG2RAD;
    const projInset = (lat: number, lon: number) => {
      const eNm = (lon - t.lonDeg) * 60 * cosLat;
      const nNm = (lat - t.latDeg) * 60;
      const rx = eNm * Math.cos(hdgRad) - nNm * Math.sin(hdgRad);
      const ry = eNm * Math.sin(hdgRad) + nNm * Math.cos(hdgRad);
      return { x: rx * insetPxPerNm, y: -ry * insetPxPerNm };
    };

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.clip();

    // Subtle dark-green/olive map tint inside HSI ring (matches 01_full_pfd.png!)
    ctx.fillStyle = 'rgba(26, 48, 22, 0.42)';
    ctx.fillRect(-innerR, -innerR, innerR * 2, innerR * 2);

    // Draw nearby airports in HSI inset
    for (const apt of world.navdata.airports.slice(0, 12)) {
      if (apt.type === 'heliport') continue;
      const p = projInset(apt.lat, apt.lon);
      if (Math.hypot(p.x, p.y) > innerR + 10) continue;
      ctx.fillStyle = apt.towered ? '#2986ff' : '#d633a8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw ADS-B traffic targets inside HSI inset (matches 01_full_pfd.png +03 yellow TA!)
    for (const tf of (world.traffic ?? []).slice(0, 8)) {
      const p = projInset(tf.lat, tf.lon);
      if (Math.hypot(p.x, p.y) > innerR + 6) continue;
      const isTa = tf.threat === 'TA';
      ctx.fillStyle = isTa ? '#ffd000' : '#00e5ff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, isTa ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Cyan "2.5NM" range label sitting cleanly on upper-left of inner ring (exact 02_split_pfd.png!)
    ctx.save();
    ctx.font = `500 16px ${FONT}`;
    const bx = -innerR * 0.72;
    const by = -innerR * 0.72;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.strokeText('2.5NM', bx, by);
    ctx.fillStyle = '#00ffff';
    ctx.fillText('2.5NM', bx, by);
    ctx.restore();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // Rotating compass card
  ctx.save();
  ctx.rotate(-t.headingMagDeg * DEG2RAD);

  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg - 90) * DEG2RAD;
    const isMajor = deg % 30 === 0;
    const isTen = deg % 10 === 0;
    const tickLen = isTen ? 11 : 6;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = isTen ? 2 : 1.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * (drawR - tickLen), Math.sin(rad) * (drawR - tickLen));
    ctx.lineTo(Math.cos(rad) * drawR, Math.sin(rad) * drawR);
    ctx.stroke();

    if (isMajor) {
      const cardinals: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      const lbl = cardinals[deg] ?? String(deg / 10);
      ctx.save();
      ctx.rotate(deg * DEG2RAD);
      ctx.fillStyle = '#ffffff';
      ctx.font = `500 ${cardinals[deg] ? 19 : 17}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, 0, -(drawR - 27));
      ctx.restore();
    }
  }

  // Cyan Bearing Pointers 1 & 2 (Single-line & Double-line arrows on HSI!)
  const nav = state.flightPlan.nav;
  const drawBearingPointer = (src: 'OFF' | 'GPS' | 'NAV1' | 'NAV2' | undefined, isDouble: boolean) => {
    if (!src || src === 'OFF') return;
    let brg: number | null = null;
    if (src === 'GPS') {
      brg = nav.brgDeg;
    } else if (src === 'NAV1') {
      brg = t.radios.nav1ObsDeg;
    } else if (src === 'NAV2') {
      brg = t.radios.nav2ObsDeg;
    }
    if (brg === null) return;

    ctx.save();
    ctx.rotate(brg * DEG2RAD);
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.8;
    const rOut = drawR - 14;
    const rIn = drawR * 0.56;
    if (!isDouble) {
      // Single-line cyan arrow (BRG 1)
      ctx.beginPath();
      ctx.moveTo(0, -rOut);
      ctx.lineTo(0, -rIn);
      ctx.moveTo(-6, -rOut + 10);
      ctx.lineTo(0, -rOut);
      ctx.lineTo(6, -rOut + 10);
      ctx.moveTo(0, rIn);
      ctx.lineTo(0, rOut);
      ctx.stroke();
    } else {
      // Double-line cyan arrow (BRG 2)
      ctx.beginPath();
      ctx.moveTo(-3.5, -rOut + 7);
      ctx.lineTo(-3.5, -rIn);
      ctx.moveTo(3.5, -rOut + 7);
      ctx.lineTo(3.5, -rIn);
      ctx.moveTo(-7, -rOut + 11);
      ctx.lineTo(0, -rOut);
      ctx.lineTo(7, -rOut + 11);
      ctx.moveTo(-3.5, rIn);
      ctx.lineTo(-3.5, rOut);
      ctx.moveTo(3.5, rIn);
      ctx.lineTo(3.5, rOut);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawBearingPointer(state.pfwOptions?.bearing1Source, false);
  drawBearingPointer(state.pfwOptions?.bearing2Source, true);

  // Cyan notched Heading Bug (rides cleanly on outer compass rim, never colliding with numerals!)
  ctx.save();
  ctx.rotate(bugs.selectedHeadingDeg * DEG2RAD);
  ctx.fillStyle = '#00ffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-12, -drawR - 4);
  ctx.lineTo(12, -drawR - 4);
  ctx.lineTo(12, -drawR + 7);
  ctx.lineTo(5, -drawR + 7);
  ctx.lineTo(0, -drawR + 2);
  ctx.lineTo(-5, -drawR + 7);
  ctx.lineTo(-12, -drawR + 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Dashed gray Track line + Hollow/Crisp Magenta Track Diamond Bug riding cleanly on outer rim
  ctx.save();
  ctx.rotate(t.trackTrueDeg * DEG2RAD);
  ctx.strokeStyle = 'rgba(200, 205, 212, 0.65)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(0, -(drawR - 11));
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#f265ff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -drawR - 5);
  ctx.lineTo(4.5, -drawR + 1.5);
  ctx.lineTo(0, -drawR + 8);
  ctx.lineTo(-4.5, -drawR + 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Bold Garmin AXIS Course Needle + Hollow White CDI Dots + Deviation Bar
  const cdiColor = state.cdiSource === 'GPS' ? '#f265ff' : '#00ff00';
  ctx.save();
  ctx.rotate(bugs.selectedCourseDeg * DEG2RAD);

  // Hollow white CDI dots (2 left, 2 right)
  for (const dotIdx of [-2, -1, 1, 2]) {
    const dx = dotIdx * (drawR * 0.2);
    ctx.beginPath();
    ctx.arc(dx, 0, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.3;
    ctx.stroke();
  }

  // Course pointer shaft + bold solid arrowhead (Exact 02_split_pfd.png proportions!)
  ctx.fillStyle = cdiColor;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.3;
  // Upper shaft
  ctx.fillRect(-3, -(drawR - 22), 6, drawR * 0.38);
  ctx.strokeRect(-3, -(drawR - 22), 6, drawR * 0.38);
  // Lower tail
  ctx.fillRect(-3, drawR * 0.44, 6, drawR * 0.44);
  ctx.strokeRect(-3, drawR * 0.44, 6, drawR * 0.44);
  // Wide bold Arrowhead
  ctx.beginPath();
  ctx.moveTo(0, -(drawR - 2));
  ctx.lineTo(-11.5, -(drawR - 24));
  ctx.lineTo(11.5, -(drawR - 24));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // TO/FROM triangle (points UP for TO, DOWN for FROM)
  const toFromDir = state.cdiSource === 'GPS' ? (nav.toFrom === 'FROM' ? -1 : 1) : 1;
  if (state.cdiSource !== 'GPS' || nav.toFrom !== 'NONE') {
    ctx.beginPath();
    ctx.moveTo(0, -toFromDir * drawR * 0.38);
    ctx.lineTo(-7, -toFromDir * drawR * 0.25);
    ctx.lineTo(7, -toFromDir * drawR * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Lateral Deviation Bar (driven by live FlightPlanEngine XTK / RNP in GPS mode!)
  const defl =
    state.cdiSource === 'GPS'
      ? nav.activeIdent
        ? nav.cdiDeflection
        : 0
      : state.cdiSource === 'VOR2'
        ? t.radios.nav2CdiDeflection
        : t.radios.nav1CdiDeflection;
  const barX = Math.max(-1, Math.min(1, defl)) * (drawR * 0.4);
  ctx.fillRect(barX - 2.5, -drawR * 0.42, 5, drawR * 0.84);
  ctx.strokeRect(barX - 2.5, -drawR * 0.42, 5, drawR * 0.84);
  ctx.restore();

  ctx.restore(); // end compass rotation

  // Bold White/Silver Top-Down GA Airplane Icon at HSI Center (Exact 02_split_pfd.png 1.45x Scale!)
  ctx.fillStyle = '#e6eaf0';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(3.5, -5.5);
  ctx.lineTo(19, -3);
  ctx.lineTo(19, 2.5);
  ctx.lineTo(3.5, 2.5);
  ctx.lineTo(2.8, 13.5);
  ctx.lineTo(8.5, 16);
  ctx.lineTo(8.5, 19.5);
  ctx.lineTo(0, 17.5);
  ctx.lineTo(-8.5, 19.5);
  ctx.lineTo(-8.5, 16);
  ctx.lineTo(-2.8, 13.5);
  ctx.lineTo(-3.5, 2.5);
  ctx.lineTo(-19, 2.5);
  ctx.lineTo(-19, -3);
  ctx.lineTo(-3.5, -5.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore(); // end translate(cx, cardCy)

  // Exact Garmin AXIS Lateral Deviation Bar ("o  NO DTK  o" or live CDI deflection!)
  const devBarW = 148;
  const devBarH = 20;
  ctx.save();
  drawRoundedRect(ctx, cx - devBarW * 0.5, latDevY - devBarH * 0.5, devBarW, devBarH, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.60)';
  ctx.fill();
  if (state.cdiSource === 'GPS' && !nav.activeIdent) {
    ctx.fillStyle = '#e0e4ec';
    ctx.font = `500 13.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO DTK', cx, latDevY + 0.5);
    for (const dx of [-58, 58]) {
      ctx.beginPath();
      ctx.arc(cx + dx, latDevY, 3.8, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  } else {
    for (const step of [-2, -1, 1, 2]) {
      ctx.beginPath();
      ctx.arc(cx + step * 26, latDevY, 3.4, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    const latDefl = state.cdiSource === 'GPS' ? nav.cdiDeflection : t.radios.nav1CdiDeflection;
    const dxPtr = Math.max(-1, Math.min(1, latDefl)) * 52;
    ctx.fillStyle = cdiColor;
    ctx.beginPath();
    ctx.moveTo(cx + dxPtr, latDevY - 6);
    ctx.lineTo(cx + dxPtr + 6, latDevY + 5);
    ctx.lineTo(cx + dxPtr - 6, latDevY + 5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Top Square Black Heading Box with Downward Pointer (Exact 02_split_pfd.png Dimensions!)
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - hdgBoxW / 2, hdgBoxTop);
  ctx.lineTo(cx + hdgBoxW / 2, hdgBoxTop);
  ctx.lineTo(cx + hdgBoxW / 2, hdgBoxTop + hdgBoxH);
  ctx.lineTo(cx + 6, hdgBoxTop + hdgBoxH);
  ctx.lineTo(cx, hdgBoxTop + hdgBoxH + 8);
  ctx.lineTo(cx - 6, hdgBoxTop + hdgBoxH);
  ctx.lineTo(cx - hdgBoxW / 2, hdgBoxTop + hdgBoxH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `500 28px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${padHeading(t.headingMagDeg)}°`, cx, hdgBoxTop + hdgBoxH * 0.5 + 1);

  // Flanking Rounded Semi-Transparent Corner Pills tucked cleanly beside 346° box (Exact 11_map.png!)
  const pillW = 68;
  const pillH = 44;
  const pillY = hdgBoxTop + 2;
  const leftPillX = cx - hdgBoxW * 0.5 - pillW - 12;
  const rightPillX = cx + hdgBoxW * 0.5 + 12;

  // HDG pill (borderless translucent dark satin)
  drawRoundedRect(ctx, leftPillX, pillY, pillW, pillH, 8);
  ctx.fillStyle = 'rgba(24, 24, 24, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#c8cdd4';
  ctx.font = `500 14px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('HDG', leftPillX + pillW * 0.5, pillY + 12);
  ctx.fillStyle = '#00ffff';
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(`${padHeading(bugs.selectedHeadingDeg)}°`, leftPillX + pillW * 0.5, pillY + 32);

  // DTK / CRS pill
  drawRoundedRect(ctx, rightPillX, pillY, pillW, pillH, 8);
  ctx.fillStyle = 'rgba(24, 24, 24, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#c8cdd4';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText(state.cdiSource === 'GPS' ? 'DTK' : 'CRS', rightPillX + pillW * 0.5, pillY + 12);
  ctx.fillStyle = cdiColor;
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(`${padHeading(bugs.selectedCourseDeg)}°`, rightPillX + pillW * 0.5, pillY + 32);

  // Bottom Navigation Source, XTK & Active Leg Banner on HSI (Exact 07_fpl.png spacing!)
  const navPillW = Math.min(266, Math.max(210, hsiR * 1.65));
  const navPillX = cx - navPillW * 0.5;
  const navPillY = height - 22;

  // XTK pill tucked neatly above FMS bar when off-course >= 0.05 NM
  if (state.cdiSource === 'GPS' && nav.activeIdent && Math.abs(nav.xtkNm) >= 0.05) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.fillRect(cx - 56, navPillY - 36, 112, 16);
    ctx.fillStyle = '#f265ff';
    ctx.font = `700 10.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`XTK  ${Math.abs(nav.xtkNm).toFixed(2)}NM`, cx, navPillY - 28);
  }

  // FMS / RNP / Active Leg bar
  ctx.fillStyle = 'rgba(0, 0, 0, 0.90)';
  ctx.fillRect(navPillX, navPillY - 18, navPillW, 17);
  ctx.fillStyle = cdiColor;
  ctx.font = `700 11px ${FONT}`;
  ctx.textAlign = 'center';
  const rnpTag = state.flightPlan.obsActive
    ? 'FMS  OBS'
    : state.flightPlan.suspended
      ? 'FMS  SUSP'
      : `FMS  RNP${nav.rnpNm.toFixed(2)}`;
  const legLabel = nav.activeIdent
    ? `  ·  ${state.flightPlan.isDirectTo ? 'D→ ' : `${nav.fromIdent ?? ''}→`}${nav.activeIdent}`
    : '';
  ctx.fillText(
    state.cdiSource === 'GPS' ? `${rnpTag}${legLabel}` : `${state.cdiSource}   ACTIVE`,
    cx,
    navPillY - 9.5
  );

  // Clean single-line DIS / ETE / ETA footer matching 07_fpl.png
  ctx.fillStyle = '#000000';
  ctx.fillRect(navPillX - 16, navPillY, navPillW + 32, 22);
  if (nav.activeIdent) {
    const disStr = nav.disNm !== null ? `${nav.disNm.toFixed(1)}NM` : '----NM';
    const eteStr =
      nav.eteSec !== null
        ? `${String(Math.floor(nav.eteSec / 60)).padStart(2, '0')}:${String(nav.eteSec % 60).padStart(2, '0')}`
        : '--:--';
    const etaStr =
      nav.etaMs !== null
        ? (() => {
            const d = new Date(nav.etaMs);
            return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}UTC`;
          })()
        : '--:--UTC';

    ctx.font = `600 10.5px ${FONT}`;
    ctx.fillStyle = '#d0d5dd';
    ctx.textAlign = 'left';
    ctx.fillText('DIS ', navPillX - 10, navPillY + 11);
    ctx.fillStyle = '#f265ff';
    ctx.fillText(disStr, navPillX + 14, navPillY + 11);

    ctx.fillStyle = '#d0d5dd';
    ctx.textAlign = 'center';
    ctx.fillText(`ETE ${eteStr}`, cx, navPillY + 11);

    ctx.fillStyle = '#f265ff';
    ctx.textAlign = 'right';
    ctx.fillText(`ETA ${etaStr}`, navPillX + navPillW + 12, navPillY + 11);
  } else {
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(`DIS ----NM`, navPillX - 8, navPillY + 11);
    ctx.textAlign = 'center';
    ctx.fillText(`ETE --:--`, cx, navPillY + 11);
    ctx.textAlign = 'right';
    ctx.fillText(`ETA --:--UTC`, navPillX + navPillW + 8, navPillY + 11);
  }

  ctx.restore(); // end HSI
  ctx.restore(); // end PFW frame
}
