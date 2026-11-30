import type { SimTelemetry, WorldAirport } from '@axis/protocol';
import { sampleTerrainElevFt, type WorldSnapshot } from '../world/worldDataStore.js';

const DEG2RAD = Math.PI / 180;
const NM_TO_FT = 6076.115;
const FONT = 'Roboto, "Segoe UI", Arial, sans-serif';

interface ScreenPt {
  x: number;
  y: number;
  z: number; // forward distance in ft
}

interface CamPt {
  x: number;
  y: number;
  z: number;
}

function toCameraSpace(
  eastFt: number,
  upFt: number,
  northFt: number,
  cosH: number,
  sinH: number,
  cosP: number,
  sinP: number,
  cosB: number,
  sinB: number
): CamPt {
  const rx = eastFt * cosH - northFt * sinH;
  const rz = eastFt * sinH + northFt * cosH;
  const ry = upFt;

  const py = ry * cosP - rz * sinP;
  const pz = ry * sinP + rz * cosP;

  const bx = rx * cosB - py * sinB;
  const by = rx * sinB + py * cosB;
  return { x: bx, y: by, z: pz };
}

function clipPolyNearPlane(pts: CamPt[], nearZ = 25): CamPt[] {
  const out: CamPt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const nxt = pts[(i + 1) % pts.length];
    const curIn = cur.z >= nearZ;
    const nxtIn = nxt.z >= nearZ;
    if (curIn && nxtIn) {
      out.push(nxt);
    } else if (curIn && !nxtIn) {
      const t = (nearZ - cur.z) / (nxt.z - cur.z);
      out.push({ x: cur.x + (nxt.x - cur.x) * t, y: cur.y + (nxt.y - cur.y) * t, z: nearZ });
    } else if (!curIn && nxtIn) {
      const t = (nearZ - cur.z) / (nxt.z - cur.z);
      out.push({ x: cur.x + (nxt.x - cur.x) * t, y: cur.y + (nxt.y - cur.y) * t, z: nearZ });
      out.push(nxt);
    }
  }
  return out;
}

/**
 * Projects a world point (eastFt, upFt, northFt relative to camera) through aircraft yaw/pitch/bank
 * into 2D canvas coordinates aligned with the ADI center (cx, adiCy) and pitch scale (pxPerDegPitch).
 */
function projectPoint(
  eastFt: number,
  upFt: number,
  northFt: number,
  cosH: number,
  sinH: number,
  cosP: number,
  sinP: number,
  cosB: number,
  sinB: number,
  focalPx: number,
  cx: number,
  adiCy: number
): ScreenPt | null {
  const c = toCameraSpace(eastFt, upFt, northFt, cosH, sinH, cosP, sinP, cosB, sinB);
  if (c.z < 20) return null;
  const invZ = focalPx / c.z;
  return {
    x: cx + c.x * invZ,
    y: adiCy - c.y * invZ,
    z: c.z,
  };
}

function svtTerrainColor(
  elevFt: number,
  slopeShade: number,
  distRatio: number,
  acAltFt: number,
  onGround: boolean
): string {
  // Water bodies (Puget Sound, oceans, sea-level lakes) -> Garmin SVT azure/cobalt blue
  if (elevFt <= 2) {
    const r = Math.round(18 + distRatio * 24);
    const g = Math.round(62 + distRatio * 36);
    const b = Math.round(132 + distRatio * 48);
    return `rgb(${r},${g},${b})`;
  }

  // Hypsometric base palette matching Garmin AXIS SVT (`01_full_pfd.png` olive green -> khaki -> mountain brown)
  let r: number;
  let g: number;
  let b: number;
  if (elevFt < 900) {
    const t = elevFt / 900;
    r = 68 + t * 24;
    g = 94 + t * 14;
    b = 38 + t * 10;
  } else if (elevFt < 3200) {
    const t = (elevFt - 900) / 2300;
    r = 92 + t * 40;
    g = 108 + t * 4;
    b = 48 + t * 12;
  } else if (elevFt < 6500) {
    const t = (elevFt - 3200) / 3300;
    r = 132 + t * 26;
    g = 112 - t * 6;
    b = 60 + t * 18;
  } else {
    const t = Math.min(1, (elevFt - 6500) / 5500);
    r = 158 + t * 38;
    g = 106 + t * 68;
    b = 78 + t * 88;
  }

  // Subtle TAWS relative proximity tint when airborne
  if (!onGround) {
    const clearance = acAltFt - elevFt;
    if (clearance < 100) {
      r = r * 0.45 + 210 * 0.55;
      g = g * 0.45 + 35 * 0.55;
      b = b * 0.45 + 30 * 0.55;
    } else if (clearance < 800) {
      r = r * 0.65 + 215 * 0.35;
      g = g * 0.65 + 175 * 0.35;
      b = b * 0.65 + 25 * 0.35;
    }
  }

  // Directional hillshade lighting
  const lit = Math.max(0.55, Math.min(1.38, 1.0 + slopeShade * 0.42));
  r *= lit;
  g *= lit;
  b *= lit;

  // Atmospheric horizon haze blend for realistic depth perception
  const haze = distRatio * distRatio * 0.42;
  r = r * (1 - haze) + 122 * haze;
  g = g * (1 - haze) + 148 * haze;
  b = b * (1 - haze) + 168 * haze;

  return `rgb(${Math.round(Math.max(0, Math.min(255, r)))},${Math.round(Math.max(0, Math.min(255, g)))},${Math.round(Math.max(0, Math.min(255, b)))})`;
}

/**
 * Pure HTML5 Canvas 2D 2.5D Synthetic Vision (SVT) renderer (zero WebGL!).
 * Projects real SRTM/Terrarium DEM terrain mesh, 3D runway polygons, Garmin Airport Flag Signs,
 * horizon heading ticks, and Flight Path Marker (FPM) directly onto the PFW ADI.
 */
export function renderSvtLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  adiCy: number,
  pxPerDegPitch: number,
  telemetry: SimTelemetry,
  world: WorldSnapshot
): void {
  const grid = world.terrain;
  const hdgRad = telemetry.headingTrueDeg * DEG2RAD;
  const pitchRad = telemetry.pitchDeg * DEG2RAD;
  const bankRad = telemetry.bankDeg * DEG2RAD;

  const cosH = Math.cos(hdgRad);
  const sinH = Math.sin(hdgRad);
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const cosB = Math.cos(bankRad);
  const sinB = Math.sin(bankRad);

  // Match focal length exactly to the ADI pitch ladder scale so 3D terrain & horizon align 1:1!
  const focalPx = pxPerDegPitch / DEG2RAD;

  const acLat = telemetry.latDeg;
  const acLon = telemetry.lonDeg;
  const cosLat = Math.max(0.2, Math.cos(acLat * DEG2RAD));
  const groundUnderAc = sampleTerrainElevFt(grid, acLat, acLon);
  const eyeAltFt = Math.max(telemetry.indicatedAltFt, groundUnderAc + 12);

  // =========================================================================
  // 1. 2.5D PAINTER'S ALGORITHM TERRAIN MESH (Back-to-front depth rings)
  // =========================================================================
  if (grid && grid.source === 'terrarium') {
    // Non-linear depth rings (expansive out to 20 NM and dense right down to 20 ft ahead on runway!)
    const ringsNm = [
      20.0, 16.5, 13.5, 11.0, 8.8, 7.0, 5.4, 4.1, 3.0, 2.1, 1.45, 0.95, 0.58, 0.34, 0.19, 0.1, 0.05, 0.022, 0.009, 0.0035,
    ];
    const azCols = 32;
    const halfFovDeg = 46; // wide enough to cover full screen even during 30 deg bank!

    const ringPts: Array<Array<{ pt: ScreenPt | null; elev: number }>> = [];

    for (let ri = 0; ri < ringsNm.length; ri++) {
      const distNm = ringsNm[ri];
      const distFt = distNm * NM_TO_FT;
      const row: Array<{ pt: ScreenPt | null; elev: number }> = [];

      for (let ci = 0; ci <= azCols; ci++) {
        const azOffDeg = -halfFovDeg + (ci / azCols) * (halfFovDeg * 2);
        const worldBrg = (telemetry.headingTrueDeg + azOffDeg) * DEG2RAD;
        const northNm = distNm * Math.cos(worldBrg);
        const eastNm = distNm * Math.sin(worldBrg);

        const sampleLat = acLat + northNm / 60;
        const sampleLon = acLon + eastNm / (60 * cosLat);
        const elev = sampleTerrainElevFt(grid, sampleLat, sampleLon);

        const pt = projectPoint(
          eastNm * NM_TO_FT,
          elev - eyeAltFt,
          northNm * NM_TO_FT,
          cosH,
          sinH,
          cosP,
          sinP,
          cosB,
          sinB,
          focalPx,
          cx,
          adiCy
        );
        row.push({ pt, elev });
      }
      ringPts.push(row);
    }

    // Draw terrain quads back-to-front (far ring -> near ring)
    for (let ri = 0; ri < ringsNm.length - 1; ri++) {
      const farRow = ringPts[ri];
      const nearRow = ringPts[ri + 1];
      const distRatio = 1 - ri / (ringsNm.length - 1);
      const stepDistFt = Math.max(200, (ringsNm[ri] - ringsNm[ri + 1]) * NM_TO_FT);

      for (let ci = 0; ci < azCols; ci++) {
        const p00 = farRow[ci];
        const p10 = farRow[ci + 1];
        const p11 = nearRow[ci + 1];
        const p01 = nearRow[ci];
        if (!p00.pt || !p10.pt || !p11.pt || !p01.pt) continue;

        // Quick offscreen cull
        const minX = Math.min(p00.pt.x, p10.pt.x, p11.pt.x, p01.pt.x);
        const maxX = Math.max(p00.pt.x, p10.pt.x, p11.pt.x, p01.pt.x);
        const minY = Math.min(p00.pt.y, p10.pt.y, p11.pt.y, p01.pt.y);
        const maxY = Math.max(p00.pt.y, p10.pt.y, p11.pt.y, p01.pt.y);
        if (maxX < -40 || minX > width + 40 || maxY < -40 || minY > height + 40) continue;

        const avgElev = (p00.elev + p10.elev + p11.elev + p01.elev) * 0.25;
        // Compute NW directional hillshade slope approximation
        const dElevFwd = (p00.elev - p01.elev) / stepDistFt;
        const dElevSide = (p10.elev - p00.elev) / (stepDistFt * 0.7);
        const slopeShade = (dElevFwd * 0.7 + dElevSide * 0.5) * 3.8;

        const fill = svtTerrainColor(avgElev, slopeShade, distRatio, eyeAltFt, telemetry.onGround);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(p00.pt.x, p00.pt.y);
        ctx.lineTo(p10.pt.x, p10.pt.y);
        ctx.lineTo(p11.pt.x, p11.pt.y);
        ctx.lineTo(p01.pt.x, p01.pt.y);
        ctx.closePath();
        ctx.fill();

        // Subtle Garmin SVT grid sheen on near/mid terrain (gives crisp speed/perspective cues)
        if (ri >= 6 && ri <= 16 && avgElev > 2) {
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      }
    }
  }

  // =========================================================================
  // 2. 3D PROJECTED RUNWAYS (Real runway geometry within 10 NM!)
  // =========================================================================
  const airports = world.navdata.airports;
  const toRelEnu = (lat: number, lon: number, elevFt: number) => {
    const northFt = (lat - acLat) * 60 * NM_TO_FT;
    const eastFt = (lon - acLon) * 60 * cosLat * NM_TO_FT;
    return { eastFt, upFt: elevFt - eyeAltFt, northFt };
  };

  for (const apt of airports) {
    if ((apt.distanceNm ?? 99) > 10 || apt.runways.length === 0) continue;
    const rawRwyElev = apt.elevFt || sampleTerrainElevFt(grid, apt.lat, apt.lon);
    // Guard against baro-vs-MSL offset placing a nearby runway above the camera eye into the sky
    const rwyElev =
      telemetry.onGround || (apt.distanceNm ?? 99) < 1.5
        ? Math.min(rawRwyElev, eyeAltFt - 10)
        : rawRwyElev;

    for (const rwy of apt.runways) {
      const pLe = toRelEnu(rwy.leLat, rwy.leLon, rwyElev);
      const pHe = toRelEnu(rwy.heLat, rwy.heLon, rwyElev);

      // Compute perpendicular runway half-width vector in ENU
      const dx = pHe.eastFt - pLe.eastFt;
      const dz = pHe.northFt - pLe.northFt;
      const len = Math.hypot(dx, dz);
      if (len < 300) continue;
      const halfW = Math.max(35, rwy.widthFt * 0.55);
      const perpE = (-dz / len) * halfW;
      const perpN = (dx / len) * halfW;

      const camCorners = [
        toCameraSpace(pLe.eastFt + perpE, pLe.upFt, pLe.northFt + perpN, cosH, sinH, cosP, sinP, cosB, sinB),
        toCameraSpace(pLe.eastFt - perpE, pLe.upFt, pLe.northFt - perpN, cosH, sinH, cosP, sinP, cosB, sinB),
        toCameraSpace(pHe.eastFt - perpE, pHe.upFt, pHe.northFt - perpN, cosH, sinH, cosP, sinP, cosB, sinB),
        toCameraSpace(pHe.eastFt + perpE, pHe.upFt, pHe.northFt + perpN, cosH, sinH, cosP, sinP, cosB, sinB),
      ];
      const clipped = clipPolyNearPlane(camCorners, 22);
      if (clipped.length < 3) continue;

      ctx.save();
      ctx.fillStyle = '#242930';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < clipped.length; i++) {
        const pt = clipped[i];
        const sx = cx + (pt.x * focalPx) / pt.z;
        const sy = adiCy - (pt.y * focalPx) / pt.z;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Dashed white runway centerline (also near-plane clipped!)
      const cLine = clipPolyNearPlane(
        [
          toCameraSpace(pLe.eastFt, pLe.upFt, pLe.northFt, cosH, sinH, cosP, sinP, cosB, sinB),
          toCameraSpace(pHe.eastFt, pHe.upFt, pHe.northFt, cosH, sinH, cosP, sinP, cosB, sinB),
        ],
        22
      );
      if (cLine.length >= 2) {
        ctx.strokeStyle = 'rgba(255,255,255,0.88)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(cx + (cLine[0].x * focalPx) / cLine[0].z, adiCy - (cLine[0].y * focalPx) / cLine[0].z);
        ctx.lineTo(cx + (cLine[1].x * focalPx) / cLine[1].z, adiCy - (cLine[1].y * focalPx) / cLine[1].z);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  // =========================================================================
  // 3. 3D PROJECTED GARMIN AIRPORT FLAG SIGNS (Exact 01_full_pfd.png Cyan Flag!)
  // =========================================================================
  const visibleSigns: Array<{ apt: WorldAirport; base: ScreenPt; top: ScreenPt }> = [];
  for (const apt of airports) {
    if (apt.type === 'heliport') continue;
    const dist = apt.distanceNm ?? 99;
    if (dist < 0.25 || dist > 16) continue;

    const elev = apt.elevFt || sampleTerrainElevFt(grid, apt.lat, apt.lon);
    const rel = toRelEnu(apt.lat, apt.lon, elev);
    const base = projectPoint(rel.eastFt, rel.upFt, rel.northFt, cosH, sinH, cosP, sinP, cosB, sinB, focalPx, cx, adiCy);
    if (!base || base.x < 40 || base.x > width - 40 || base.y < 40 || base.y > height * 0.72) continue;

    const postHeightFt = Math.max(180, dist * 95);
    const top = projectPoint(rel.eastFt, rel.upFt + postHeightFt, rel.northFt, cosH, sinH, cosP, sinP, cosB, sinB, focalPx, cx, adiCy);
    if (!top) continue;

    visibleSigns.push({ apt, base, top });
  }

  // Render farthest-to-nearest, capped to 6 clearest signs to prevent clutter
  visibleSigns.sort((a, b) => b.base.z - a.base.z);
  for (const s of visibleSigns.slice(0, 6)) {
    const postTopY = Math.min(s.base.y - 16, s.top.y);
    ctx.save();
    // Vertical flag post
    ctx.strokeStyle = '#9ecbff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(s.base.x, s.base.y);
    ctx.lineTo(s.base.x, postTopY);
    ctx.stroke();

    // Rounded Garmin blue/cyan airport sign box
    const lbl = s.apt.ident;
    ctx.font = `700 10px ${FONT}`;
    const boxW = Math.max(32, ctx.measureText(lbl).width + 10);
    const boxH = 15;
    const bx = s.base.x - boxW * 0.5;
    const by = postTopY - boxH;

    ctx.fillStyle = s.apt.towered ? 'rgba(10, 48, 118, 0.85)' : 'rgba(20, 42, 76, 0.85)';
    ctx.strokeStyle = s.apt.towered ? '#68c4ff' : '#d8e4f2';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, boxW, boxH, 3) : ctx.rect(bx, by, boxW, boxH);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, s.base.x, by + boxH * 0.5 + 0.5);
    ctx.restore();
  }

  // =========================================================================
  // 4. HORIZON LINE + HEADING TICKS (Re-drawn crisp over SVT terrain silhouette)
  // =========================================================================
  ctx.save();
  ctx.translate(cx, adiCy);
  ctx.rotate(-bankRad);
  ctx.translate(0, telemetry.pitchDeg * pxPerDegPitch);

  const diag = Math.hypot(width, height) * 1.6;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(-diag, -2, diag * 2, 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-diag, -1.2, diag * 2, 2.4);

  // Horizon heading ticks every 10 deg
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `600 10px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const baseHdg10 = Math.floor(telemetry.headingMagDeg / 10) * 10;
  for (let off = -40; off <= 40; off += 10) {
    const deg = ((baseHdg10 + off) % 360 + 360) % 360;
    let delta = deg - telemetry.headingMagDeg;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    const tx = delta * pxPerDegPitch;
    const isMajor = deg % 30 === 0;
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, 0);
    ctx.lineTo(tx, isMajor ? -9 : -5);
    ctx.stroke();
    if (isMajor) {
      const txt = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg).padStart(3, '0');
      ctx.fillText(txt, tx, -11);
    }
  }
  ctx.restore();

  // =========================================================================
  // 5. GREEN FLIGHT PATH MARKER (FPM) WHEN AIRBORNE
  // =========================================================================
  if (!telemetry.onGround && telemetry.groundSpeedKt > 20) {
    const gsFpm = telemetry.groundSpeedKt * (NM_TO_FT / 60);
    const fpaDeg = Math.atan2(telemetry.verticalSpeedFpm, Math.max(100, gsFpm)) / DEG2RAD;
    let driftDeg = telemetry.trackTrueDeg - telemetry.headingTrueDeg;
    if (driftDeg > 180) driftDeg -= 360;
    if (driftDeg < -180) driftDeg += 360;

    const relPitch = fpaDeg - telemetry.pitchDeg;
    const fpmX = cx + Math.max(-width * 0.25, Math.min(width * 0.25, driftDeg * pxPerDegPitch));
    const fpmY = adiCy - Math.max(-height * 0.2, Math.min(height * 0.2, relPitch * pxPerDegPitch));

    ctx.save();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(fpmX, fpmY, 7, 0, Math.PI * 2);
    ctx.moveTo(fpmX - 18, fpmY);
    ctx.lineTo(fpmX - 7, fpmY);
    ctx.moveTo(fpmX + 7, fpmY);
    ctx.lineTo(fpmX + 18, fpmY);
    ctx.moveTo(fpmX, fpmY - 7);
    ctx.lineTo(fpmX, fpmY - 14);
    ctx.stroke();

    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(fpmX, fpmY, 7, 0, Math.PI * 2);
    ctx.moveTo(fpmX - 18, fpmY);
    ctx.lineTo(fpmX - 7, fpmY);
    ctx.moveTo(fpmX + 7, fpmY);
    ctx.lineTo(fpmX + 18, fpmY);
    ctx.moveTo(fpmX, fpmY - 7);
    ctx.lineTo(fpmX, fpmY - 14);
    ctx.stroke();
    ctx.restore();
  }
}
