import type { AxisState, DisplayId } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { renderSvtLayer } from './SvtRenderer.js';

const DEG2RAD = Math.PI / 180;
const FONT = '"Bahnschrift SemiCondensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif';

// Smoothed per-display airspeed acceleration (kt/s) for 6-second Garmin magenta trend vector
const iasTrendState = new Map<string, { lastIas: number; lastMs: number; rateKtPerSec: number }>();
const altCaptureState = new Map<
  DisplayId,
  {
    targetFt: number;
    captured: boolean;
    approachStartMs: number | null;
    captureStartMs: number | null;
    devStartMs: number | null;
  }
>();
// Garmin AXIS Guide 190-03123: Minimums alerting inhibited on ground and until climbing >= MIN + 150 ft;
// resets if climbing back through MIN + 50 ft after reaching minimums.
const minimumsAlertState = new Map<DisplayId, { targetFt: number; armed: boolean; triggered: boolean }>();
const gMeterPeaks = { minG: 1.0, maxG: 1.0 };

export function resetGMeterPeaks(): void {
  gMeterPeaks.minG = 1.0;
  gMeterPeaks.maxG = 1.0;
}

function sampleIasRateKtPerSec(displayId: string, iasKt: number, nowMs: number): number {
  const prev = iasTrendState.get(displayId);
  if (!prev) {
    iasTrendState.set(displayId, { lastIas: iasKt, lastMs: nowMs, rateKtPerSec: 0 });
    return 0;
  }
  const dtSec = (nowMs - prev.lastMs) / 1000;
  if (dtSec >= 0.04 && dtSec <= 1.5) {
    const inst = (iasKt - prev.lastIas) / dtSec;
    prev.rateKtPerSec = prev.rateKtPerSec * 0.82 + Math.max(-15, Math.min(15, inst)) * 0.18;
    prev.lastIas = iasKt;
    prev.lastMs = nowMs;
  } else if (dtSec > 1.5) {
    prev.lastIas = iasKt;
    prev.lastMs = nowMs;
    prev.rateKtPerSec = 0;
  }
  return prev.rateKtPerSec;
}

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

/**
 * Pure Heading-Up local tangent plane projection (screen +x = right of nose, -y = ahead of nose).
 */
export function projectHeadingUpNm(
  lat: number,
  lon: number,
  ownLat: number,
  ownLon: number,
  headingDeg: number,
  pxPerNm: number
): { x: number; y: number } {
  const cosLat = Math.max(0.2, Math.cos(ownLat * DEG2RAD));
  const eNm = (lon - ownLon) * 60 * cosLat;
  const nNm = (lat - ownLat) * 60;
  const hdgRad = headingDeg * DEG2RAD;
  const cosH = Math.cos(hdgRad);
  const sinH = Math.sin(hdgRad);
  const rightNm = eNm * cosH - nNm * sinH;
  const fwdNm = nNm * cosH + eNm * sinH;
  return { x: rightNm * pxPerNm, y: -fwdNm * pxPerNm };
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

export type PfwTouchTarget =
  | 'BARO'
  | 'ALT_BUG'
  | 'IAS_BUG'
  | 'HDG_PILL'
  | 'DTK_PILL'
  | 'HSI_CENTER'
  | 'AFCS_FMA'
  | null;

/**
 * Exact pixel hit-test for direct-touch Garmin AXIS PFD controls (works in both Split & Full PFD).
 */
export function hitTestPfw(x: number, y: number, width: number, height: number): PfwTouchTarget {
  if (width <= 0 || height <= 0) return null;
  const cx = width * 0.5;
  const adiCy = height * 0.3388;
  const centerClusterW = Math.min(width, 574);
  const pfdClusterW = width > 720 ? Math.min(width, 650) : centerClusterW;
  const pfdLeft = cx - pfdClusterW * 0.5;
  const pfdRight = cx + pfdClusterW * 0.5;

  // 1. AFCS FMA Scoreboard (top center)
  const fmaW = Math.min(352, centerClusterW * 0.60);
  const fmaH = 42;
  const fmaX = cx - fmaW * 0.5;
  if (x >= fmaX && x <= fmaX + fmaW && y >= 0 && y <= fmaH + 4) return 'AFCS_FMA';

  // 2. IAS / ALT Tape geometry
  const isNarrowPfd = width < 500;
  const marginX = Math.round(pfdLeft + pfdClusterW * (isNarrowPfd ? 0.024 : 0.048));
  const tapeW = isNarrowPfd
    ? Math.max(78, Math.round(width * 0.19))
    : Math.max(94, Math.min(108, Math.round(centerClusterW * 0.184)));
  const tapeTop = Math.max(44, Math.round(height * 0.072));
  const headerH = 30;
  const iasBodyY = tapeTop + headerH;
  const tapeH = Math.max(210, Math.round((adiCy - iasBodyY) * 2));

  if (x >= marginX && x <= marginX + tapeW && y >= tapeTop && y <= tapeTop + headerH + 4) {
    return 'IAS_BUG';
  }

  const vsiW = isNarrowPfd ? 24 : 28;
  const altW = isNarrowPfd
    ? Math.max(78, Math.round(width * 0.185))
    : Math.max(94, Math.min(106, Math.round(centerClusterW * 0.177)));
  const altX = Math.round(pfdRight - 4 - vsiW - altW);
  if (x >= altX && x <= altX + altW && y >= tapeTop && y <= tapeTop + headerH + 4) {
    return 'ALT_BUG';
  }

  const baroY = iasBodyY + tapeH + 2;
  if (x >= altX && x <= altX + altW && y >= baroY - 2 && y <= baroY + 34) {
    return 'BARO';
  }

  // 3. HDG & DTK/CRS Pills flanking HSI Heading Box
  const hsiR = Math.min(centerClusterW * 0.271, height * 0.239);
  const hsiCy = height * 0.795;
  const hdgBoxW = isNarrowPfd ? 66 : 78;
  const hdgBoxTop = hsiCy - hsiR - 36;
  const pillW = isNarrowPfd ? 54 : 68;
  const pillH = 44;
  const pillY = hdgBoxTop + 2;
  const pillGap = isNarrowPfd ? 6 : 12;
  const leftPillX = cx - hdgBoxW * 0.5 - pillW - pillGap;
  const rightPillX = cx + hdgBoxW * 0.5 + pillGap;

  if (x >= leftPillX && x <= leftPillX + pillW && y >= pillY && y <= pillY + pillH) {
    return 'HDG_PILL';
  }
  if (x >= rightPillX && x <= rightPillX + pillW && y >= pillY && y <= pillY + pillH) {
    return 'DTK_PILL';
  }

  // 4. HSI Center (Tap to toggle 360° / ARC mode)
  const distHsi = Math.hypot(x - cx, y - hsiCy);
  if (distHsi <= hsiR * 0.55) {
    return 'HSI_CENTER';
  }

  return null;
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
export interface PfwDisplayPrefs {
  altMeters: boolean;
  baroUnits: 'IN' | 'HPA';
  fdStyle: 'SINGLE' | 'DUAL';
  hdgRef?: 'MAG' | 'TRUE';
  svtPathways?: boolean;
  aoaGauge?: boolean;
  gMeter?: 'AUTO' | 'ON' | 'OFF';
}

export function renderPfwCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AxisState,
  displayId: DisplayId,
  world?: WorldSnapshot,
  svtEnabled = true,
  displayPrefs?: PfwDisplayPrefs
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
  const adiCy = height * 0.3388; // 216.8px exact Trainer horizon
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

  // 1B. TRUE PER-PIXEL VOXELSPACE 2.5D SYNTHETIC VISION (+ 3D Magenta Pathways HITS Boxes!)
  // Declutter SVT runway/airport markers during Unusual Attitude recovery (>+30° / <-20° pitch or >65° bank!)
  const isUnusualAttitude = t.pitchDeg > 30 || t.pitchDeg < -20 || Math.abs(t.bankDeg) > 65;
  if (svtEnabled && world && !isUnusualAttitude) {
    const activeWpt =
      state.flightPlan.activeLegIndex >= 0 ? state.flightPlan.waypoints[state.flightPlan.activeLegIndex] : null;
    let pathwayTargetAltFt = activeWpt?.altitudeConstraintFt ?? bugs.selectedAltitudeFt;
    if (
      activeWpt &&
      (activeWpt.legRole === 'MAP' || state.afcs.verticalActive === 'GP' || state.afcs.verticalActive === 'GS')
    ) {
      // On final approach (MAP / GP / GS), anchor 3D HITS tunnel to runway threshold elevation (+50 ft TCH)
      // instead of missed-approach selectedAltitudeFt!
      const nearestApt = world.navdata?.airports?.find(
        (a) => Math.hypot((a.lat - activeWpt.lat) * 60, (a.lon - activeWpt.lon) * 60) < 3.0
      );
      const rwyElevFt =
        activeWpt.elevFt && activeWpt.elevFt > 0
          ? activeWpt.elevFt
          : nearestApt?.elevFt ?? Math.max(0, t.indicatedAltFt - t.radarAltFt);
      pathwayTargetAltFt = rwyElevFt + 50;
    }
    const pathwayTarget =
      displayPrefs?.svtPathways !== false && activeWpt && state.flightPlan.nav.dtkDeg !== null
        ? {
            targetLat: activeWpt.lat,
            targetLon: activeWpt.lon,
            targetAltFt: pathwayTargetAltFt,
            courseTrueDeg: state.flightPlan.nav.dtkDeg + (t.headingTrueDeg - t.headingMagDeg),
          }
        : null;
    renderSvtLayer(ctx, width, height, cx, adiCy, pxPerDegPitch, t, world, pathwayTarget);
  }

  // Exact 1:1 Trainer calibration measured from 11_map.png (566px Split PFD) & 01_full_pfd.png (650px Full PFD spread!):
  const centerClusterW = Math.min(width, 574);
  const pfdClusterW = width > 720 ? Math.min(width, 650) : centerClusterW;
  const pfdLeft = cx - pfdClusterW * 0.5;
  const pfdRight = cx + pfdClusterW * 0.5;

  const isNarrowPfd = width < 500;
  const rollRadius = Math.min(centerClusterW * 0.252, height * 0.2225); // 142.4px -> roll arc top at 74.4px!
  const hsiR = Math.min(centerClusterW * 0.271, height * 0.239); // 153px exact outer compass ring!
  const hsiCy = height * 0.795; // 509px exact HSI center (0px delta on 346° box, outer ring, inner circle & dots!)
  const hdgBoxW = isNarrowPfd ? 66 : 78;
  const hdgBoxH = 34;
  const hdgBoxTop = hsiCy - hsiR - 36;
  const latDevY = hdgBoxTop - 16;

  // Clip pitch ladder strictly inside the clear ADI window (below slip/skid bar, well above LatDev/HDG pills)
  const pitchClipTop = adiCy - rollRadius + 36;
  const pitchClipBot = Math.max(adiCy + 40, latDevY - 18);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - pfdClusterW * 0.22, pitchClipTop, pfdClusterW * 0.44, pitchClipBot - pitchClipTop);
  ctx.clip();

  ctx.translate(cx, adiCy);
  ctx.rotate(bankRad);
  ctx.translate(0, pitchOffset);

  ctx.font = `500 18px ${FONT}`;
  ctx.textBaseline = 'middle';

  for (let deg = -60; deg <= 60; deg += 2.5) {
    if (deg === 0) continue;
    // Above 25 deg pitch only show 5-deg/10-deg lines + extreme pitch red recovery chevrons!
    if (Math.abs(deg) > 25 && deg % 5 !== 0) continue;
    const y = -deg * pxPerDegPitch;
    if (Math.abs(y + pitchOffset) > height * 0.65) continue;

    // Exact Garmin AXIS Unusual-Attitude Red Recovery Chevrons (SVT_Unusual_Attitudes__GUID-17AA6E04!)
    const isExtremePitch = deg >= 30 || deg <= -20;
    if (isExtremePitch && deg % 10 === 0) {
      const pointDir = deg > 0 ? 1 : -1; // +1 points DOWN toward horizon (nose high), -1 points UP (nose low)
      const tipY = y + pointDir * 6;
      const baseY = y - pointDir * 36;
      ctx.fillStyle = '#ff0000';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, tipY);
      ctx.lineTo(-34, baseY);
      ctx.lineTo(-19, baseY);
      ctx.lineTo(0, tipY - pointDir * 14);
      ctx.lineTo(19, baseY);
      ctx.lineTo(34, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const isTen = deg % 10 === 0;
    const isFive = deg % 5 === 0 && !isTen;
    // Skip intermediate 5-deg bars on extreme pitch so red recovery chevrons remain 100% uncluttered!
    if (isExtremePitch && !isTen) continue;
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

  // Exact Garmin AXIS Unusual-Attitude Aids (SVT_Unusual_Attitudes__GUID-17AA6E04!):
  // 1) Dashed white artificial horizon cue pinned to edge when real horizon leaves ADI
  // 2) Classic sliding inclinometer ball (| o |) above Lateral Deviation Bar
  // 3) High-visibility red TERRAIN TAWS banner below AFCS FMA when warning active
  if (isUnusualAttitude) {
    if (t.pitchDeg < -20 || t.pitchDeg > 30) {
      const refY = t.pitchDeg < -20 ? adiCy - rollRadius + 2 : pitchClipBot - 4;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - pfdClusterW * 0.36, 36, pfdClusterW * 0.72, height - 36);
      ctx.clip();
      ctx.translate(cx, refY);
      ctx.rotate(bankRad * 0.35);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 5.4;
      ctx.setLineDash([28, 16]);
      ctx.beginPath();
      ctx.moveTo(-220, 0);
      ctx.lineTo(220, 0);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-220, 0);
      ctx.lineTo(220, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Classic Inclinometer Ball pill above NO DTK / LatDev bar
    const incW = 108;
    const incH = 22;
    const incY = latDevY - 26;
    ctx.save();
    drawRoundedRect(ctx, cx - incW * 0.5, incY - incH * 0.5, incW, incH, 4);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 10, incY - 8);
    ctx.lineTo(cx - 10, incY + 8);
    ctx.moveTo(cx + 10, incY - 8);
    ctx.lineTo(cx + 10, incY + 8);
    ctx.stroke();
    const ballX = cx + Math.max(-36, Math.min(36, t.slipSkidBall * 36));
    const ballGrad = ctx.createRadialGradient(ballX - 2, incY - 2, 1, ballX, incY, 8);
    ballGrad.addColorStop(0, '#ffffff');
    ballGrad.addColorStop(1, '#b8c0cc');
    ctx.fillStyle = ballGrad;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ballX, incY, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  const terrainWarn = state.alerts.find((a) => a.severity === 'WARNING' && /TERRAIN|PULL UP/i.test(a.message));
  if (terrainWarn) {
    ctx.save();
    const twX = cx - pfdClusterW * 0.252;
    const twY = 42;
    drawRoundedRect(ctx, twX, twY, 78, 22, 3);
    ctx.fillStyle = '#ff1a1a';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(terrainWarn.message.slice(0, 8).toUpperCase(), twX + 39, twY + 11.5);
    ctx.restore();
  }

  // Authentic Garmin AXIS Curved Angle of Attack (AOA) Indicator (Pilot's Guide: Angle of Attack!)
  if (displayPrefs?.aoaGauge && !isNarrowPfd) {
    const aoaCx = pfdLeft + 162;
    const aoaCy = 70;
    const aoaR = 22;
    // Live SimConnect aoaNormalized (0..1) with aerodynamic pitch-FPA fallback when sim value is 0
    const gsFpm = Math.max(100, t.groundSpeedKt * (6076.115 / 60));
    const fpaDeg = t.groundSpeedKt > 20 ? (Math.atan2(t.verticalSpeedFpm, gsFpm) * 180) / Math.PI : 0;
    const rawAoaDeg = t.onGround ? 0 : Math.max(-2, Math.min(18, t.pitchDeg - fpaDeg + 2.5));
    const estNorm = t.onGround ? 0.08 : Math.max(0.05, Math.min(1.0, (rawAoaDeg + 1) / 16));
    const aoaNorm = t.aoaNormalized > 0.01 ? Math.max(0.05, Math.min(1.0, t.aoaNormalized)) : estNorm;

    ctx.save();
    // Dark translucent circular AOA housing
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.beginPath();
    ctx.arc(aoaCx, aoaCy, aoaR + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Colored curved arc segments: green (bottom) -> yellow (upper) -> red (top stall limit)
    const startAng = 140 * DEG2RAD;
    const endAng = -40 * DEG2RAD;
    const span = endAng - startAng; // -180 deg clockwise-up
    const drawSeg = (f0: number, f1: number, col: string, lw: number) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(aoaCx, aoaCy, aoaR - 2, startAng + span * f0, startAng + span * f1, true);
      ctx.stroke();
    };
    drawSeg(0.0, 0.62, '#18dc18', 4.5);
    drawSeg(0.62, 0.84, '#ffd000', 4.5);
    drawSeg(0.84, 1.0, '#ff2424', 5.2);

    // Moving white/amber/red pointer needle
    const ptrAng = startAng + span * aoaNorm;
    const ptrCol = aoaNorm >= 0.84 ? '#ff2424' : aoaNorm >= 0.62 ? '#ffd000' : '#ffffff';
    ctx.strokeStyle = ptrCol;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(aoaCx, aoaCy);
    ctx.lineTo(aoaCx + Math.cos(ptrAng) * (aoaR - 4), aoaCy + Math.sin(ptrAng) * (aoaR - 4));
    ctx.stroke();

    ctx.fillStyle = '#cfd4dc';
    ctx.font = `700 9.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AOA', aoaCx + 4, aoaCy + 14);
    ctx.restore();
  }

  // Authentic Garmin AXIS G-Meter Arc (-1.5G to +4.0G) with Session Peak Min/Max Markers!
  const liveG = Number.isFinite(t.gLoad) && Math.abs(t.gLoad) > 0.01 ? t.gLoad : 1.0;
  if (!t.onGround) {
    if (liveG > gMeterPeaks.maxG) gMeterPeaks.maxG = Math.min(6, liveG);
    if (liveG < gMeterPeaks.minG) gMeterPeaks.minG = Math.max(-3, liveG);
  }
  const gMode = displayPrefs?.gMeter ?? 'AUTO';
  const showGMeter =
    !isNarrowPfd &&
    (gMode === 'ON' || (gMode === 'AUTO' && !t.onGround && (liveG >= 1.35 || liveG <= 0.70)));
  if (showGMeter) {
    const gCx = pfdLeft + 153;
    const gCy = displayPrefs?.aoaGauge ? 176 : 70;
    const gR = 19;
    const gMinScale = -1.5;
    const gMaxScale = 4.0;
    const gToAng = (g: number) => {
      const f = Math.max(0, Math.min(1, (g - gMinScale) / (gMaxScale - gMinScale)));
      return (140 - f * 220) * DEG2RAD;
    };

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.74)';
    ctx.beginPath();
    ctx.arc(gCx, gCy, gR + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Base arc (white normal, red beyond +3.8G and below -1.0G)
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(gCx, gCy, gR - 2, gToAng(-1.0), gToAng(3.8), true);
    ctx.stroke();

    ctx.strokeStyle = '#ff2424';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(gCx, gCy, gR - 2, gToAng(3.8), gToAng(4.0), true);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gCx, gCy, gR - 2, gToAng(-1.5), gToAng(-1.0), true);
    ctx.stroke();

    // Cyan Peak Max & Min G caret markers
    for (const pk of [gMeterPeaks.minG, gMeterPeaks.maxG]) {
      const pa = gToAng(pk);
      ctx.fillStyle = '#00ffff';
      ctx.beginPath();
      ctx.arc(gCx + Math.cos(pa) * (gR - 2), gCy + Math.sin(pa) * (gR - 2), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Live G needle
    const na = gToAng(liveG);
    ctx.strokeStyle = liveG >= 3.8 || liveG <= -1.0 ? '#ff2424' : '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(gCx, gCy);
    ctx.lineTo(gCx + Math.cos(na) * (gR - 4), gCy + Math.sin(na) * (gR - 4));
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${liveG.toFixed(1)}G`, gCx, gCy + 14);
    ctx.restore();
  }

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
      // Fixed white downward apex triangle (Exact 11_map.png measured pfdY=58..72!)
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, -rollRadius - 1.5);
      ctx.lineTo(-8.5, -rollRadius - 15.5);
      ctx.lineTo(8.5, -rollRadius - 15.5);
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

  // Moving roll pointer + trapezoidal slip/skid bar (Exact 11_map.png measured pfdY=79..93 & 95..100!)
  ctx.save();
  ctx.rotate(bankRad);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, -rollRadius + 3.5);
  ctx.lineTo(-8.5, -rollRadius + 18);
  ctx.lineTo(8.5, -rollRadius + 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const slipPx = Math.max(-22, Math.min(22, t.slipSkidBall * 22));
  ctx.beginPath();
  ctx.moveTo(-9 + slipPx, -rollRadius + 20.5);
  ctx.lineTo(9 + slipPx, -rollRadius + 20.5);
  ctx.lineTo(11.5 + slipPx, -rollRadius + 26);
  ctx.lineTo(-11.5 + slipPx, -rollRadius + 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // =========================================================================
  // 3. FLIGHT DIRECTOR (MAGENTA SINGLE-CUE V-BAR OR DUAL-CUE CROSSHAIRS) & 3D-BEVELED AIRCRAFT SYMBOL
  // =========================================================================
  if (afcs.fdActive) {
    ctx.save();
    ctx.translate(cx, adiCy);
    const fdY = Math.max(-46, Math.min(46, -(afcs.fdPitchDeg - t.pitchDeg) * pxPerDegPitch));
    ctx.fillStyle = '#f265ff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.3;

    if (displayPrefs?.fdStyle === 'DUAL') {
      // Exact Garmin AXIS Dual-Cue Flight Director (GUID-955E92F5): orthogonal pitch + roll command bars!
      const fdX = Math.max(-46, Math.min(46, (afcs.fdBankDeg - t.bankDeg) * 1.9));
      // Horizontal pitch command bar
      ctx.fillRect(-58, fdY - 2.6, 116, 5.2);
      ctx.strokeRect(-58, fdY - 2.6, 116, 5.2);
      // Vertical roll command bar
      ctx.fillRect(fdX - 2.6, -54, 5.2, 108);
      ctx.strokeRect(fdX - 2.6, -54, 5.2, 108);
    } else {
      // Single-Cue Magenta V-Bar chevron
      ctx.rotate((afcs.fdBankDeg - t.bankDeg) * DEG2RAD);
      ctx.translate(0, fdY);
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
    }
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
  // 4. FLOATING TRANSLUCENT NAVY AFCS STATUS BOX (Exact AFCS_Status_Box & 01_full_pfd Match!)
  //    Empty dark-navy divided bar when FD & AP are both OFF; bright green active modes when ON!
  // =========================================================================
  const fmaW = Math.min(352, centerClusterW * 0.60);
  const fmaH = 42;
  const fmaX = cx - fmaW * 0.5;
  const afcsVisible = afcs.fdActive || afcs.apEngaged || afcs.uspActive || afcs.espActive;
  ctx.save();
  drawRoundedRect(ctx, fmaX, -4, fmaW, fmaH + 4, 6);
  ctx.fillStyle = afcsVisible ? 'rgba(3, 36, 86, 0.88)' : 'rgba(0, 32, 84, 0.42)';
  ctx.fill();

  // Crisp vertical black dividers (Exact AFCS_Status_Box__GUID-F24AD4BD)
  ctx.fillStyle = '#000000';
  ctx.fillRect(fmaX + fmaW * 0.29, 3, 2, fmaH - 6);
  ctx.fillRect(fmaX + fmaW * 0.56, 3, 2, fmaH - 6);

  if (afcsVisible) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Lateral active + armed
    if (afcs.fdActive || afcs.apEngaged) {
      ctx.font = `700 18.5px ${FONT}`;
      ctx.fillStyle = '#00ff00';
      ctx.fillText(afcs.lateralActive, fmaX + fmaW * 0.145, 13.5);
      if (afcs.lateralArmed) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 13px ${FONT}`;
        ctx.fillText(afcs.lateralArmed, fmaX + fmaW * 0.145, 31.5);
      }
    }

    // AP / YD / ESP / USP center
    ctx.font = `700 18.5px ${FONT}`;
    const apWarn = afcs.uspActive || afcs.espActive;
    ctx.fillStyle = apWarn ? '#ffd000' : afcs.apEngaged ? '#00ff00' : '#d8e0eb';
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
    ctx.fillText(apText, fmaX + fmaW * 0.425, 14);

    // Vertical active + live reference with authentic smaller unit suffix (VS ↑600FPM, IAS 76KT, ALT 5000FT) + armed below
    if (afcs.fdActive || afcs.apEngaged) {
      const vertCx = fmaX + fmaW * 0.78;
      ctx.fillStyle = '#00ff00';
      const rawVert = afcs.verticalRefLabel
        ? `${afcs.verticalActive} ${afcs.verticalRefLabel}`
        : afcs.verticalActive;
      const unitMatch = rawVert.match(/^(.*?)(FPM|FT|KT)$/);
      if (unitMatch) {
        const mainPart = unitMatch[1];
        const unitPart = unitMatch[2];
        const mainSize = mainPart.length >= 8 ? 16.5 : 18;
        const unitSize = 12.5;
        ctx.font = `700 ${mainSize}px ${FONT}`;
        const mainW = ctx.measureText(mainPart).width;
        ctx.font = `700 ${unitSize}px ${FONT}`;
        const unitW = ctx.measureText(unitPart).width;
        const startX = vertCx - (mainW + unitW) * 0.5;
        ctx.textAlign = 'left';
        ctx.font = `700 ${mainSize}px ${FONT}`;
        ctx.fillText(mainPart, startX, 13.5);
        ctx.font = `700 ${unitSize}px ${FONT}`;
        ctx.fillText(unitPart, startX + mainW + 0.5, 15);
        ctx.textAlign = 'center';
      } else {
        ctx.font = `700 18.5px ${FONT}`;
        ctx.fillText(rawVert, vertCx, 13.5);
      }
      if (afcs.verticalArmed) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 13px ${FONT}`;
        ctx.fillText(afcs.verticalArmed, vertCx, 31.5);
      }
    }
  }
  ctx.restore();

  // =========================================================================
  // 5. FLOATING BORDERLESS GLASS AIRSPEED TAPE (Exact 11_map.png & 01_full_pfd.png 1:1 Alignment!)
  // =========================================================================
  const marginX = Math.round(pfdLeft + pfdClusterW * (isNarrowPfd ? 0.024 : 0.048)); // 27px on 566px Split PFD; centered in Full PFD!
  const tapeW = isNarrowPfd
    ? Math.max(78, Math.round(width * 0.19))
    : Math.max(94, Math.min(108, Math.round(centerClusterW * 0.184))); // 104px exact!
  const tapeTop = Math.max(44, Math.round(height * 0.072)); // 46px on 640px PFD
  const headerH = 30;
  const iasBodyY = tapeTop + headerH;
  const tapeMidY = adiCy; // Align airspeed & altimeter centers EXACTLY with the horizon line!
  const tapeH = Math.max(210, Math.round((tapeMidY - iasBodyY) * 2)); // ~282px symmetric around horizon!
  const displayIas = Math.max(20, t.iasKt); // Real Garmin AXIS parks airspeed tape at 20 KT below 20 KT!
  const pxPerKt = tapeH / 59; // ~4.78px/kt exact 0px-delta match to Trainer 30/40/50 KT spacing!

  // Selected IAS rounded header — ALWAYS visible in real Garmin AXIS (shows cyan "---KT" when IAS mode inactive, "76KT" when IAS active!)
  const showSelectedIas = state.afcs.verticalActive === 'IAS';
  ctx.save();
  drawRoundedRect(ctx, marginX, tapeTop, tapeW, headerH, 6);
  ctx.fillStyle = 'rgba(0, 10, 26, 0.78)';
  ctx.fill();

  ctx.fillStyle = '#00ffff';
  ctx.textBaseline = 'middle';
  const iasValStr = showSelectedIas ? `${Math.round(bugs.selectedIasKt)}` : '---';
  ctx.font = `500 13px ${FONT}`;
  const ktW = ctx.measureText('KT').width;
  const ktRightX = marginX + tapeW - 14;
  ctx.textAlign = 'right';
  ctx.fillText('KT', ktRightX, tapeTop + headerH * 0.5 + 2);
  ctx.font = `500 20px ${FONT}`;
  ctx.fillText(iasValStr, ktRightX - ktW - 1, tapeTop + headerH * 0.5 + 1);

  // Cyan IAS bug icon on top-right of header (exact trainer "---KT ◧" / "100KT ◧"!)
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

  // Aircraft-dependent V-speed color bands along right edge of airspeed tape (Exact 10px Trainer width!)
  const bandW = 10;
  const vBandX = marginX + tapeW - bandW;
  const drawSpeedBand = (lo: number, hi: number, color: string, xOff = 0, bw = bandW) => {
    const y1 = tapeMidY - (hi - displayIas) * pxPerKt;
    const y2 = tapeMidY - (lo - displayIas) * pxPerKt;
    if (y2 > y1) {
      ctx.fillStyle = color;
      ctx.fillRect(vBandX + xOff, y1, bw, y2 - y1);
    }
  };
  // Low-speed stall red band (20 KT -> Vs1), Green normal (Vs1 -> Vno), Yellow caution (Vno -> Vne)
  drawSpeedBand(20, airframe.vSpeeds.vs1, '#ff1a1a');
  drawSpeedBand(airframe.vSpeeds.vs1, airframe.vSpeeds.vno, '#00d800');
  drawSpeedBand(airframe.vSpeeds.vno, airframe.vSpeeds.vne, '#ffd000');

  // Red & White Vne Overspeed Barber Pole above Vne
  const vneTopY = tapeMidY - (airframe.vSpeeds.vne + 120 - displayIas) * pxPerKt;
  const vneBotY = tapeMidY - (airframe.vSpeeds.vne - displayIas) * pxPerKt;
  if (vneBotY > iasBodyY && vneTopY < iasBodyY + tapeH) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(vBandX, Math.max(iasBodyY, vneTopY), bandW, Math.min(iasBodyY + tapeH, vneBotY) - Math.max(iasBodyY, vneTopY));
    ctx.clip();
    ctx.fillStyle = '#ff1a1a';
    ctx.fillRect(vBandX, vneTopY, bandW, vneBotY - vneTopY);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    for (let sy = Math.max(iasBodyY, vneTopY) - 12; sy < Math.min(iasBodyY + tapeH, vneBotY) + 12; sy += 10) {
      ctx.beginPath();
      ctx.moveTo(vBandX - 2, sy + 6);
      ctx.lineTo(vBandX + bandW + 2, sy - 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // White Flap Operating Arc (Vs0 -> Vfe) flush on outermost right 4px edge (exact Garmin AXIS/G1000!)
  drawSpeedBand(airframe.vSpeeds.vs0, airframe.vSpeeds.vfe, '#ffffff', bandW - 4, 4);

  // Ticks & numerals drawn cleanly OVER the color bands (Exact 11_map.png!)
  const iasMin = Math.max(20, Math.floor((displayIas - 45) / 5) * 5);
  const iasMax = Math.ceil((displayIas + 45) / 5) * 5;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 25px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let kt = iasMin; kt <= iasMax; kt += 5) {
    const y = tapeMidY - (kt - displayIas) * pxPerKt;
    const isMajor = kt % 10 === 0;
    ctx.lineWidth = isMajor ? 2.2 : 1.6;
    ctx.beginPath();
    ctx.moveTo(marginX + tapeW, y);
    ctx.lineTo(marginX + tapeW - (isMajor ? 18 : 11), y);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(kt), marginX + tapeW - 22, y + 1);
    }
  }

  // 6-Second Magenta Airspeed Trend Vector (Exact Airspeed_Indicator__GUID-93D73E3E!)
  const iasRate = sampleIasRateKtPerSec(displayId, t.iasKt, state.serverTimeMs || Date.now());
  const trendDeltaKt = iasRate * 6.0;
  if (t.iasKt >= 20 && Math.abs(trendDeltaKt) >= 1.2) {
    const trendPx = Math.max(-(tapeH * 0.46), Math.min(tapeH * 0.46, -trendDeltaKt * pxPerKt));
    ctx.fillStyle = '#f265ff';
    ctx.fillRect(marginX + tapeW - 4, trendPx < 0 ? tapeMidY + trendPx : tapeMidY, 4, Math.abs(trendPx));
  }

  // Cyan Selected IAS bug on tape edge (only when IAS mode is active)
  if (showSelectedIas) {
    const iasBugY = Math.max(
      iasBodyY + 6,
      Math.min(iasBodyY + tapeH - 6, tapeMidY - (bugs.selectedIasKt - displayIas) * pxPerKt)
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
  }

  ctx.restore();

  // V-speed reference flags (G, Y, X) tucked cleanly along RIGHT edge of Airspeed tape (never colliding with Airspeed drum!)
  {
    const vSpeedBugs: Array<[string, number]> = [
      ['G', airframe.vSpeeds.vg],
      ['Y', airframe.vSpeeds.vy],
      ['X', airframe.vSpeeds.vx],
    ];
    ctx.save();
    ctx.font = `700 9.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [tag, spd] of vSpeedBugs) {
      const y = tapeMidY - (spd - displayIas) * pxPerKt;
      if (y >= iasBodyY + 8 && y <= iasBodyY + tapeH - 8) {
        const fx = marginX + tapeW + 1;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(fx, y);
        ctx.lineTo(fx + 4, y - 6.5);
        ctx.lineTo(fx + 16, y - 6.5);
        ctx.lineTo(fx + 16, y + 6.5);
        ctx.lineTo(fx + 4, y + 6.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#00ffff';
        ctx.fillText(tag, fx + 10, y + 0.5);
      }
    }
    ctx.restore();
  }

  // Exact Garmin AXIS Notched Rolling-Drum Airspeed Chevron (Exact Airspeed_Indicator__GUID-93D73E3E tight digit spacing!)
  const spdVal = Math.max(0, t.iasKt);
  const spdInt = Math.floor(spdVal);
  const spdFrac = spdVal - spdInt;
  const boxX = marginX + 13;
  const drumW = 23;
  const drumRight = marginX + tapeW - 23;
  const drumLeft = drumRight - drumW;
  const ptrTipX = marginX + tapeW - 9;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#e4e8ef';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(boxX + 3, tapeMidY - 22);
  ctx.lineTo(drumLeft - 2, tapeMidY - 22);
  ctx.quadraticCurveTo(drumLeft, tapeMidY - 22, drumLeft, tapeMidY - 24);
  ctx.lineTo(drumLeft, tapeMidY - 35);
  ctx.quadraticCurveTo(drumLeft, tapeMidY - 37, drumLeft + 2, tapeMidY - 37);
  ctx.lineTo(drumRight - 2, tapeMidY - 37);
  ctx.quadraticCurveTo(drumRight, tapeMidY - 37, drumRight, tapeMidY - 35);
  ctx.lineTo(drumRight, tapeMidY - 12);
  ctx.lineTo(ptrTipX, tapeMidY);
  ctx.lineTo(drumRight, tapeMidY + 12);
  ctx.lineTo(drumRight, tapeMidY + 35);
  ctx.quadraticCurveTo(drumRight, tapeMidY + 37, drumRight - 2, tapeMidY + 37);
  ctx.lineTo(drumLeft + 2, tapeMidY + 37);
  ctx.quadraticCurveTo(drumLeft, tapeMidY + 37, drumLeft, tapeMidY + 35);
  ctx.lineTo(drumLeft, tapeMidY + 24);
  ctx.quadraticCurveTo(drumLeft, tapeMidY + 22, drumLeft - 2, tapeMidY + 22);
  ctx.lineTo(boxX + 3, tapeMidY + 22);
  ctx.quadraticCurveTo(boxX, tapeMidY + 22, boxX, tapeMidY + 19);
  ctx.lineTo(boxX, tapeMidY - 19);
  ctx.quadraticCurveTo(boxX, tapeMidY - 22, boxX + 3, tapeMidY - 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Hundreds/tens digits + Rolling ones-digit wheel (tight zero-gap kerning matching Airspeed_Indicator__GUID-93D73E3E!)
  if (spdVal < 20) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('---', (boxX + drumRight) * 0.52, tapeMidY + 1);
  } else {
    const tensStr = String(Math.floor(spdInt / 10));
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 30px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(tensStr, drumLeft - 1, tapeMidY + 1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(drumLeft + 1, tapeMidY - 33, drumW - 2, 66);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.font = `500 28px ${FONT}`;
    const onesCx = drumLeft + drumW * 0.48;
    for (let off = -1; off <= 1; off++) {
      const digit = (((spdInt + off) % 10) + 10) % 10;
      const dy = (spdFrac - off) * 24;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(digit), onesCx, tapeMidY + dy + 1);
    }
    const spdFade = ctx.createLinearGradient(0, tapeMidY - 33, 0, tapeMidY + 33);
    spdFade.addColorStop(0, 'rgba(0,0,0,0.88)');
    spdFade.addColorStop(0.24, 'rgba(0,0,0,0)');
    spdFade.addColorStop(0.76, 'rgba(0,0,0,0)');
    spdFade.addColorStop(1, 'rgba(0,0,0,0.88)');
    ctx.fillStyle = spdFade;
    ctx.fillRect(drumLeft + 1, tapeMidY - 33, drumW - 2, 66);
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

  // Wind Box directly below TAS/GS (Exact PFW_Navigation_Status__GUID-4D0E818A & trainer_lcd_split:
  // "METAR °M" header ONLY on ground; clean compact box without "WIND" header airborne!)
  const windBoxY = iasFooterY + iasFooterH + 5;
  const windBoxW = Math.round(tapeW * 0.84);
  const showMetarHdr = t.onGround;
  const windBoxH = showMetarHdr ? 68 : 44;
  drawRoundedRect(ctx, marginX, windBoxY, windBoxW, windBoxH, 5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fill();

  const windBodyTop = showMetarHdr ? windBoxY + 21 : windBoxY;
  const windBodyMid = windBodyTop + (windBoxY + windBoxH - windBodyTop) * 0.5;
  if (showMetarHdr) {
    ctx.fillStyle = '#d0d5dd';
    ctx.font = `500 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('METAR °M', marginX + windBoxW * 0.5, windBoxY + 11);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(marginX + 3, windBoxY + 20, windBoxW - 6, 1);
  }

  if (t.windSpeedKt < 2) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 16.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (showMetarHdr) {
      ctx.fillText('Calm', marginX + windBoxW * 0.5, windBodyTop + 14);
      ctx.fillText('Wind', marginX + windBoxW * 0.5, windBodyTop + 32);
    } else {
      ctx.fillText('Calm Wind', marginX + windBoxW * 0.5, windBodyMid);
    }
  } else {
    const relWind = normalizeDeltaDeg(t.windDirTrueDeg + 180, t.headingTrueDeg);
    ctx.save();
    ctx.translate(marginX + 18, windBodyMid);
    ctx.rotate(relWind * DEG2RAD);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.lineTo(0, -9);
    ctx.lineTo(-4.5, -3.5);
    ctx.moveTo(0, -9);
    ctx.lineTo(4.5, -3.5);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = `500 17px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(t.windSpeedKt)}KT`, marginX + windBoxW - 6, windBodyMid);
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
    const flapFrac = Math.max(0, Math.min(1, (t.controls.flapsPct ?? 0) / 100));
    const fy = railTop + 2 + flapFrac * Math.max(0, railLen - 4);
    drawRightPointer(fx - 1, fy, 'F');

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

    const aFrac = Math.max(-1, Math.min(1, (t.controls.aileronTrimPct ?? 0) / 100));
    const aMid = (axL + axR) * 0.5 + aFrac * ((axR - axL) * 0.36);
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
  // 6. FLOATING BORDERLESS ALTIMETER + CHAMFERED VSI TAPE (RIGHT — Exact 11_map.png & 01_full_pfd.png 1:1 Match!)
  // =========================================================================
  const vsiW = isNarrowPfd ? 24 : 28;
  const altW = isNarrowPfd
    ? Math.max(78, Math.round(width * 0.185))
    : Math.max(94, Math.min(106, Math.round(centerClusterW * 0.177))); // 100px exact!
  const altX = Math.round(pfdRight - 4 - vsiW - altW); // 434px on 566px Split PFD; centered in Full PFD!
  const vsiX = altX + altW; // 534px -> rightEnd=562px (exact match to 561.3!)
  const altBodyY = tapeTop + headerH;
  const pxPerFt = tapeH / 1350; // ~0.208 px/ft -> 20.8px per 100ft, 104px per 500ft (Exact Trainer 11_map.png!)
  const aglFt = Math.max(0, t.radarAltFt);

  ctx.save();
  // Authentic Garmin AXIS Altitude Alerter (Guide 190-03123):
  // Fires 5s highlight ONLY on band transitions (not spuriously on initial display load already inside band!); inhibited during GP/GS!
  let altAlertState: 'NORMAL' | 'APPROACH' | 'CAPTURED' | 'DEVIATION' = 'NORMAL';
  const isGlideMode = state.afcs.verticalActive === 'GP' || state.afcs.verticalActive === 'GS';
  if (!t.onGround && !isGlideMode) {
    const nowMs = state.serverTimeMs || Date.now();
    const selRounded = Math.round(bugs.selectedAltitudeFt);
    const altErr = Math.abs(t.indicatedAltFt - selRounded);
    const prevCap = altCaptureState.get(displayId);
    const isFreshInit = !prevCap;
    const isBugChanged = prevCap !== undefined && Math.abs(prevCap.targetFt - selRounded) >= 50;
    const cap =
      prevCap && !isBugChanged
        ? prevCap
        : {
            targetFt: selRounded,
            captured: isFreshInit ? altErr <= 200 : false,
            approachStartMs: isFreshInit && altErr <= 1000 ? nowMs - 10000 : null,
            captureStartMs: isFreshInit && altErr <= 200 ? nowMs - 10000 : null,
            devStartMs: null,
          };
    if (altErr <= 200) {
      if (!cap.captured) {
        cap.captured = true;
        cap.captureStartMs = nowMs;
      }
      cap.devStartMs = null;
      if (cap.captureStartMs !== null && nowMs - cap.captureStartMs <= 5000) {
        altAlertState = 'CAPTURED';
      }
    } else if (cap.captured && altErr > 200) {
      if (cap.devStartMs === null) cap.devStartMs = nowMs;
      if (nowMs - cap.devStartMs <= 5000) {
        altAlertState = 'DEVIATION';
      }
    } else if (!cap.captured && altErr <= 1000) {
      if (cap.approachStartMs === null) cap.approachStartMs = nowMs;
      if (nowMs - cap.approachStartMs <= 5000) {
        altAlertState = 'APPROACH';
      }
    }
    altCaptureState.set(displayId, cap);
  }

  // Selected Altitude rounded header with Altitude Alerter state colors (Exact Altimeter__GUID-AA380157!)
  drawRoundedRect(ctx, altX, tapeTop, altW, headerH, 6);
  ctx.fillStyle =
    altAlertState === 'APPROACH'
      ? '#00e5ff'
      : altAlertState === 'DEVIATION'
        ? 'rgba(54, 34, 0, 0.92)'
        : 'rgba(0, 10, 26, 0.80)';
  ctx.fill();
  if (altAlertState === 'DEVIATION' || altAlertState === 'CAPTURED') {
    ctx.strokeStyle = altAlertState === 'DEVIATION' ? '#ffbe00' : '#00ffff';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  const altHdrFg =
    altAlertState === 'APPROACH' ? '#000000' : altAlertState === 'DEVIATION' ? '#ffbe00' : '#00ffff';

  // Alt-bug icon on left of header
  ctx.fillStyle = altHdrFg;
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

  // Tight "5000FT" kerning matching Altimeter__GUID-AA380157
  ctx.fillStyle = altHdrFg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `500 13px ${FONT}`;
  const ftW = ctx.measureText('FT').width;
  const ftRightX = altX + altW - 5;
  ctx.fillText('FT', ftRightX, tapeTop + headerH * 0.5 + 2);
  ctx.font = `500 20px ${FONT}`;
  ctx.fillText(String(Math.round(bugs.selectedAltitudeFt)), ftRightX - ftW - 1, tapeTop + headerH * 0.5 + 1);

  // Borderless dark glass Altimeter tape body
  ctx.fillStyle = 'rgba(0, 8, 22, 0.50)';
  ctx.fillRect(altX, altBodyY, altW, tapeH);

  // VNAV / Glideslope Vertical Deviation Indicator (VDI) — exact PFW_Navigation_Status__GUID-4D0E818A!
  // Integrated top cap for 'V' / 'G'; hollow magenta '<' chevron for VNAV ('V'), solid diamond for GS/GP ('G')!
  const fplNav = state.flightPlan.nav;
  const isGpActiveOrArmed =
    fplNav.cdiPhase === 'LPV' ||
    state.afcs.verticalActive === 'GP' ||
    state.afcs.verticalArmed === 'GP';
  const hasValidVdi =
    (fplNav.vdiDeflection !== null &&
      Number.isFinite(fplNav.vdiDeflection) &&
      Math.abs(fplNav.vdiDeflection) <= 2.0 &&
      (fplNav.nextConstraintAltFt !== null ||
        isGpActiveOrArmed ||
        state.afcs.verticalActive === 'VPTH')) ||
    (state.cdiSource === 'LOC1' && t.radios.nav1HasGs);
  if (hasValidVdi) {
    const vdiW = 16;
    const vdiX = altX - vdiW - 3;
    const vdiH = tapeH * 0.54;
    const vdiTop = tapeMidY - vdiH * 0.5;
    const isGs = state.cdiSource === 'LOC1' && t.radios.nav1HasGs;
    const isGlide = isGs || isGpActiveOrArmed;
    const vdiDefl = isGs ? t.radios.nav1GsDeflection : fplNav.vdiDeflection ?? 0;
    const vdiCol = isGs ? '#00ff00' : '#f265ff';

    ctx.save();
    // Integrated dark strip including 15px top cap for mode letter ('V' or 'G')
    ctx.fillStyle = 'rgba(0, 10, 26, 0.76)';
    ctx.fillRect(vdiX, vdiTop - 15, vdiW, vdiH + 15);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(vdiX, vdiTop, vdiW, 1);

    // Top mode tag cleanly inside dark cap
    ctx.fillStyle = vdiCol;
    ctx.font = `700 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isGlide ? 'G' : 'V', vdiX + vdiW * 0.5, vdiTop - 7);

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

    // Moving VDI pointer: hollow magenta '<' chevron for VNAV ('V'), solid diamond for GS/GP ('G')!
    const ptrY = tapeMidY - Math.max(-1, Math.min(1, vdiDefl)) * (vdiH * 0.42);
    if (isGlide) {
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
    } else {
      // Hollow magenta '<' VNAV caret (exact PFW_Navigation_Status__GUID-4D0E818A!)
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(vdiX + vdiW - 2.5, ptrY - 5.5);
      ctx.lineTo(vdiX + 3, ptrY);
      ctx.lineTo(vdiX + vdiW - 2.5, ptrY + 5.5);
      ctx.stroke();
      ctx.strokeStyle = '#f265ff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(vdiX + vdiW - 2.5, ptrY - 5.5);
      ctx.lineTo(vdiX + 3, ptrY);
      ctx.lineTo(vdiX + vdiW - 2.5, ptrY + 5.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Magenta VNAV Altitude Constraint Box (Exact PFW_Navigation_Status__GUID-4D0E818A:
  // Right of Selected Altitude above VSI when Full PFD has space; flush-height left of Selected Altitude in narrow Split PFD!)
  if (fplNav.nextConstraintAltFt !== null) {
    const cNum = String(Math.round(fplNav.nextConstraintAltFt));
    ctx.save();
    ctx.font = `600 14px ${FONT}`;
    const numW = ctx.measureText(cNum).width;
    ctx.font = `600 10px ${FONT}`;
    const uW = ctx.measureText('FT').width;
    const cw = Math.ceil(numW + uW + 10);
    const fitsRight = width - (altX + altW + 4) >= cw + 2;
    const cxBox = fitsRight ? altX + altW + 4 : altX - cw - 4;
    const cyBox = tapeTop + 3;
    const chBox = headerH - 6;
    drawRoundedRect(ctx, cxBox, cyBox, cw, chBox, 4);
    ctx.fillStyle = 'rgba(0, 10, 26, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#f265ff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#f265ff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const textStartX = cxBox + (cw - (numW + uW)) * 0.5;
    ctx.font = `600 14px ${FONT}`;
    ctx.fillText(cNum, textStartX, cyBox + chBox * 0.5 + 0.5);
    ctx.font = `600 10px ${FONT}`;
    ctx.fillText('FT', textStartX + numW, cyBox + chBox * 0.5 + 1.5);
    ctx.restore();
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(altX, altBodyY, altW, tapeH);
  ctx.clip();

  // Exact Garmin AXIS Altimeter Scaling: ticks ONLY every 100 ft (10px minor, 22px major + label every 500 ft!)
  const altMin = Math.floor((t.indicatedAltFt - 850) / 100) * 100;
  const altMax = Math.ceil((t.indicatedAltFt + 850) / 100) * 100;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';

  for (let alt = altMin; alt <= altMax; alt += 100) {
    const y = tapeMidY - (alt - t.indicatedAltFt) * pxPerFt;
    const is500 = alt % 500 === 0;
    ctx.lineWidth = is500 ? 2.2 : 1.8;
    ctx.beginPath();
    ctx.moveTo(altX, y);
    ctx.lineTo(altX + (is500 ? 22 : 10), y);
    ctx.stroke();

    if (is500) {
      // Garmin AXIS style: larger condensed thousands digit + slightly smaller 3-digit hundreds (only on 500ft multiples!)
      const absAlt = Math.abs(alt);
      const sign = alt < 0 ? '-' : '';
      const thou = Math.floor(absAlt / 1000);
      const hund = String(absAlt % 1000).padStart(3, '0');
      ctx.textAlign = 'right';
      if (thou > 0) {
        ctx.font = `500 22px ${FONT}`;
        ctx.fillText(hund, altX + altW - 5, y + 1);
        ctx.font = `500 27px ${FONT}`;
        ctx.fillText(`${sign}${thou}`, altX + altW - 38, y);
      } else {
        ctx.font = `500 23px ${FONT}`;
        ctx.fillText(`${sign}${absAlt}`, altX + altW - 5, y + 1);
      }
    }
  }

  // Exact Garmin AXIS Striped Brown Ground-Level Indicator on Bottom of Altitude Tape (masks subterranean ticks/labels!)
  const yGround = tapeMidY + aglFt * pxPerFt;
  if (yGround < altBodyY + tapeH) {
    const gTop = Math.max(altBodyY, yGround);
    const gH = altBodyY + tapeH - gTop;
    ctx.save();
    ctx.beginPath();
    ctx.rect(altX, gTop, altW, gH);
    ctx.clip();

    // Warm brown terrain elevation fill (opaque enough to cleanly mask below-ground tape labels)
    ctx.fillStyle = '#6b4722';
    ctx.fillRect(altX, gTop, altW, gH);

    // Diagonal tan hazard stripes (exact Trainer 11_map.png ~26 deg down-right!)
    ctx.strokeStyle = 'rgba(182, 144, 98, 0.72)';
    ctx.lineWidth = 2.4;
    for (let sy = gTop - 40; sy < altBodyY + tapeH + 60; sy += 13) {
      ctx.beginPath();
      ctx.moveTo(altX - 4, sy);
      ctx.lineTo(altX + altW + 4, sy + altW * 0.44);
      ctx.stroke();
    }

    // Crisp tan/amber top ground-level boundary line
    if (yGround >= altBodyY) {
      ctx.strokeStyle = '#d4a86e';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(altX, yGround);
      ctx.lineTo(altX + altW, yGround);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6-Second Magenta Altitude Trend Vector along left edge of Altimeter tape (Exact Garmin AXIS!)
  const altTrendFt = (t.verticalSpeedFpm / 60) * 6.0;
  if (Math.abs(altTrendFt) >= 12) {
    const aTrendPx = Math.max(-(tapeH * 0.46), Math.min(tapeH * 0.46, -altTrendFt * pxPerFt));
    ctx.fillStyle = '#f265ff';
    ctx.fillRect(altX, aTrendPx < 0 ? tapeMidY + aTrendPx : tapeMidY, 4, Math.abs(aTrendPx));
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

  // Exact Garmin AXIS Notched Rolling-Drum Altitude Chevron (Measured 11_map.png: tip=443, body=458..502, drum=502..534!)
  const altRounded = t.indicatedAltFt;
  const alt20Base = Math.floor(altRounded / 20) * 20;
  const alt20Frac = (altRounded - alt20Base) / 20;
  const aPtrTipX = altX + 8; // 442px (cleanly points onto tick axis & cyan bug!)
  const aBoxLeft = altX + 21;
  const aBoxRight = altX + altW;
  const aDrumW = 30;
  const aDrumLeft = aBoxRight - aDrumW;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#e4e8ef';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(aPtrTipX, tapeMidY);
  ctx.lineTo(aBoxLeft, tapeMidY - 12);
  ctx.lineTo(aBoxLeft, tapeMidY - 20);
  ctx.quadraticCurveTo(aBoxLeft, tapeMidY - 22, aBoxLeft + 2, tapeMidY - 22);
  ctx.lineTo(aDrumLeft - 2, tapeMidY - 22);
  ctx.quadraticCurveTo(aDrumLeft, tapeMidY - 22, aDrumLeft, tapeMidY - 24);
  ctx.lineTo(aDrumLeft, tapeMidY - 35);
  ctx.quadraticCurveTo(aDrumLeft, tapeMidY - 37, aDrumLeft + 2, tapeMidY - 37);
  ctx.lineTo(aBoxRight - 2, tapeMidY - 37);
  ctx.quadraticCurveTo(aBoxRight, tapeMidY - 37, aBoxRight, tapeMidY - 35);
  ctx.lineTo(aBoxRight, tapeMidY + 35);
  ctx.quadraticCurveTo(aBoxRight, tapeMidY + 37, aBoxRight - 2, tapeMidY + 37);
  ctx.lineTo(aDrumLeft + 2, tapeMidY + 37);
  ctx.quadraticCurveTo(aDrumLeft, tapeMidY + 37, aDrumLeft, tapeMidY + 35);
  ctx.lineTo(aDrumLeft, tapeMidY + 24);
  ctx.quadraticCurveTo(aDrumLeft, tapeMidY + 22, aDrumLeft - 2, tapeMidY + 22);
  ctx.lineTo(aBoxLeft + 2, tapeMidY + 22);
  ctx.quadraticCurveTo(aBoxLeft, tapeMidY + 22, aBoxLeft, tapeMidY + 20);
  ctx.lineTo(aBoxLeft, tapeMidY + 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Thousands + hundreds static digits (exact Altimeter__GUID-AA380157 & Radio_AGL_RAGL tight kerning!)
  const signAlt = alt20Base < 0 ? '-' : '';
  const absBase = Math.abs(alt20Base);
  const aThou = Math.floor(absBase / 1000);
  const aHund = Math.floor((absBase % 1000) / 100);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `500 25px ${FONT}`;
  const hundStr = String(aHund);
  const hundW = ctx.measureText(hundStr).width;
  ctx.fillText(hundStr, aDrumLeft - 1, tapeMidY + 1);
  if (aThou > 0 || signAlt) {
    ctx.font = `500 31px ${FONT}`;
    ctx.fillText(`${signAlt}${aThou}`, aDrumLeft - 1 - hundW - 1, tapeMidY + 0.5);
  }

  // Rolling 20-ft wheel with smooth top/bottom drum shadow vignette (20 / 00 / 80 clearly visible!)
  ctx.save();
  ctx.beginPath();
  ctx.rect(aDrumLeft + 1, tapeMidY - 33, aDrumW - 2, 66);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.font = `500 24px ${FONT}`;
  const aDrumCx = aDrumLeft + aDrumW * 0.5;
  for (let off = -1; off <= 1; off++) {
    const val20 = (((Math.floor(absBase / 20) + off) * 20) % 100 + 100) % 100;
    const dy = (alt20Frac - off) * 23;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(val20).padStart(2, '0'), aDrumCx, tapeMidY + dy + 1);
  }
  const altFade = ctx.createLinearGradient(0, tapeMidY - 33, 0, tapeMidY + 33);
  altFade.addColorStop(0, 'rgba(0,0,0,0.88)');
  altFade.addColorStop(0.24, 'rgba(0,0,0,0)');
  altFade.addColorStop(0.76, 'rgba(0,0,0,0)');
  altFade.addColorStop(1, 'rgba(0,0,0,0.88)');
  ctx.fillStyle = altFade;
  ctx.fillRect(aDrumLeft + 1, tapeMidY - 33, aDrumW - 2, 66);
  ctx.restore();
  ctx.restore();

  // Exact Garmin AXIS Altimeter Meters Overlay (GUID-6D3DD614!)
  if (displayPrefs?.altMeters) {
    // 1. Metric Selected Altitude Pill tucked directly above the FT Selected Altitude header
    const selMeters = Math.round(bugs.selectedAltitudeFt * 0.3048);
    ctx.save();
    drawRoundedRect(ctx, altX + 6, Math.max(4, tapeTop - 22), altW - 12, 19, 4);
    ctx.fillStyle = 'rgba(0, 10, 26, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#00ffff';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#00ffff';
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${selMeters}M`, altX + altW * 0.5, Math.max(4, tapeTop - 22) + 9.5);
    ctx.restore();

    // 2. Metric Current Altitude Pill tucked cleanly above the Altimeter rolling drum chevron
    const curMeters = Math.round(t.indicatedAltFt * 0.3048);
    ctx.save();
    drawRoundedRect(ctx, aBoxLeft, tapeMidY - 58, aBoxRight - aBoxLeft, 19, 4);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.strokeStyle = '#e4e8ef';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 13.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${curMeters}M`, (aBoxLeft + aBoxRight) * 0.5, tapeMidY - 48.5);
    ctx.restore();
  }

  // Borderless Satin Dark-Gray Baro Touch Button below Altimeter (with 18,000 FT Baro Transition Amber Alert!)
  const baroY = altBodyY + tapeH + 2;
  const baroTransitionAlert =
    !t.onGround && ((t.indicatedAltFt >= 18000 && !bugs.baroStd) || (t.indicatedAltFt <= 17850 && bugs.baroStd));
  drawRoundedRect(ctx, altX, baroY, altW, 32, 6);
  ctx.fillStyle = baroTransitionAlert ? 'rgba(56, 38, 0, 0.92)' : 'rgba(30, 32, 36, 0.85)';
  ctx.fill();
  if (baroTransitionAlert) {
    ctx.strokeStyle = '#ffbe00';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const baroTextColor = baroTransitionAlert ? '#ffbe00' : '#00ffff';
  ctx.fillStyle = baroTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const useHpa = displayPrefs?.baroUnits === 'HPA';
  if (bugs.baroStd) {
    const hasPreset = Math.abs(bugs.baroInHg - 29.92) >= 0.01;
    if (hasPreset) {
      const presetStr = useHpa ? String(Math.round(bugs.baroInHg * 33.8639)) : bugs.baroInHg.toFixed(2);
      ctx.font = `600 16px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = baroTextColor;
      ctx.fillText('STD', altX + 7, baroY + 16);
      ctx.font = `500 13px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#d4dde8';
      ctx.fillText(presetStr, altX + altW - 7, baroY + 16);
      ctx.textAlign = 'center';
    } else {
      ctx.font = `600 20px ${FONT}`;
      ctx.fillText('STD', altX + altW * 0.5, baroY + 16);
    }
  } else if (useHpa) {
    const hpa = Math.round(bugs.baroInHg * 33.8639);
    ctx.font = `500 20px ${FONT}`;
    ctx.fillText(String(hpa), altX + altW * 0.5 - 14, baroY + 16);
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText('HPA', altX + altW * 0.5 + 23, baroY + 17.5);
  } else {
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(bugs.baroInHg.toFixed(2), altX + altW * 0.5 - 9, baroY + 16);
    ctx.font = `500 13.5px ${FONT}`;
    ctx.fillText('IN', altX + altW * 0.5 + 26, baroY + 18);
  }

  // Exact Garmin AXIS DALT + AGL Stacked Dark Box below Baro (Matches 11_map.png: DALT 800 / AGL 360!)
  const showAgl = aglFt <= 2500;
  const daltBoxH = showAgl ? 44 : 23;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fillRect(altX, baroY + 36, altW, daltBoxH);
  ctx.textBaseline = 'middle';

  // Row 1: DALT
  ctx.fillStyle = '#cfd4dc';
  ctx.font = `500 15px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('DALT', altX + 5, baroY + 47);
  ctx.fillStyle = '#ffffff';
  ctx.font = `500 16.5px ${FONT}`;
  ctx.textAlign = 'right';
  const dalt = Math.round(t.pressureAltFt + 120 * (t.oatC - (15 - 2 * (t.pressureAltFt / 1000))));
  ctx.fillText(String(dalt), altX + altW - 5, baroY + 47);

  // Row 2: AGL (shown <= 2500 FT AGL, rounded to nearest 5 FT like real Garmin AXIS radar/terrain AGL)
  if (showAgl) {
    ctx.fillStyle = '#cfd4dc';
    ctx.font = `500 15px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('AGL', altX + 5, baroY + 68);
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 16.5px ${FONT}`;
    ctx.textAlign = 'right';
    const aglDisplay = aglFt < 10 ? 0 : Math.round(aglFt / 5) * 5;
    ctx.fillText(String(aglDisplay), altX + altW - 5, baroY + 68);
  }

  // Baro Minimums Bug & 3-Stage Alerting Pill (Garmin AXIS Pilot's Guide 190-03123):
  // Inhibited on ground AND until climbing >= MIN + 150 ft; resets if climbing back > MIN + 50 ft after trigger.
  let nextAltFooterY = baroY + 36 + daltBoxH + 4;
  if (bugs.minimumsFt !== null) {
    const prevMin = minimumsAlertState.get(displayId);
    const ms =
      prevMin && prevMin.targetFt === bugs.minimumsFt
        ? prevMin
        : { targetFt: bugs.minimumsFt, armed: false, triggered: false };
    if (t.onGround) {
      ms.armed = false;
      ms.triggered = false;
    } else {
      if (!ms.armed && t.indicatedAltFt >= bugs.minimumsFt + 150) {
        ms.armed = true;
      }
      if (ms.armed && t.indicatedAltFt <= bugs.minimumsFt) {
        ms.triggered = true;
      } else if (ms.triggered && t.indicatedAltFt > bugs.minimumsFt + 50) {
        ms.triggered = false;
      }
    }
    minimumsAlertState.set(displayId, ms);

    const belowMin = ms.armed && t.indicatedAltFt <= bugs.minimumsFt;
    const approachingMin = ms.armed && !belowMin && t.indicatedAltFt <= bugs.minimumsFt + 100;
    const minCol = belowMin ? '#ffbe00' : approachingMin ? '#ffffff' : '#00ffff';
    const minY = tapeMidY - (bugs.minimumsFt - t.indicatedAltFt) * pxPerFt;
    if (minY >= altBodyY + 4 && minY <= altBodyY + tapeH - 4) {
      ctx.save();
      ctx.strokeStyle = minCol;
      ctx.lineWidth = belowMin ? 2.6 : 2.2;
      ctx.beginPath();
      ctx.moveTo(altX + 12, minY - 6);
      ctx.lineTo(altX + 3, minY);
      ctx.lineTo(altX + 12, minY + 6);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = belowMin ? 'rgba(60, 42, 0, 0.92)' : 'rgba(0,0,0,0.74)';
    ctx.fillRect(altX, nextAltFooterY, altW, 21);
    if (belowMin || approachingMin) {
      ctx.strokeStyle = minCol;
      ctx.lineWidth = belowMin ? 1.6 : 1.0;
      ctx.strokeRect(altX + 0.5, nextAltFooterY + 0.5, altW - 1, 20);
    }
    ctx.fillStyle = belowMin ? minCol : '#cfd4dc';
    ctx.font = `500 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('MIN', altX + 5, nextAltFooterY + 11);
    ctx.fillStyle = minCol;
    ctx.font = `600 15px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${bugs.minimumsFt}`, altX + altW - 5, nextAltFooterY + 11);
    nextAltFooterY += 25;
  }

  // Amber XPDR STBY CAS pill (exact 11_map.png positioning cleanly below DALT/AGL!)
  if (t.radios.xpdrMode === 'STBY' || t.radios.xpdrMode === 'OFF') {
    drawRoundedRect(ctx, altX, nextAltFooterY, altW + vsiW * 0.5, 22, 5);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.fill();
    ctx.fillStyle = '#ffbe00';
    ctx.font = `700 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`XPDR ${t.radios.xpdrMode}`, altX + (altW + vsiW * 0.5) * 0.5, nextAltFooterY + 11.5);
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

  // Magenta VNAV Required Vertical Speed (VSR) "<" Chevron on VSI Scale (Exact PFW_Navigation_Status!)
  if (fplNav.vsrFpm !== null && Math.abs(fplNav.vsrFpm) >= 100) {
    const clampedVsr = Math.max(-vsMax, Math.min(vsMax, fplNav.vsrFpm));
    const vsrY = tapeMidY - (clampedVsr / vsMax) * vsHalfH;
    ctx.strokeStyle = '#f265ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(vsiX + 10, vsrY - 6);
    ctx.lineTo(vsiX + 2, vsrY);
    ctx.lineTo(vsiX + 10, vsrY + 6);
    ctx.stroke();
  }

  // Exact Garmin AXIS Vertical Speed Chevron (Solid crisp white left-pointing triangle at rest matching 11_map.png / 02_split_pfd.png; pointed black/white readout arrow when climbing/descending!)
  const clampedVs = Math.max(-vsMax, Math.min(vsMax, t.verticalSpeedFpm));
  const vsY = tapeMidY - (clampedVs / vsMax) * vsHalfH;
  if (Math.abs(t.verticalSpeedFpm) < 50) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(vsiX + 6, vsY);
    ctx.lineTo(vsiX + vsiW - 1, vsY - 12);
    ctx.lineTo(vsiX + vsiW - 1, vsY + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    const fpmDisp = Math.round(Math.abs(t.verticalSpeedFpm) / 50) * 50;
    const flagText = String(fpmDisp);
    // Keep VSI numeric readout arrow crisp with clean white border & generous text padding inside the VSI column
    const flagRight = Math.min(width - 1, vsiX + vsiW + 4);
    const tipX = vsiX + 1;
    const flagLeft = vsiX + 7;
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tipX, vsY);
    ctx.lineTo(flagLeft, vsY - 10);
    ctx.lineTo(flagRight, vsY - 10);
    ctx.lineTo(flagRight, vsY + 10);
    ctx.lineTo(flagLeft, vsY + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${flagText.length >= 4 ? 10.5 : 12}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(flagText, (flagLeft + flagRight) * 0.5, vsY + 0.5);
  }
  ctx.restore();
  ctx.restore();

  // =========================================================================
  // 7. FLOATING CIRCULAR RADIAL-DARK HSI (OVER FULL-BLEED GROUND)
  // =========================================================================
  const drawR = disp.hsiMode === 'ARC' ? hsiR * 1.32 : hsiR;
  const cardCy = disp.hsiMode === 'ARC' ? hsiCy - hsiR + drawR + 2 : hsiCy;

  ctx.save(); // outer HSI state

  // Clip ONLY the rotating compass card in ARC mode so HDG/DTK/Lubber/LatDev are NEVER clipped!
  ctx.save();
  if (disp.hsiMode === 'ARC') {
    ctx.beginPath();
    ctx.rect(0, hsiCy - hsiR - 18, width, height - (hsiCy - hsiR - 18));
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

  // Magenta Turn Rate arc (falls back to aerodynamic coordinated turn rate if SimVar is 0 while banking)
  const effectiveTurnRate =
    Math.abs(t.turnRateDegPerSec) >= 0.05
      ? t.turnRateDegPerSec
      : !t.onGround && Math.abs(t.bankDeg) > 1.2 && t.tasKt > 40
        ? (1091 * Math.tan(t.bankDeg * DEG2RAD)) / Math.max(55, t.tasKt)
        : 0;
  const clampedTurn = Math.max(-4.5, Math.min(4.5, effectiveTurnRate));
  if (Math.abs(clampedTurn) > 0.15) {
    const endRad = (-90 + (clampedTurn / 3.0) * 12) * DEG2RAD;
    ctx.strokeStyle = '#f265ff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, drawR + 6, -90 * DEG2RAD, endRad, clampedTurn < 0);
    ctx.stroke();
  }
  ctx.restore();

  // Outer fixed white 45°/90°/135° lubber index ticks outside rotating compass ring (Exact 11_map.png & HSI Guide!)
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.0;
  for (const lubDeg of [-135, -90, -45, 45, 90, 135]) {
    const rad = (-90 + lubDeg) * DEG2RAD;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * (drawR + 4), Math.sin(rad) * (drawR + 4));
    ctx.lineTo(Math.cos(rad) * (drawR + 15), Math.sin(rad) * (drawR + 15));
    ctx.stroke();
  }
  ctx.restore();

  // Inner white range ring + HSI Map Inset (Exact 11_map.png measured innerR = 81px = drawR * 0.53!)
  const innerR = drawR * 0.53;
  if (state.pfwOptions?.hsiMapInset && world) {
    const insetRangeNm = 2.5;
    const insetPxPerNm = innerR / insetRangeNm;
    const projInset = (lat: number, lon: number) =>
      projectHeadingUpNm(lat, lon, t.latDeg, t.lonDeg, t.headingTrueDeg, insetPxPerNm);

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.clip();

    // Subtle dark-green/olive map tint inside HSI ring (matches 01_full_pfd.png!)
    ctx.fillStyle = 'rgba(26, 48, 22, 0.42)';
    ctx.fillRect(-innerR, -innerR, innerR * 2, innerR * 2);

    // Draw Active Flight Plan Route Legs inside HSI 2.5NM Map Inset (magenta active leg, white upcoming!)
    const fplWpts = state.flightPlan?.waypoints ?? [];
    const actIdx = state.flightPlan?.activeLegIndex ?? -1;
    if (fplWpts.length > 0 && actIdx >= 0) {
      if (state.flightPlan.isDirectTo && fplWpts[actIdx]) {
        const dst = projInset(fplWpts[actIdx].lat, fplWpts[actIdx].lon);
        ctx.strokeStyle = '#f265ff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(dst.x, dst.y);
        ctx.stroke();
      } else {
        for (let i = 1; i < fplWpts.length; i++) {
          const p0 = projInset(fplWpts[i - 1].lat, fplWpts[i - 1].lon);
          const p1 = projInset(fplWpts[i].lat, fplWpts[i].lon);
          ctx.strokeStyle = i === actIdx ? '#f265ff' : 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = i === actIdx ? 2.4 : 1.6;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      for (let i = 0; i < fplWpts.length; i++) {
        const wp = fplWpts[i];
        const p = projInset(wp.lat, wp.lon);
        if (Math.hypot(p.x, p.y) > innerR + 8) continue;
        ctx.fillStyle = i === actIdx ? '#f265ff' : '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw nearby airports + scaled runway bars inside HSI inset
    let labeledApt = false;
    for (const apt of world.navdata.airports.slice(0, 12)) {
      if (apt.type === 'heliport') continue;
      const p = projInset(apt.lat, apt.lon);
      if (Math.hypot(p.x, p.y) > innerR + 10) continue;
      ctx.fillStyle = apt.towered ? '#2986ff' : '#d633a8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      if (apt.runways && apt.runways.length > 0) {
        ctx.strokeStyle = '#e5e9f0';
        ctx.lineWidth = 1.6;
        for (const rwy of apt.runways.slice(0, 2)) {
          const relRad = (rwy.leHeadingDeg - t.headingTrueDeg) * DEG2RAD;
          const halfLenPx = Math.max(4, ((rwy.lengthFt / 6076.12) * insetPxPerNm) * 0.5);
          const dx = Math.sin(relRad) * halfLenPx;
          const dy = -Math.cos(relRad) * halfLenPx;
          ctx.beginPath();
          ctx.moveTo(p.x - dx, p.y - dy);
          ctx.lineTo(p.x + dx, p.y + dy);
          ctx.stroke();
        }
      }
      if (!labeledApt && Math.hypot(p.x, p.y) < innerR - 14) {
        labeledApt = true;
        ctx.font = `600 10px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#d8e6f8';
        ctx.fillText(apt.ident, p.x + 6, p.y);
      }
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
      if (isTa) {
        const relHundreds = Math.round(tf.relAltHundreds);
        const relStr = `${relHundreds >= 0 ? '+' : '-'}${String(Math.abs(relHundreds)).padStart(2, '0')}`;
        ctx.font = `700 9.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#ffd000';
        ctx.fillText(relStr, p.x, p.y - 5);
      }
    }

    ctx.restore();

    // Cyan "2.5NM" range label with crisp dark backing pill on upper-left of inner ring (100% legible over rotating CDI!)
    ctx.save();
    ctx.font = `600 14.5px ${FONT}`;
    const bx = -innerR * 0.72;
    const by = -innerR * 0.72;
    drawRoundedRect(ctx, bx - 25, by - 9.5, 50, 19, 4);
    ctx.fillStyle = 'rgba(0, 6, 16, 0.78)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#00ffff';
    ctx.fillText('2.5NM', bx, by + 0.5);
    ctx.restore();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // Rotating compass card (Magnetic default, or True North when hdgRef === 'TRUE' per GUID-1E43D65A!)
  const useTrueHdg = displayPrefs?.hdgRef === 'TRUE';
  const activeHdgDeg = useTrueHdg ? t.headingTrueDeg : t.headingMagDeg;
  ctx.save();
  ctx.rotate(-activeHdgDeg * DEG2RAD);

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
  // Convert true track to magnetic track on the magnetic HSI card, and align to headingMag when GS < 3 KT!
  const magVarDeg = normalizeDeltaDeg(t.headingTrueDeg, t.headingMagDeg);
  const trackMagDeg = t.groundSpeedKt >= 3 ? (t.trackTrueDeg - magVarDeg + 360) % 360 : t.headingMagDeg;
  ctx.save();
  ctx.rotate(trackMagDeg * DEG2RAD);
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

  // Hollow white CDI dots (2 left, 2 right — seated cleanly inside innerR = 81px matching 11_map.png!)
  for (const dotIdx of [-2, -1, 1, 2]) {
    const dx = dotIdx * (innerR * 0.30);
    ctx.beginPath();
    ctx.arc(dx, 0, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Course pointer shaft + bold solid arrowhead (Exact 11_map.png / HSI Guide proportions!)
  ctx.fillStyle = cdiColor;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.3;
  // Upper shaft (from arrowhead down to inner ring edge)
  ctx.fillRect(-3, -(drawR - 22), 6, drawR - 22 - innerR * 0.72);
  ctx.strokeRect(-3, -(drawR - 22), 6, drawR - 22 - innerR * 0.72);
  // Lower tail
  ctx.fillRect(-3, innerR * 0.78, 6, drawR - 14 - innerR * 0.78);
  ctx.strokeRect(-3, innerR * 0.78, 6, drawR - 14 - innerR * 0.78);
  // Wide bold Arrowhead
  ctx.beginPath();
  ctx.moveTo(0, -(drawR - 4));
  ctx.lineTo(-11, -(drawR - 24));
  ctx.lineTo(11, -(drawR - 24));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // TO/FROM triangle (points UP for TO, DOWN for FROM)
  const toFromDir = state.cdiSource === 'GPS' ? (nav.toFrom === 'FROM' ? -1 : 1) : 1;
  if (state.cdiSource !== 'GPS' || nav.toFrom !== 'NONE') {
    ctx.beginPath();
    ctx.moveTo(0, -toFromDir * (innerR * 0.70));
    ctx.lineTo(-7, -toFromDir * (innerR * 0.48));
    ctx.lineTo(7, -toFromDir * (innerR * 0.48));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Lateral Deviation Bar (full-scale = ±2 dots = ±0.60 * innerR, driven by live XTK / RNP!)
  const defl =
    state.cdiSource === 'GPS'
      ? nav.activeIdent
        ? nav.cdiDeflection
        : 0
      : state.cdiSource === 'VOR2'
        ? t.radios.nav2CdiDeflection
        : t.radios.nav1CdiDeflection;
  const barX = Math.max(-1, Math.min(1, defl)) * (innerR * 0.60);
  ctx.fillRect(barX - 2.5, -innerR * 0.74, 5, innerR * 1.48);
  ctx.strokeRect(barX - 2.5, -innerR * 0.74, 5, innerR * 1.48);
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
  ctx.restore(); // end ARC compass clip so HDG/DTK/Lubber/LatDev render unclipped!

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
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (useTrueHdg) {
    // Exact Horizontal_Situation_Indicator__GUID-1E43D65A: "056°T" with compact T suffix!
    ctx.font = `500 25px ${FONT}`;
    ctx.fillText(`${padHeading(activeHdgDeg)}°`, cx - 6, hdgBoxTop + hdgBoxH * 0.5 + 1);
    ctx.font = `600 14px ${FONT}`;
    ctx.fillText('T', cx + 27, hdgBoxTop + hdgBoxH * 0.5 + 4);
  } else {
    ctx.font = `500 28px ${FONT}`;
    ctx.fillText(`${padHeading(activeHdgDeg)}°`, cx, hdgBoxTop + hdgBoxH * 0.5 + 1);
  }

  // Flanking Rounded Semi-Transparent Corner Pills tucked cleanly beside 346° box (Exact 11_map.png!)
  const pillW = isNarrowPfd ? 54 : 68;
  const pillH = 44;
  const pillY = hdgBoxTop + 2;
  const pillGap = isNarrowPfd ? 6 : 12;
  const leftPillX = cx - hdgBoxW * 0.5 - pillW - pillGap;
  const rightPillX = cx + hdgBoxW * 0.5 + pillGap;

  // HDG pill (borderless translucent dark satin)
  drawRoundedRect(ctx, leftPillX, pillY, pillW, pillH, 8);
  ctx.fillStyle = 'rgba(24, 24, 24, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#c8cdd4';
  ctx.font = `500 ${isNarrowPfd ? 12 : 14}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('HDG', leftPillX + pillW * 0.5, pillY + 12);
  ctx.fillStyle = '#00ffff';
  ctx.font = `500 ${isNarrowPfd ? 19 : 22}px ${FONT}`;
  ctx.fillText(`${padHeading(bugs.selectedHeadingDeg)}°`, leftPillX + pillW * 0.5, pillY + 32);

  // DTK / CRS pill
  drawRoundedRect(ctx, rightPillX, pillY, pillW, pillH, 8);
  ctx.fillStyle = 'rgba(24, 24, 24, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#c8cdd4';
  ctx.font = `500 ${isNarrowPfd ? 12 : 14}px ${FONT}`;
  ctx.fillText(state.cdiSource === 'GPS' ? 'DTK' : 'CRS', rightPillX + pillW * 0.5, pillY + 12);
  ctx.fillStyle = cdiColor;
  ctx.font = `500 ${isNarrowPfd ? 19 : 22}px ${FONT}`;
  ctx.fillText(`${padHeading(bugs.selectedCourseDeg)}°`, rightPillX + pillW * 0.5, pillY + 32);

  // Exact Garmin AXIS Bottom HSI Navigation Status Banner (PFW_Navigation_Status__GUID-4D0E818A & Horizontal_Situation_Indicator__GUID-31D83AE9!)
  // Keep active flight-plan leg + DIS/ETE/ETA visible even on LOC1/VOR1 so pilots retain FAF/MAP distance during ILS/VOR!
  const navPillW = Math.min(286, Math.max(228, hsiR * 1.76));
  const navPillX = cx - navPillW * 0.5;
  const hasActiveNav = Boolean(nav.activeIdent);
  const navBarH = hasActiveNav ? 42 : 24;
  const navBarY = height - navBarH;

  // XTK pill tucked cleanly inside lower inner compass ring above FMS source strip (exact Horizontal_Situation_Indicator__GUID-31D83AE9!)
  if (state.cdiSource === 'GPS' && hasActiveNav && Math.abs(nav.xtkNm) >= 0.05) {
    const xtkVal = Math.abs(nav.xtkNm).toFixed(2);
    const xtkPillW = 122;
    const xtkPillH = 18;
    const xtkPillY = navBarY - 40;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.90)';
    ctx.fillRect(cx - xtkPillW * 0.5, xtkPillY, xtkPillW, xtkPillH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - xtkPillW * 0.5 + 0.5, xtkPillY + 0.5, xtkPillW - 1, xtkPillH - 1);
    ctx.fillStyle = '#f265ff';
    ctx.textBaseline = 'middle';
    ctx.font = `700 13px ${FONT}`;
    const lblW = ctx.measureText('XTK  ').width;
    const valW = ctx.measureText(xtkVal).width;
    ctx.font = `700 10px ${FONT}`;
    const unitW = ctx.measureText('NM').width;
    const xStart = cx - (lblW + valW + unitW) * 0.5;
    ctx.textAlign = 'left';
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(`XTK  ${xtkVal}`, xStart, xtkPillY + xtkPillH * 0.5 + 0.5);
    ctx.font = `700 10px ${FONT}`;
    ctx.fillText('NM', xStart + lblW + valW, xtkPillY + xtkPillH * 0.5 + 1.5);
  }

  // Top narrow Navigation Source strip ("FMS   RNP1.00" / "LPV   RNP0.19" / "LOC1  109.30")
  const srcW = Math.min(188, navPillW * 0.70);
  const srcH = 19;
  const srcY = navBarY - srcH - 1;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
  ctx.fillRect(cx - srcW * 0.5, srcY, srcW, srcH);
  ctx.fillStyle = cdiColor;
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rnpTag = state.flightPlan.obsActive
    ? 'FMS   OBS'
    : state.flightPlan.suspended
      ? 'FMS   SUSP'
      : nav.cdiPhase === 'LPV'
        ? `LPV   RNP${nav.rnpNm.toFixed(2)}`
        : nav.cdiPhase === 'LNAV'
          ? `LNAV  RNP${nav.rnpNm.toFixed(2)}`
          : `FMS   RNP${nav.rnpNm.toFixed(2)}`;
  const navSourceTag =
    state.cdiSource === 'GPS'
      ? rnpTag
      : state.cdiSource === 'VOR2'
        ? `VOR2  ${t.radios.nav2Ident || (t.radios.nav2ActiveKhz / 1000).toFixed(2)}`
        : `${state.cdiSource}  ${t.radios.nav1Ident || ''}  ${(t.radios.nav1ActiveKhz / 1000).toFixed(2)}`.trim();
  ctx.fillText(navSourceTag, cx, srcY + srcH * 0.5 + 0.5);

  // Main black bottom Navigation Status Bar with crisp Garmin hairline border (2 balanced rows when active!)
  ctx.fillStyle = '#000000';
  ctx.fillRect(navPillX, navBarY, navPillW, navBarH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.lineWidth = 1;
  ctx.strokeRect(navPillX + 0.5, navBarY + 0.5, navPillW - 1, navBarH - 1);

  if (hasActiveNav) {
    // Line 1: Bold magenta Active Leg / Direct-To / Hold (exact PFW_Navigation_Status__GUID-4D0E818A!)
    const holdCountdown =
      state.flightPlan.hold && nav.eteSec !== null
        ? `${String(Math.floor(nav.eteSec / 60)).padStart(2, '0')}:${String(nav.eteSec % 60).padStart(2, '0')} `
        : '';
    // Resolve generic 'HOLD' fromIdent (from WT HM/HF/HA leg) back to the preceding fix ident (e.g. RARYO -> USDAW)
    let resolvedFromIdent = nav.fromIdent ?? '----';
    if (resolvedFromIdent.toUpperCase() === 'HOLD' && state.flightPlan.activeLegIndex > 1) {
      for (let k = state.flightPlan.activeLegIndex - 2; k >= 0; k--) {
        const cand = state.flightPlan.waypoints[k]?.ident;
        if (cand && cand.toUpperCase() !== 'HOLD') {
          resolvedFromIdent = cand;
          break;
        }
      }
    }
    const legStr = state.flightPlan.hold
      ? `${holdCountdown}↺ ${state.flightPlan.hold.ident}`
      : state.flightPlan.isDirectTo
        ? `D→ ${nav.activeIdent}`
        : `${resolvedFromIdent} → ${nav.activeIdent}`;
    ctx.fillStyle = '#f265ff';
    ctx.font = `600 17px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(legStr, cx, navBarY + 12.5);

    // Line 2: Measured, evenly balanced DIS / ETE / ETA with white labels & smaller magenta units (NM / UTC)!
    const disVal = nav.disNm !== null ? nav.disNm.toFixed(1) : '----';
    const eteVal =
      nav.eteSec !== null
        ? `${String(Math.floor(nav.eteSec / 60)).padStart(2, '0')}:${String(nav.eteSec % 60).padStart(2, '0')}`
        : '--:--';
    const etaVal =
      nav.etaMs !== null
        ? (() => {
            const d = new Date(nav.etaMs);
            return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
          })()
        : '--:--';

    const row2Y = navBarY + 32;
    const drawStat = (label: string, val: string, unit: string, align: 'left' | 'center' | 'right', anchorX: number) => {
      ctx.font = `500 12px ${FONT}`;
      const lw = ctx.measureText(`${label} `).width;
      ctx.font = `600 13.5px ${FONT}`;
      const vw = ctx.measureText(val).width;
      ctx.font = `600 10px ${FONT}`;
      const uw = unit ? ctx.measureText(unit).width : 0;
      const totW = lw + vw + uw;
      const sx = align === 'left' ? anchorX : align === 'right' ? anchorX - totW : anchorX - totW * 0.5;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e0e4ec';
      ctx.font = `500 12px ${FONT}`;
      ctx.fillText(`${label} `, sx, row2Y);
      ctx.fillStyle = '#f265ff';
      ctx.font = `600 13.5px ${FONT}`;
      ctx.fillText(val, sx + lw, row2Y);
      if (unit) {
        ctx.font = `600 10px ${FONT}`;
        ctx.fillText(unit, sx + lw + vw + 0.5, row2Y + 1);
      }
    };

    drawStat('DIS', disVal, 'NM', 'left', navPillX + 8);
    drawStat('ETE', eteVal, '', 'center', cx - 6);
    drawStat('ETA', etaVal, 'UTC', 'right', navPillX + navPillW - 8);
  } else {
    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(`DIS ----NM`, navPillX + 8, navBarY + 12);
    ctx.textAlign = 'center';
    ctx.fillText(`ETE --:--`, cx - 4, navBarY + 12);
    ctx.textAlign = 'right';
    ctx.fillText(`ETA --:--UTC`, navPillX + navPillW - 8, navBarY + 12);
  }

  // Authentic Garmin AXIS Bearing Pointer 1 & 2 Corner Info Boxes (flanking HSI bottom when enabled!)
  const drawBearingBox = (
    src: 'OFF' | 'GPS' | 'NAV1' | 'NAV2' | undefined,
    isDouble: boolean,
    bx: number,
    by: number
  ) => {
    if (!src || src === 'OFF') return;
    const bw = 96;
    const bh = 38;
    ctx.save();
    drawRoundedRect(ctx, bx, by, bw, bh, 5);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.50)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Cyan single or double mini bearing icon
    const ix = isDouble ? bx + bw - 12 : bx + 10;
    const iy = by + bh * 0.5;
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.6;
    if (!isDouble) {
      ctx.beginPath();
      ctx.moveTo(ix, iy - 10);
      ctx.lineTo(ix, iy + 10);
      ctx.moveTo(ix - 4, iy - 5);
      ctx.lineTo(ix, iy - 10);
      ctx.lineTo(ix + 4, iy - 5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(ix - 2.5, iy - 6);
      ctx.lineTo(ix - 2.5, iy + 10);
      ctx.moveTo(ix + 2.5, iy - 6);
      ctx.lineTo(ix + 2.5, iy + 10);
      ctx.moveTo(ix - 5, iy - 4);
      ctx.lineTo(ix, iy - 10);
      ctx.lineTo(ix + 5, iy - 4);
      ctx.stroke();
    }

    const identText =
      src === 'GPS'
        ? nav.activeIdent || 'NO WPT'
        : src === 'NAV1'
          ? t.radios.nav1Ident || (t.radios.nav1ActiveKhz / 1000).toFixed(2)
          : t.radios.nav2Ident || (t.radios.nav2ActiveKhz / 1000).toFixed(2);
    const distText =
      src === 'GPS'
        ? nav.disNm !== null
          ? `${nav.disNm.toFixed(1)}NM`
          : '---NM'
        : `${padHeading(src === 'NAV1' ? t.radios.nav1ObsDeg : t.radios.nav2ObsDeg)}°`;

    const tx = isDouble ? bx + 6 : bx + 20;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#00e5ff';
    ctx.font = `700 10.5px ${FONT}`;
    ctx.fillText(src, tx, by + 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 11.5px ${FONT}`;
    ctx.fillText(identText, tx + 36, by + 10);
    ctx.fillStyle = '#00e5ff';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(distText, tx, by + 27);
    ctx.restore();
  };

  if (!isNarrowPfd) {
    const brgY = height - 42;
    const rightBrgX = Math.min(width - 100, navPillX + navPillW + 14);
    if (width > 720) {
      drawBearingBox(state.pfwOptions?.bearing1Source, false, navPillX - 110, brgY);
      drawBearingBox(state.pfwOptions?.bearing2Source, true, rightBrgX, brgY);
    } else {
      // On 566px Split PFD, keep the left trim box 100% clear by stacking BRG1 cleanly above BRG2 on the open right flank!
      const hasBrg2 = Boolean(state.pfwOptions?.bearing2Source && state.pfwOptions.bearing2Source !== 'OFF');
      drawBearingBox(state.pfwOptions?.bearing1Source, false, rightBrgX, hasBrg2 ? brgY - 44 : brgY);
      drawBearingBox(state.pfwOptions?.bearing2Source, true, rightBrgX, brgY);
    }
  }

  ctx.restore(); // end HSI

  // TAWS-B Terrain Awareness PFD Alert Annunciator (Garmin AXIS Pilot's Guide 190-03123):
  // Red "PULL UP" warning (< 250 ft AGL, descending > 400 fpm away from runway) or Amber "TERRAIN" caution (< 450 ft AGL, descending > 600 fpm)
  const nearAirportRunway =
    world?.navdata?.airports?.some(
      (a) => Math.hypot((a.lat - t.latDeg) * 60, (a.lon - t.lonDeg) * 60) < 1.8
    ) ?? false;
  if (!t.onGround && t.iasKt > 40 && !nearAirportRunway) {
    const isPullUp = aglFt < 250 && t.verticalSpeedFpm < -400;
    const isTerrainWarn = !isPullUp && aglFt < 450 && t.verticalSpeedFpm < -600;
    if (isPullUp || isTerrainWarn) {
      const tw = 96;
      const th = 24;
      const tx = cx - tw * 0.5;
      const ty = Math.max(46, Math.round(height * 0.085));
      ctx.save();
      drawRoundedRect(ctx, tx, ty, tw, th, 4);
      ctx.fillStyle = isPullUp ? '#e50000' : '#ffbe00';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = isPullUp ? '#ffffff' : '#000000';
      ctx.font = `800 13.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isPullUp ? 'PULL UP' : 'TERRAIN', cx, ty + th * 0.5 + 0.5);
      ctx.restore();
    }
  }

  ctx.restore(); // end PFW frame
}
