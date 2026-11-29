import type { AxisState, DisplayId } from '@axis/protocol';

const DEG2RAD = Math.PI / 180;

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
 * Pure HTML5 Canvas 2D Garmin AXIS Primary Flight Window (PFW) renderer.
 * Zero WebGL — 100% compatible with MSFS Coherent GT and iPad Safari.
 */
export function renderPfwCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AxisState,
  displayId: DisplayId
): void {
  const t = state.telemetry;
  const bugs = state.bugs;
  const afcs = state.afcs;
  const airframe = state.airframe;
  const disp = state.displays[displayId];

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const fmaH = 28;
  const tapeW = Math.max(66, Math.min(82, width * 0.14));
  const vsiW = 34;
  const hsiAreaH = Math.max(150, height * 0.36);
  const adiTop = fmaH;
  const adiH = height - fmaH - hsiAreaH;
  const adiCx = width * 0.5;
  const adiCy = adiTop + adiH * 0.52;

  // 1. ADI Sky / Ground + Pitch Ladder (clipped to full PFW upper area)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, adiTop, width, height - adiTop);
  ctx.clip();

  const pxPerDegPitch = Math.max(4.5, adiH / 48);
  const bankRad = -t.bankDeg * DEG2RAD;
  const pitchOffset = t.pitchDeg * pxPerDegPitch;

  ctx.save();
  ctx.translate(adiCx, adiCy);
  ctx.rotate(bankRad);
  ctx.translate(0, pitchOffset);

  const diag = Math.hypot(width, height) * 1.6;
  const skyGrad = ctx.createLinearGradient(0, -diag * 0.45, 0, 0);
  skyGrad.addColorStop(0, '#0c4383');
  skyGrad.addColorStop(1, '#2a84d2');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-diag, -diag, diag * 2, diag);

  const gndGrad = ctx.createLinearGradient(0, 0, 0, diag * 0.45);
  gndGrad.addColorStop(0, '#784c27');
  gndGrad.addColorStop(1, '#412611');
  ctx.fillStyle = gndGrad;
  ctx.fillRect(-diag, 0, diag * 2, diag);

  // Horizon line
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-diag, 0);
  ctx.lineTo(diag, 0);
  ctx.stroke();

  // Pitch ladder ticks (-25 to +25 deg)
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1.6;

  for (let deg = -25; deg <= 25; deg += 2.5) {
    if (deg === 0) continue;
    const y = -deg * pxPerDegPitch;
    const isMajor = deg % 10 === 0;
    const isMid = deg % 5 === 0 && !isMajor;
    const halfLen = isMajor ? 46 : isMid ? 24 : 12;

    ctx.beginPath();
    ctx.moveTo(-halfLen, y);
    ctx.lineTo(halfLen, y);
    ctx.stroke();

    if (isMajor) {
      const label = String(Math.abs(deg));
      ctx.textAlign = 'right';
      ctx.fillText(label, -halfLen - 5, y);
      ctx.textAlign = 'left';
      ctx.fillText(label, halfLen + 5, y);
    }
  }
  ctx.restore();

  // Roll scale arc
  const rollRadius = Math.min(width * 0.3, adiH * 0.44);
  ctx.save();
  ctx.translate(adiCx, adiCy);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, rollRadius, -150 * DEG2RAD, -30 * DEG2RAD);
  ctx.stroke();

  const rollTicks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
  for (const rDeg of rollTicks) {
    const rad = (-90 + rDeg) * DEG2RAD;
    const outer = rollRadius + (rDeg % 30 === 0 ? 10 : 6);
    if (rDeg === 0) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -rollRadius);
      ctx.lineTo(-6, -rollRadius - 10);
      ctx.lineTo(6, -rollRadius - 10);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(Math.cos(rad) * rollRadius, Math.sin(rad) * rollRadius);
      ctx.lineTo(Math.cos(rad) * outer, Math.sin(rad) * outer);
      ctx.stroke();
    }
  }

  // Bank pointer triangle + slip/skid bar
  ctx.save();
  ctx.rotate(bankRad);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -rollRadius + 1);
  ctx.lineTo(-6, -rollRadius + 11);
  ctx.lineTo(6, -rollRadius + 11);
  ctx.closePath();
  ctx.fill();

  const slipPx = Math.max(-18, Math.min(18, t.slipSkidBall * 18));
  ctx.fillRect(-7 + slipPx, -rollRadius + 13, 14, 4);
  ctx.restore();
  ctx.restore();

  // Flight Director command bars (when active)
  if (afcs.fdActive) {
    ctx.save();
    ctx.translate(adiCx, adiCy);
    const fdY = -(afcs.fdPitchDeg - t.pitchDeg) * pxPerDegPitch;
    ctx.rotate((afcs.fdBankDeg - t.bankDeg) * DEG2RAD);
    ctx.translate(0, Math.max(-50, Math.min(50, fdY)));
    ctx.fillStyle = '#ff38f5';
    ctx.strokeStyle = '#05080d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-42, 12);
    ctx.lineTo(-42, 7);
    ctx.lineTo(0, -5);
    ctx.lineTo(42, 7);
    ctx.lineTo(42, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Aircraft fixed yellow chevron symbol
  ctx.save();
  ctx.translate(adiCx, adiCy);
  ctx.fillStyle = '#ffd500';
  ctx.strokeStyle = '#05080d';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-46, 15);
  ctx.lineTo(-32, 15);
  ctx.lineTo(0, 5);
  ctx.lineTo(32, 15);
  ctx.lineTo(46, 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(-78, -2, 24, 5);
  ctx.strokeRect(-78, -2, 24, 5);
  ctx.fillRect(54, -2, 24, 5);
  ctx.strokeRect(54, -2, 24, 5);
  ctx.restore();

  ctx.restore(); // end ADI clip

  // 2. Top Flight Mode Annunciator (FMA) Bar
  ctx.fillStyle = '#070b11';
  ctx.fillRect(0, 0, width, fmaH);
  ctx.strokeStyle = '#243347';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, fmaH);
  ctx.lineTo(width, fmaH);
  ctx.stroke();

  ctx.font = 'bold 13px Consolas, monospace';
  ctx.textBaseline = 'middle';
  const fmaY = fmaH * 0.5;
  ctx.textAlign = 'left';
  ctx.fillStyle = afcs.apEngaged ? '#00e676' : '#8fa3bc';
  ctx.fillText(afcs.apEngaged ? 'AP' : 'FD', 10, fmaY);
  if (afcs.ydEngaged) {
    ctx.fillStyle = '#00e676';
    ctx.fillText('YD', 34, fmaY);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#00e676';
  ctx.fillText(afcs.lateralActive, width * 0.34, fmaY);
  ctx.fillText(afcs.verticalActive, width * 0.66, fmaY);
  if (afcs.verticalArmed) {
    ctx.fillStyle = '#f1f6fc';
    ctx.font = '11px Consolas, monospace';
    ctx.fillText(afcs.verticalArmed, width * 0.82, fmaY);
  }

  // 3. Airspeed Tape (Left)
  const tapeTop = fmaH + 22;
  const tapeH = Math.max(150, adiH - 22);
  const tapeMidY = tapeTop + tapeH * 0.5;
  const pxPerKt = 4.2;

  ctx.save();
  ctx.fillStyle = 'rgba(7, 11, 17, 0.72)';
  ctx.fillRect(0, tapeTop, tapeW, tapeH);
  ctx.strokeStyle = '#2b3d54';
  ctx.strokeRect(0, tapeTop, tapeW, tapeH);

  ctx.beginPath();
  ctx.rect(0, tapeTop, tapeW, tapeH);
  ctx.clip();

  // V-speed color band on right edge of airspeed tape
  const bandX = tapeW - 6;
  const drawSpeedArc = (lowKt: number, highKt: number, color: string, xOff = 0, w = 5) => {
    const yTop = tapeMidY - (highKt - t.iasKt) * pxPerKt;
    const yBot = tapeMidY - (lowKt - t.iasKt) * pxPerKt;
    ctx.fillStyle = color;
    ctx.fillRect(bandX + xOff, yTop, w, Math.max(0, yBot - yTop));
  };
  drawSpeedArc(airframe.vSpeeds.vs1, airframe.vSpeeds.vno, '#00e676');
  drawSpeedArc(airframe.vSpeeds.vno, airframe.vSpeeds.vne, '#ffb300');
  drawSpeedArc(airframe.vSpeeds.vne, airframe.vSpeeds.vne + 60, '#ff3b30');
  drawSpeedArc(airframe.vSpeeds.vs0, airframe.vSpeeds.vfe, '#ffffff', -3, 3);

  const minKt = Math.max(20, Math.floor((t.iasKt - 45) / 5) * 5);
  const maxKt = Math.ceil((t.iasKt + 45) / 5) * 5;
  ctx.strokeStyle = '#e5eef8';
  ctx.fillStyle = '#e5eef8';
  ctx.font = 'bold 12px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let kt = minKt; kt <= maxKt; kt += 5) {
    const y = tapeMidY - (kt - t.iasKt) * pxPerKt;
    const isMajor = kt % 10 === 0;
    ctx.beginPath();
    ctx.moveTo(tapeW - 8, y);
    ctx.lineTo(tapeW - (isMajor ? 18 : 13), y);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(kt), tapeW - 22, y);
    }
  }

  // V-speed bug tags (Vx, Vy, Vg)
  const vBugs: Array<[string, number]> = [
    ['G', airframe.vSpeeds.vg],
    ['Y', airframe.vSpeeds.vy],
    ['X', airframe.vSpeeds.vx],
  ];
  ctx.font = 'bold 10px Consolas, monospace';
  ctx.textAlign = 'left';
  for (const [tag, spd] of vBugs) {
    const y = tapeMidY - (spd - t.iasKt) * pxPerKt;
    if (y >= tapeTop && y <= tapeTop + tapeH) {
      ctx.fillStyle = '#00d4ff';
      ctx.fillRect(tapeW - 6, y - 1, 6, 2);
      ctx.fillText(tag, 3, y);
    }
  }
  ctx.restore();

  // Airspeed digital box
  ctx.fillStyle = '#05080d';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.fillRect(2, tapeMidY - 15, tapeW - 10, 30);
  ctx.strokeRect(2, tapeMidY - 15, tapeW - 10, 30);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.max(0, Math.round(t.iasKt))), tapeW - 14, tapeMidY + 1);

  // Selected IAS / TAS footer under airspeed tape
  ctx.fillStyle = '#070b11';
  ctx.fillRect(0, tapeTop + tapeH, tapeW, 20);
  ctx.strokeStyle = '#2b3d54';
  ctx.strokeRect(0, tapeTop + tapeH, tapeW, 20);
  ctx.fillStyle = '#8fa3bc';
  ctx.font = 'bold 10px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('TAS', 4, tapeTop + tapeH + 10);
  ctx.fillStyle = '#f1f6fc';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(t.tasKt)}KT`, tapeW - 4, tapeTop + tapeH + 10);

  // 4. Altimeter Tape (Right)
  const altX = width - tapeW - vsiW;
  const pxPerFt = 0.24;

  // Selected altitude bug box on top of altimeter tape
  ctx.fillStyle = '#070b11';
  ctx.fillRect(altX, fmaH, tapeW, 22);
  ctx.strokeStyle = '#2b3d54';
  ctx.strokeRect(altX, fmaH, tapeW, 22);
  ctx.fillStyle = '#00d4ff';
  ctx.font = 'bold 13px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.round(bugs.selectedAltitudeFt)), altX + tapeW - 5, fmaH + 11);

  ctx.save();
  ctx.fillStyle = 'rgba(7, 11, 17, 0.72)';
  ctx.fillRect(altX, tapeTop, tapeW, tapeH);
  ctx.strokeStyle = '#2b3d54';
  ctx.strokeRect(altX, tapeTop, tapeW, tapeH);
  ctx.beginPath();
  ctx.rect(altX, tapeTop, tapeW, tapeH);
  ctx.clip();

  const minAlt = Math.floor((t.indicatedAltFt - 450) / 20) * 20;
  const maxAlt = Math.ceil((t.indicatedAltFt + 450) / 20) * 20;
  ctx.strokeStyle = '#e5eef8';
  ctx.fillStyle = '#e5eef8';
  ctx.font = 'bold 11px Consolas, monospace';
  ctx.textAlign = 'left';

  for (let alt = minAlt; alt <= maxAlt; alt += 20) {
    const y = tapeMidY - (alt - t.indicatedAltFt) * pxPerFt;
    const isMajor = alt % 100 === 0;
    ctx.beginPath();
    ctx.moveTo(altX, y);
    ctx.lineTo(altX + (isMajor ? 12 : 6), y);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(alt), altX + 15, y);
    }
  }

  // Selected altitude cyan bug on tape
  const bugY = Math.max(
    tapeTop + 6,
    Math.min(tapeTop + tapeH - 6, tapeMidY - (bugs.selectedAltitudeFt - t.indicatedAltFt) * pxPerFt)
  );
  ctx.fillStyle = '#00d4ff';
  ctx.beginPath();
  ctx.moveTo(altX, bugY);
  ctx.lineTo(altX + 10, bugY - 7);
  ctx.lineTo(altX + 10, bugY + 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Altitude digital readout box
  ctx.fillStyle = '#05080d';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.fillRect(altX + 8, tapeMidY - 15, tapeW - 10, 30);
  ctx.strokeRect(altX + 8, tapeMidY - 15, tapeW - 10, 30);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.round(t.indicatedAltFt)), altX + tapeW - 6, tapeMidY + 1);

  // Baro footer under altimeter tape
  ctx.fillStyle = '#070b11';
  ctx.fillRect(altX, tapeTop + tapeH, tapeW, 20);
  ctx.strokeStyle = '#2b3d54';
  ctx.strokeRect(altX, tapeTop + tapeH, tapeW, 20);
  ctx.fillStyle = '#00d4ff';
  ctx.font = 'bold 11px Consolas, monospace';
  ctx.textAlign = 'center';
  const baroText = bugs.baroStd ? 'STD BARO' : `${bugs.baroInHg.toFixed(2)} IN`;
  ctx.fillText(baroText, altX + tapeW * 0.5, tapeTop + tapeH + 10);

  // 5. VSI Tape (Far Right)
  const vsiX = width - vsiW;
  ctx.fillStyle = 'rgba(7, 11, 17, 0.85)';
  ctx.fillRect(vsiX, tapeTop, vsiW, tapeH);
  ctx.strokeStyle = '#2b3d54';
  ctx.strokeRect(vsiX, tapeTop, vsiW, tapeH);

  const vsMax = 2000;
  const vsHalfH = tapeH * 0.44;
  ctx.strokeStyle = '#8fa3bc';
  ctx.fillStyle = '#8fa3bc';
  ctx.font = '10px Consolas, monospace';
  ctx.textAlign = 'right';
  for (const fpm of [-2000, -1000, -500, 0, 500, 1000, 2000]) {
    const y = tapeMidY - (fpm / vsMax) * vsHalfH;
    ctx.beginPath();
    ctx.moveTo(vsiX, y);
    ctx.lineTo(vsiX + (fpm % 1000 === 0 ? 9 : 5), y);
    ctx.stroke();
    if (fpm !== 0 && fpm % 1000 === 0) {
      ctx.fillText(String(Math.abs(fpm / 1000)), vsiX + vsiW - 4, y);
    }
  }

  const clampedVs = Math.max(-vsMax, Math.min(vsMax, t.verticalSpeedFpm));
  const vsPtrY = tapeMidY - (clampedVs / vsMax) * vsHalfH;
  ctx.fillStyle = '#00d4ff';
  ctx.beginPath();
  ctx.moveTo(vsiX, vsPtrY);
  ctx.lineTo(vsiX + 10, vsPtrY - 5);
  ctx.lineTo(vsiX + vsiW - 2, vsPtrY - 5);
  ctx.lineTo(vsiX + vsiW - 2, vsPtrY + 5);
  ctx.lineTo(vsiX + 10, vsPtrY + 5);
  ctx.closePath();
  ctx.fill();

  if (Math.abs(t.verticalSpeedFpm) >= 50) {
    ctx.fillStyle = '#05080d';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(t.verticalSpeedFpm / 50) * 50), vsiX + vsiW - 3, vsPtrY);
  }

  // 6. Bottom HSI Area
  const hsiTop = height - hsiAreaH;
  ctx.fillStyle = 'rgba(5, 8, 13, 0.92)';
  ctx.fillRect(0, hsiTop, width, hsiAreaH);
  ctx.strokeStyle = '#243347';
  ctx.beginPath();
  ctx.moveTo(0, hsiTop);
  ctx.lineTo(width, hsiTop);
  ctx.stroke();

  const hsiR = Math.min(width * 0.28, hsiAreaH * 0.42);
  const hsiCx = width * 0.5;
  const hsiCy = disp.hsiMode === 'ARC' ? height - 18 : hsiTop + hsiAreaH * 0.55;
  const drawR = disp.hsiMode === 'ARC' ? hsiR * 1.45 : hsiR;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, hsiTop, width, hsiAreaH);
  ctx.clip();

  ctx.save();
  ctx.translate(hsiCx, hsiCy);

  // Outer compass circle
  ctx.strokeStyle = '#31455e';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.stroke();

  // Rotating compass card
  ctx.save();
  ctx.rotate(-t.headingMagDeg * DEG2RAD);
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg - 90) * DEG2RAD;
    const isMajor = deg % 30 === 0;
    const isMid = deg % 10 === 0;
    const inner = drawR - (isMajor ? 10 : isMid ? 7 : 4);
    ctx.strokeStyle = isMajor ? '#ffffff' : '#9fb3c9';
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * inner, Math.sin(rad) * inner);
    ctx.lineTo(Math.cos(rad) * drawR, Math.sin(rad) * drawR);
    ctx.stroke();

    if (isMajor) {
      const labels: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      const txt = labels[deg] ?? String(deg / 10);
      ctx.save();
      ctx.rotate(deg * DEG2RAD);
      ctx.fillStyle = '#f1f6fc';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 0, -(drawR - 20));
      ctx.restore();
    }
  }

  // Cyan Heading Bug on compass ring
  const hdgRad = (bugs.selectedHeadingDeg - 90) * DEG2RAD;
  ctx.save();
  ctx.rotate(bugs.selectedHeadingDeg * DEG2RAD);
  ctx.fillStyle = '#00d4ff';
  ctx.beginPath();
  ctx.moveTo(-7, -drawR - 2);
  ctx.lineTo(7, -drawR - 2);
  ctx.lineTo(7, -drawR + 6);
  ctx.lineTo(3, -drawR + 6);
  ctx.lineTo(0, -drawR + 2);
  ctx.lineTo(-3, -drawR + 6);
  ctx.lineTo(-7, -drawR + 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  void hdgRad;

  // CDI Needle (Magenta for GPS, Green for VOR/LOC)
  const cdiColor = state.cdiSource === 'GPS' ? '#ff38f5' : '#00e676';
  ctx.save();
  ctx.rotate(bugs.selectedCourseDeg * DEG2RAD);
  ctx.strokeStyle = cdiColor;
  ctx.fillStyle = cdiColor;
  ctx.lineWidth = 2.2;
  // Arrowhead + tail
  ctx.beginPath();
  ctx.moveTo(0, -(drawR - 12));
  ctx.lineTo(0, -(drawR * 0.42));
  ctx.moveTo(0, drawR * 0.42);
  ctx.lineTo(0, drawR - 14);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -(drawR - 8));
  ctx.lineTo(-5, -(drawR - 18));
  ctx.lineTo(5, -(drawR - 18));
  ctx.closePath();
  ctx.fill();
  // Lateral deviation bar
  const cdiDefl = state.cdiSource === 'GPS' ? 0 : t.radios.nav1CdiDeflection;
  const barX = Math.max(-1, Math.min(1, cdiDefl)) * (drawR * 0.35);
  ctx.beginPath();
  ctx.moveTo(barX, -(drawR * 0.38));
  ctx.lineTo(barX, drawR * 0.38);
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // end compass rotation

  // Lubber line + aircraft icon at HSI center
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -drawR - 4);
  ctx.lineTo(0, -drawR + 6);
  ctx.stroke();

  // Miniature aircraft silhouette
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(0, 9);
  ctx.moveTo(-9, -1);
  ctx.lineTo(9, -1);
  ctx.moveTo(-4, 7);
  ctx.lineTo(4, 7);
  ctx.stroke();

  ctx.restore(); // end hsiCx, hsiCy

  // Digital heading box at top of HSI
  ctx.fillStyle = '#05080d';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.fillRect(hsiCx - 24, hsiTop + 3, 48, 20);
  ctx.strokeRect(hsiCx - 24, hsiTop + 3, 48, 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${padHeading(t.headingMagDeg)}°`, hsiCx, hsiTop + 13);

  // Left HSI Info Box: HDG / CRS / CDI Source
  ctx.font = 'bold 11px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#00d4ff';
  ctx.fillText(`HDG ${padHeading(bugs.selectedHeadingDeg)}°`, 10, hsiTop + 18);
  ctx.fillStyle = cdiColor;
  ctx.fillText(`${state.cdiSource} ${padHeading(bugs.selectedCourseDeg)}°`, 10, hsiTop + 34);

  // Wind readout
  const relWindDeg = normalizeDeltaDeg(t.windDirTrueDeg + 180, t.headingTrueDeg);
  ctx.fillStyle = '#f1f6fc';
  ctx.fillText(`WND ${Math.round(t.windSpeedKt)}KT`, 10, height - 14);
  ctx.save();
  ctx.translate(86, height - 14);
  ctx.rotate(relWindDeg * DEG2RAD);
  ctx.strokeStyle = '#00d4ff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, 7);
  ctx.lineTo(0, -7);
  ctx.lineTo(-4, -2);
  ctx.moveTo(0, -7);
  ctx.lineTo(4, -2);
  ctx.stroke();
  ctx.restore();

  // Right HSI Info Box: OAT / GS / TRK
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f1f6fc';
  ctx.fillText(`OAT ${Math.round(t.oatC)}°C`, width - 10, hsiTop + 18);
  ctx.fillStyle = '#ff38f5';
  ctx.fillText(`GS ${Math.round(t.groundSpeedKt)}KT`, width - 10, hsiTop + 34);
  ctx.fillStyle = '#8fa3bc';
  ctx.fillText(`TRK ${padHeading(t.trackTrueDeg)}°`, width - 10, height - 14);

  ctx.restore(); // end HSI clip
  ctx.restore(); // end canvas frame
}
