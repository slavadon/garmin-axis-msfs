import type { AxisState, TerrainGridData } from '@axis/protocol';
import { sampleGridElevFt, type WorldSnapshot } from '../world/worldDataStore.js';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_NM = 3440.065;
const FONT = 'Roboto, "Segoe UI", "Helvetica Neue", Arial, sans-serif';

/** Pure ray-casting point-in-polygon check for GeoJSON [lon, lat] airspace rings. */
export function pointInAirspacePolygon(lon: number, lat: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function offsetLatLon(lat: number, lon: number, distNm: number, brgDeg: number): { lat: number; lon: number } {
  const delta = distNm / EARTH_RADIUS_NM;
  const theta = brgDeg * DEG2RAD;
  const phi1 = lat * DEG2RAD;
  const lam1 = lon * DEG2RAD;
  const sinPhi2 = Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const lam2 =
    lam1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2)
    );
  return { lat: phi2 * RAD2DEG, lon: ((lam2 * RAD2DEG + 540) % 360) - 180 };
}

function sampleTerrainCorridorFt(
  near: TerrainGridData | null,
  far: TerrainGridData | null,
  lat: number,
  lon: number,
  trackDeg: number
): number {
  const offsets = [0, -0.35, 0.35];
  let maxFt = 0;
  let found = false;
  for (const off of offsets) {
    const pt = off === 0 ? { lat, lon } : offsetLatLon(lat, lon, Math.abs(off), (trackDeg + (off > 0 ? 90 : 270)) % 360);
    const eNear = sampleGridElevFt(near, pt.lat, pt.lon);
    const e = eNear !== null ? eNear : sampleGridElevFt(far, pt.lat, pt.lon);
    if (e !== null) {
      if (!found || e > maxFt) maxFt = e;
      found = true;
    }
  }
  return found ? maxFt : 0;
}

interface ProfilePathSeg {
  startDistNm: number;
  endDistNm: number;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  trackDeg: number;
}

function buildTrackSegments(state: AxisState, totalDistNm: number): ProfilePathSeg[] {
  const t = state.telemetry;
  const fpl = state.flightPlan;
  const segs: ProfilePathSeg[] = [];

  if (fpl && fpl.waypoints.length > 0 && fpl.activeLegIndex >= 0) {
    let curLat = t.latDeg;
    let curLon = t.lonDeg;
    let curDist = 0;

    for (let i = fpl.activeLegIndex; i < fpl.waypoints.length && curDist < totalDistNm; i++) {
      const wp = fpl.waypoints[i];
      const d = i === fpl.activeLegIndex ? (fpl.nav.disNm ?? 0) : (wp.legDistNm ?? 0);
      if (d <= 0.05) {
        curLat = wp.lat;
        curLon = wp.lon;
        continue;
      }
      const trk = i === fpl.activeLegIndex ? (fpl.nav.brgDeg ?? t.headingTrueDeg) : (wp.dtkDeg ?? t.headingTrueDeg);
      segs.push({
        startDistNm: curDist,
        endDistNm: curDist + d,
        fromLat: curLat,
        fromLon: curLon,
        toLat: wp.lat,
        toLon: wp.lon,
        trackDeg: trk,
      });
      curDist += d;
      curLat = wp.lat;
      curLon = wp.lon;
    }

    if (curDist < totalDistNm) {
      const lastTrack = segs.length > 0 ? segs[segs.length - 1].trackDeg : t.headingTrueDeg;
      const extEnd = offsetLatLon(curLat, curLon, totalDistNm - curDist, lastTrack);
      segs.push({
        startDistNm: curDist,
        endDistNm: totalDistNm,
        fromLat: curLat,
        fromLon: curLon,
        toLat: extEnd.lat,
        toLon: extEnd.lon,
        trackDeg: lastTrack,
      });
    }
    return segs;
  }

  // No active flight plan: project straight ahead along ground track (or heading on ground)
  const trk = t.groundSpeedKt > 10 ? t.trackTrueDeg : t.headingTrueDeg;
  const endPt = offsetLatLon(t.latDeg, t.lonDeg, totalDistNm, trk);
  return [
    {
      startDistNm: 0,
      endDistNm: totalDistNm,
      fromLat: t.latDeg,
      fromLon: t.lonDeg,
      toLat: endPt.lat,
      toLon: endPt.lon,
      trackDeg: trk,
    },
  ];
}

function samplePointAlongSegs(
  segs: ProfilePathSeg[],
  distNm: number
): { lat: number; lon: number; trackDeg: number } {
  for (const s of segs) {
    if (distNm <= s.endDistNm || s === segs[segs.length - 1]) {
      const span = Math.max(0.001, s.endDistNm - s.startDistNm);
      const frac = Math.max(0, Math.min(1, (distNm - s.startDistNm) / span));
      return {
        lat: s.fromLat + (s.toLat - s.fromLat) * frac,
        lon: s.fromLon + (s.toLon - s.fromLon) * frac,
        trackDeg: s.trackDeg,
      };
    }
  }
  const last = segs[segs.length - 1];
  return { lat: last.toLat, lon: last.toLon, trackDeg: last.trackDeg };
}

/**
 * Renders the authentic Garmin AXIS Vertical Situation Display (VSD)
 * with real DEM terrain corridor profile, TAWS color shading, active FPL
 * waypoint constraints, -3.0 deg VNAV path, selected altitude bug, and FPA vector.
 */
export function renderVsdCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AxisState,
  world: WorldSnapshot,
  rangeNm: number
): void {
  if (width < 40 || height < 40) return;

  const t = state.telemetry;
  const fpl = state.flightPlan;
  const bugs = state.bugs;

  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 20;
  const plotW = Math.max(10, width - padL - padR);
  const plotH = Math.max(10, height - padT - padB);
  const totalDistNm = Math.max(4, Math.min(60, rangeNm * 1.5));

  // Sample terrain profile across 72 slices along active route/track
  const segs = buildTrackSegments(state, totalDistNm);
  const slices = 72;
  const samples: Array<{ distNm: number; lat: number; lon: number; elevFt: number }> = [];
  let maxTerrainFt = 0;
  for (let i = 0; i <= slices; i++) {
    const d = (i / slices) * totalDistNm;
    const pt = samplePointAlongSegs(segs, d);
    const elevFt = sampleTerrainCorridorFt(world.nearTerrain, world.terrain, pt.lat, pt.lon, pt.trackDeg);
    if (elevFt > maxTerrainFt) maxTerrainFt = elevFt;
    samples.push({ distNm: d, lat: pt.lat, lon: pt.lon, elevFt });
  }

  // Compute dynamic altitude bounds (include aircraft alt, sel alt, constraints, and peak terrain)
  let topAlt = Math.max(t.indicatedAltFt + 1200, bugs.selectedAltitudeFt + 800, maxTerrainFt + 1000, 3000);
  if (fpl && fpl.activeLegIndex >= 0) {
    for (let i = fpl.activeLegIndex; i < fpl.waypoints.length; i++) {
      const c = fpl.waypoints[i].altitudeConstraintFt;
      if (c !== null && c + 800 > topAlt) topAlt = c + 800;
    }
  }
  const altStep = topAlt > 12000 ? 4000 : topAlt > 6000 ? 2000 : 1000;
  const maxAltFt = Math.ceil(topAlt / altStep) * altStep;
  const minAltFt = 0;

  const xOfDist = (d: number) => padL + (d / totalDistNm) * plotW;
  const yOfAlt = (alt: number) => padT + plotH * (1 - Math.max(0, Math.min(1, (alt - minAltFt) / (maxAltFt - minAltFt))));

  ctx.save();
  // Dark Garmin VSD sky gradient
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#0a1019');
  bg.addColorStop(1, '#04060a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Horizontal altitude gridlines & labels
  ctx.font = `600 9.5px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let alt = 0; alt <= maxAltFt; alt += altStep) {
    const y = yOfAlt(alt);
    ctx.strokeStyle = 'rgba(130, 155, 190, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();

    ctx.fillStyle = '#9aa8bc';
    ctx.fillText(alt === 0 ? 'SL' : `${alt}`, padL - 5, y);
  }

  // Vertical distance gridlines & labels
  const distTicks = 4;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= distTicks; i++) {
    const d = (i / distTicks) * totalDistNm;
    const x = xOfDist(d);
    ctx.strokeStyle = 'rgba(130, 155, 190, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();

    ctx.fillStyle = '#9aa8bc';
    ctx.textAlign = i === distTicks ? 'right' : i === 0 ? 'left' : 'center';
    ctx.fillText(i === 0 ? '0' : `${d.toFixed(d < 10 ? 1 : 0)}NM`, x, padT + plotH + 4);
  }

  // Clip plot area for terrain & flight path graphics
  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();

  // Authentic Garmin VSD Airspace Vertical Shelves (Class B / C / D / SUA intersected along corridor!)
  const airspaces = world.navdata?.airspaces ?? [];
  if (airspaces.length > 0) {
    const cosAcLat = Math.max(0.2, Math.cos(t.latDeg * DEG2RAD));
    for (const asp of airspaces) {
      if (asp.airspaceClass === 'E') continue;
      if (asp.lowerFt >= maxAltFt || asp.upperFt <= minAltFt) continue;
      const approxNm = Math.hypot((asp.centerLat - t.latDeg) * 60, (asp.centerLon - t.lonDeg) * 60 * cosAcLat);
      if (approxNm > totalDistNm + 35) continue;

      let runStart = -1;
      const drawRun = (startIdx: number, endIdx: number) => {
        const x0 = xOfDist(samples[startIdx].distNm);
        const x1 = xOfDist(samples[endIdx].distNm);
        if (x1 - x0 < 3) return;
        const yTop = yOfAlt(Math.min(maxAltFt, asp.upperFt));
        const yBot = yOfAlt(Math.max(minAltFt, asp.lowerFt));
        const boxH = Math.max(2, yBot - yTop);
        const isB = asp.airspaceClass === 'B';
        const isC = asp.airspaceClass === 'C';
        const isD = asp.airspaceClass === 'D';
        ctx.save();
        ctx.fillStyle = isB
          ? 'rgba(40, 130, 255, 0.16)'
          : isC
            ? 'rgba(215, 70, 200, 0.16)'
            : isD
              ? 'rgba(56, 165, 255, 0.14)'
              : 'rgba(255, 165, 30, 0.14)';
        ctx.strokeStyle = isB ? '#3d9aff' : isC ? '#e052d4' : isD ? '#58b8ff' : '#ffaa33';
        ctx.lineWidth = 1.25;
        if (isD) ctx.setLineDash([4, 3]);
        ctx.fillRect(x0, yTop, x1 - x0, boxH);
        ctx.strokeRect(x0, yTop, x1 - x0, boxH);
        ctx.setLineDash([]);
        if (x1 - x0 >= 26 && boxH >= 13) {
          ctx.fillStyle = isB ? '#8cc4ff' : isC ? '#f298eb' : isD ? '#8cd4ff' : '#ffd27d';
          ctx.font = `700 8.5px ${FONT}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          const ceilTag = Math.round(asp.upperFt / 100);
          const flrTag = asp.lowerFt <= 50 ? 'SFC' : String(Math.round(asp.lowerFt / 100));
          ctx.fillText(`${asp.airspaceClass} ${flrTag}-${ceilTag}`, x0 + 3, yTop + 2);
        }
        ctx.restore();
      };

      for (let i = 0; i < samples.length; i++) {
        const pt = samples[i];
        let inAsp = false;
        for (const ring of asp.rings) {
          if (pointInAirspacePolygon(pt.lon, pt.lat, ring)) {
            inAsp = true;
            break;
          }
        }
        if (inAsp && runStart < 0) runStart = i;
        else if (!inAsp && runStart >= 0) {
          drawRun(runStart, i - 1);
          runStart = -1;
        }
      }
      if (runStart >= 0) drawRun(runStart, samples.length - 1);
    }
  }

  // Draw DEM Terrain Polygon
  const baseGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  baseGrad.addColorStop(0, '#785a32');
  baseGrad.addColorStop(0.5, '#4b3b21');
  baseGrad.addColorStop(1, '#261e12');

  ctx.beginPath();
  ctx.moveTo(xOfDist(0), padT + plotH);
  for (const s of samples) {
    ctx.lineTo(xOfDist(s.distNm), yOfAlt(s.elevFt));
  }
  ctx.lineTo(xOfDist(totalDistNm), padT + plotH);
  ctx.closePath();
  ctx.fillStyle = baseGrad;
  ctx.fill();

  // Terrain Ridge Outline with TAWS Caution/Warning color coding!
  const acAlt = t.indicatedAltFt;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const peak = Math.max(a.elevFt, b.elevFt);
    const clearance = acAlt - peak;
    ctx.strokeStyle =
      !t.onGround && clearance < 150
        ? '#ff2d2d'
        : !t.onGround && clearance < 1000
          ? '#ffd000'
          : '#b48f50';
    ctx.lineWidth = !t.onGround && clearance < 1000 ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.moveTo(xOfDist(a.distNm), yOfAlt(a.elevFt));
    ctx.lineTo(xOfDist(b.distNm), yOfAlt(b.elevFt));
    ctx.stroke();
  }

  // Cyan Dashed Selected Altitude Bug Reference Line
  const selY = yOfAlt(bugs.selectedAltitudeFt);
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 255, 255, 0.72)';
  ctx.lineWidth = 1.3;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, selY);
  ctx.lineTo(padL + plotW, selY);
  ctx.stroke();
  ctx.restore();

  // Baro Minimums Reference Line on VSD (Pilot's Guide: VSD Barometric Minimums!)
  if (bugs.minimumsFt !== null && bugs.minimumsFt >= minAltFt && bugs.minimumsFt <= maxAltFt) {
    const minY = yOfAlt(bugs.minimumsFt);
    const belowMin = !t.onGround && t.indicatedAltFt <= bugs.minimumsFt;
    ctx.save();
    ctx.strokeStyle = belowMin ? '#ffd000' : '#00ffff';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, minY);
    ctx.lineTo(padL + plotW, minY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = belowMin ? '#ffd000' : '#00ffff';
    ctx.font = `700 8.5px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`MIN ${bugs.minimumsFt}`, padL + plotW - 3, minY - 2);
    ctx.restore();
  }

  // Active Flight Plan Waypoint Vertical Stems, Constraints & VNAV Path
  // Compute remaining distance dynamically from ownship (fpl.nav.disNm + subsequent leg distances)
  // so VSD works identically for both local FlightPlanEngine and WT G1000 NXi (where cumDistNm starts at origin).
  if (fpl && fpl.waypoints.length > 0 && fpl.activeLegIndex >= 0) {
    let prevPt: { x: number; y: number } | null = null;
    let runningDistNm = 0;
    let lastLabelRightX = -Infinity;
    for (let i = fpl.activeLegIndex; i < fpl.waypoints.length; i++) {
      const wp = fpl.waypoints[i];
      if (i === fpl.activeLegIndex) {
        if (fpl.nav.disNm !== null && Number.isFinite(fpl.nav.disNm)) {
          runningDistNm = Math.max(0, fpl.nav.disNm);
        } else {
          const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
          runningDistNm = Math.hypot((wp.lat - t.latDeg) * 60, (wp.lon - t.lonDeg) * 60 * cosLat);
        }
      } else {
        const prevWp = fpl.waypoints[i - 1];
        const segLen =
          wp.legDistNm !== null && Number.isFinite(wp.legDistNm) && wp.legDistNm >= 0
            ? wp.legDistNm
            : Math.hypot(
                (wp.lat - prevWp.lat) * 60,
                (wp.lon - prevWp.lon) * 60 * Math.max(0.2, Math.cos((prevWp.lat * Math.PI) / 180))
              );
        runningDistNm += segLen;
      }
      if (runningDistNm > totalDistNm) break;
      const wx = xOfDist(runningDistNm);
      const isAct = i === fpl.activeLegIndex;

      // Vertical dashed waypoint column
      ctx.save();
      ctx.strokeStyle = isAct ? 'rgba(242, 101, 255, 0.55)' : 'rgba(255, 255, 255, 0.30)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(wx, padT);
      ctx.lineTo(wx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      // Waypoint ident label along top of VSD stem (stagger vertically if within 34px of previous label!)
      const estHalfW = Math.max(14, wp.ident.length * 2.8);
      const overlapsPrev = wx - estHalfW < lastLabelRightX + 4;
      const labelY = overlapsPrev ? padT + 12 : padT + 2;
      if (!overlapsPrev) lastLabelRightX = wx + estHalfW;
      ctx.fillStyle = isAct ? '#f265ff' : '#d6deea';
      ctx.font = `700 8.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(wp.ident, wx, labelY);
      ctx.restore();

      // VSD Runway Symbol on Terrain Baseline for Airport Waypoints (Pilot's Guide: VSD Runway Symbols!)
      if (wp.kind === 'AIRPORT' && wp.elevFt !== undefined) {
        const ry = yOfAlt(wp.elevFt);
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(wx - 9, ry - 2, 18, 3.5);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(wx - 9, ry - 2, 3, 3.5);
        ctx.restore();
      }

      // Constraint marker + VNAV descent line
      if (wp.altitudeConstraintFt !== null) {
        const cy = yOfAlt(wp.altitudeConstraintFt);
        if (prevPt) {
          ctx.strokeStyle = '#f265ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(prevPt.x, prevPt.y);
          ctx.lineTo(wx, cy);
          ctx.stroke();
        } else if (fpl.nav.todDistNm !== null && fpl.nav.todDistNm >= 0 && fpl.nav.todDistNm <= totalDistNm) {
          // Draw cruise to TOD + -3° descent path to first constraint
          const todX = xOfDist(fpl.nav.todDistNm);
          const acY = yOfAlt(acAlt);
          ctx.strokeStyle = '#f265ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(padL, acY);
          ctx.lineTo(todX, acY);
          ctx.lineTo(wx, cy);
          ctx.stroke();

          // Cyan TOD circle
          ctx.fillStyle = '#00ffff';
          ctx.beginPath();
          ctx.arc(todX, acY, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = `700 8.5px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText('TOD', todX, acY - 5);
        }

        // Magenta constraint bar & label
        ctx.fillStyle = '#f265ff';
        ctx.fillRect(wx - 7, cy - 2, 14, 4);
        ctx.font = `700 9px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#ff8cff';
        ctx.fillText(`${wp.altitudeConstraintFt}`, wx, cy - 4);
        prevPt = { x: wx, y: cy };
      }
    }
  }

  // Smart Glide™ Descent Profile & Target Airport Marker (Garmin Pilot's Guide: VSD Display With Smart Glide Active)
  if (state.smartGlide?.active) {
    const glideRatio = 9.0; // ~9:1 best glide ratio (675 ft/NM)
    const lossPerNmFt = 6076.12 / glideRatio;
    const maxGlideNm = Math.min(totalDistNm, Math.max(0.5, acAlt / lossPerNmFt));
    const endAlt = Math.max(0, acAlt - maxGlideNm * lossPerNmFt);
    ctx.save();
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(padL + 4, yOfAlt(acAlt));
    ctx.lineTo(xOfDist(maxGlideNm), yOfAlt(endAlt));
    ctx.stroke();
    ctx.setLineDash([]);

    if (state.smartGlide.targetIdent && state.smartGlide.distNm !== null && state.smartGlide.distNm <= totalDistNm) {
      const gx = xOfDist(state.smartGlide.distNm);
      const arrivalAlt = Math.max(0, acAlt - state.smartGlide.distNm * lossPerNmFt);
      const gy = yOfAlt(arrivalAlt);
      const reachable = (state.smartGlide.marginFt ?? 0) >= 0;
      ctx.fillStyle = reachable ? '#00e676' : '#ffd000';
      ctx.beginPath();
      ctx.arc(gx, gy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 9.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`GLIDE ${state.smartGlide.targetIdent}`, gx, gy - 6);
    }
    ctx.restore();
  }

  // Ownship Projected Flight Path Vector (dashed white/green trend line)
  const acY = yOfAlt(acAlt);
  if (t.groundSpeedKt > 25) {
    const fpmPerNm = t.verticalSpeedFpm / (t.groundSpeedKt / 60); // ft gained/lost per NM
    const projDist = Math.min(totalDistNm, 8);
    const projAlt = acAlt + fpmPerNm * projDist;
    ctx.save();
    ctx.strokeStyle = '#00e676';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padL + 4, acY);
    ctx.lineTo(xOfDist(projDist), yOfAlt(projAlt));
    ctx.stroke();
    ctx.restore();
  }

  // Ownship Side-Profile Airplane Symbol at left edge
  ctx.save();
  ctx.translate(padL + 8, acY);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-4, -2.5);
  ctx.lineTo(-8, -7);
  ctx.lineTo(-10, -7);
  ctx.lineTo(-8, -1.5);
  ctx.lineTo(-10, 1.5);
  ctx.lineTo(6, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // end plot clip

  // Waypoint identifiers along top VSD header bar
  if (fpl && fpl.waypoints.length > 0 && fpl.activeLegIndex >= 0) {
    ctx.font = `700 9.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = fpl.activeLegIndex; i < fpl.waypoints.length; i++) {
      const wp = fpl.waypoints[i];
      if (wp.cumDistNm === null || wp.cumDistNm > totalDistNm) continue;
      const wx = Math.max(padL + 18, Math.min(width - 22, xOfDist(wp.cumDistNm)));
      ctx.fillStyle = i === fpl.activeLegIndex ? '#ff7aff' : '#ffffff';
      ctx.fillText(wp.ident, wx, 3);
    }
  }

  // Subtle VSD header badge & border
  ctx.fillStyle = 'rgba(0, 255, 255, 0.85)';
  ctx.font = `700 9px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('VSD', 5, 3);

  ctx.strokeStyle = '#2c3442';
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);
  ctx.restore();
}
