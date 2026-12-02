import type { SimTelemetry, WorldAirport } from '@axis/protocol';
import { approxDistNm, sampleBestElevFt, type WorldSnapshot } from '../world/worldDataStore.js';

const DEG2RAD = Math.PI / 180;
const NM_TO_FT = 6076.115;
const FONT = 'Roboto, "Segoe UI", Arial, sans-serif';

interface CamPt {
  x: number;
  y: number;
  z: number;
}

// Reusable offscreen VoxelSpace raycast buffer (zero per-frame allocations, balanced for 60fps Coherent GT!)
const RAY_W = 288;
const RAY_H = 192;
let rayCanvas: HTMLCanvasElement | null = null;
let rayCtx: CanvasRenderingContext2D | null = null;
let rayImg: ImageData | null = null;

// Precomputed ~104 non-linear depth steps from 35 ft (0.0058 NM) out to 22 NM (with per-span RGB interpolation!)
const DEPTH_STEPS_FT: number[] = (() => {
  const arr: number[] = [];
  let d = 35;
  for (let i = 0; i < 108; i++) {
    arr.push(d);
    d *= 1.078;
    if (d > 22 * NM_TO_FT) break;
  }
  return arr;
})();

function ensureRayBuffer(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } | null {
  if (typeof document === 'undefined') return null;
  if (!rayCanvas) {
    rayCanvas = document.createElement('canvas');
    rayCanvas.width = RAY_W;
    rayCanvas.height = RAY_H;
    rayCtx = rayCanvas.getContext('2d');
    if (rayCtx) {
      rayImg = rayCtx.createImageData(RAY_W, RAY_H);
    }
  }
  if (!rayCanvas || !rayCtx || !rayImg) return null;
  return { canvas: rayCanvas, ctx: rayCtx, img: rayImg };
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

function clipPolyNearPlane(pts: CamPt[], nearZ = 28): CamPt[] {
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

function computeTerrainRgb(
  elevFt: number,
  slopeShade: number,
  distRatio: number,
  eyeAltFt: number,
  onGround: boolean,
  worldGridLine: boolean
): [number, number, number] {
  // Smooth water-to-shoreline transition (eliminates jagged binary water aliasing!)
  const hazeWater = distRatio * distRatio * 0.45;
  const wr = 24 * (1 - hazeWater) + 128 * hazeWater;
  const wg = 74 * (1 - hazeWater) + 162 * hazeWater;
  const wb = 142 * (1 - hazeWater) + 195 * hazeWater;
  if (elevFt <= 1.2) {
    return [wr, wg, wb];
  }

  // Exact Garmin AXIS SVT palette sampled from 01_full_pfd.png / 02_split_pfd.png:
  // Lush natural olive-green lowlands -> warm sage/khaki -> tan/umber mountain peaks
  let r: number;
  let g: number;
  let b: number;
  if (elevFt < 800) {
    const t = elevFt / 800;
    r = 64 + t * 22;
    g = 86 + t * 14;
    b = 33 + t * 9;
    if (elevFt < 12) {
      const shoreFrac = Math.max(0, Math.min(1, (elevFt - 1.2) / 10.8));
      r = wr + (r - wr) * shoreFrac;
      g = wg + (g - wg) * shoreFrac;
      b = wb + (b - wb) * shoreFrac;
    }
  } else if (elevFt < 2800) {
    const t = (elevFt - 800) / 2000;
    r = 86 + t * 44;
    g = 100 + t * 8;
    b = 42 + t * 14;
  } else if (elevFt < 6000) {
    const t = (elevFt - 2800) / 3200;
    r = 130 + t * 28;
    g = 108 - t * 6;
    b = 56 + t * 18;
  } else {
    const t = Math.min(1, (elevFt - 6000) / 5500);
    r = 158 + t * 42;
    g = 102 + t * 74;
    b = 74 + t * 92;
  }

  // TAWS relative proximity tinting when airborne
  if (!onGround) {
    const clr = eyeAltFt - elevFt;
    if (clr < 100) {
      r = r * 0.4 + 225 * 0.6;
      g = g * 0.4 + 36 * 0.6;
      b = b * 0.4 + 32 * 0.6;
    } else if (clr < 700) {
      r = r * 0.65 + 220 * 0.35;
      g = g * 0.65 + 180 * 0.35;
      b = b * 0.65 + 25 * 0.35;
    }
  }

  const lit = Math.max(0.58, Math.min(1.36, 1.0 + slopeShade * 0.46));
  r *= lit;
  g *= lit;
  b *= lit;

  // Subtle Garmin SVT world-space ground grid (gives crisp motion & perspective cues on ground!)
  if (worldGridLine) {
    r *= 0.84;
    g *= 0.84;
    b *= 0.84;
  }

  // Soft atmospheric horizon haze blending seamlessly into horizon line (exact 01_full_pfd.png look!)
  const haze = Math.pow(distRatio, 1.85) * 0.56;
  r = r * (1 - haze) + 148 * haze;
  g = g * (1 - haze) + 174 * haze;
  b = b * (1 - haze) + 186 * haze;

  return [
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b)),
  ];
}

export interface SvtPathwayTarget {
  targetLat: number;
  targetLon: number;
  targetAltFt: number;
  courseTrueDeg: number;
}

/**
 * Pure HTML5 Canvas 2D Per-Pixel VoxelSpace Synthetic Vision (SVT) renderer (zero WebGL, 60fps!).
 * Renders smooth, continuous, horizon-occluded dual-resolution DEM terrain (from 35 ft ahead
 * on the runway all the way to 22 NM mountain peaks), true 3D world-space runways with 3D dashed
 * centerlines, Garmin Airport Flag Signs, 3D Pathways (HITS) boxes, horizon heading ticks, and FPM.
 */
export function renderSvtLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  adiCy: number,
  pxPerDegPitch: number,
  telemetry: SimTelemetry,
  world: WorldSnapshot,
  pathway?: SvtPathwayTarget | null
): void {
  const hasTerrain =
    (world.terrain && world.terrain.source === 'terrarium') ||
    (world.nearTerrain && world.nearTerrain.source === 'terrarium');

  const hdgRad = telemetry.headingTrueDeg * DEG2RAD;
  const pitchRad = telemetry.pitchDeg * DEG2RAD;
  const bankRad = telemetry.bankDeg * DEG2RAD;

  const cosH = Math.cos(hdgRad);
  const sinH = Math.sin(hdgRad);
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const cosB = Math.cos(bankRad);
  const sinB = Math.sin(bankRad);

  const focalPx = pxPerDegPitch / DEG2RAD;
  const acLat = telemetry.latDeg;
  const acLon = telemetry.lonDeg;
  const cosLat = Math.max(0.2, Math.cos(acLat * DEG2RAD));

  const groundUnderAc = sampleBestElevFt(world, acLat, acLon);
  const nearestApt = world.navdata.airports.find(
    (a) => approxDistNm(acLat, acLon, a.lat, a.lon) < 2.0 && a.runways.length > 0
  );
  const aptBaseElev = nearestApt ? nearestApt.elevFt : groundUnderAc;

  // Authentic cockpit eye height (~7.5 ft above runway pavement on ground; smooth AGL climb transition)
  const aglEyeFt = telemetry.onGround ? 7.5 : Math.max(7.5, telemetry.radarAltFt + 3.5);
  const eyeAltFt = telemetry.onGround
    ? Math.max(groundUnderAc + 7.5, aptBaseElev + 7.5)
    : Math.max(telemetry.indicatedAltFt, groundUnderAc + aglEyeFt);

  // =========================================================================
  // 1. SMOOTH PER-PIXEL VOXELSPACE HEIGHTFIELD TERRAIN (Zero Blocky Quads!)
  // =========================================================================
  const rayBuf = hasTerrain ? ensureRayBuffer() : null;
  if (rayBuf) {
    const { canvas: rCanvas, ctx: rCtx, img } = rayBuf;
    const data = img.data;

    // Cover full rotated PFW diagonal so banked corners never expose unrendered space
    const coverW = Math.hypot(width, height) * 1.15;
    const coverH = coverW * (RAY_H / RAY_W);
    const scaleX = RAY_W / coverW;
    const scaleY = RAY_H / coverH;
    const focalRayX = focalPx * scaleX;
    const focalRayY = focalPx * scaleY;

    // Horizon row in unbanked ray buffer space (pitch moves horizon down for nose-up)
    const horizonRow = RAY_H * 0.5 + telemetry.pitchDeg * pxPerDegPitch * scaleY;
    const halfW = RAY_W * 0.5;
    const maxDistFt = DEPTH_STEPS_FT[DEPTH_STEPS_FT.length - 1];

    // Clear ray buffer to transparent (lets crisp Garmin cobalt sky show through above peaks!)
    data.fill(0);

    const inv60NmFt = 1 / (60 * NM_TO_FT);
    const inv60CosNmFt = 1 / (60 * cosLat * NM_TO_FT);

    // Front-to-back column raycast with exact per-column horizon occlusion!
    for (let col = 0; col < RAY_W; col++) {
      const rayTanX = (col - halfW) / focalRayX;
      // Rotate local forward/right ray into world ENU
      const rayEast = cosH * rayTanX + sinH;
      const rayNorth = -sinH * rayTanX + cosH;

      let minY = RAY_H; // highest (smallest y) terrain pixel already drawn in this column
      let prevElev = groundUnderAc;
      let prevR = -1;
      let prevG = 0;
      let prevB = 0;

      for (let s = 0; s < DEPTH_STEPS_FT.length; s++) {
        const distFt = DEPTH_STEPS_FT[s];
        const eFt = rayEast * distFt;
        const nFt = rayNorth * distFt;

        const lat = acLat + nFt * inv60NmFt;
        const lon = acLon + eFt * inv60CosNmFt;
        const elev = sampleBestElevFt(world, lat, lon);

        const projRow = Math.floor(horizonRow - ((elev - eyeAltFt) / distFt) * focalRayY);
        const clampedTop = Math.max(0, projRow);

        if (clampedTop < minY) {
          const distRatio = Math.min(1, distFt / maxDistFt);
          // Smooth NW hillshade slope from radial + lateral derivative
          const dStep = s > 0 ? Math.max(40, distFt - DEPTH_STEPS_FT[s - 1]) : 40;
          const radialSlope = (elev - prevElev) / dStep;
          const latSample = sampleBestElevFt(world, lat + 0.0012, lon - 0.0012);
          const nwSlope = (elev - latSample) / 520;
          const slopeShade = radialSlope * 2.2 + nwSlope * 2.6;

          // Subtle Garmin world-space grid lines every 0.5 NM (visible cleanly in near/mid field!)
          const gridSpacingFt = 3038; // 0.5 NM
          const gx = Math.abs((((eFt + acLon * 60 * cosLat * NM_TO_FT) % gridSpacingFt) + gridSpacingFt) % gridSpacingFt);
          const gz = Math.abs((((nFt + acLat * 60 * NM_TO_FT) % gridSpacingFt) + gridSpacingFt) % gridSpacingFt);
          const lineTol = Math.min(120, distFt * 0.012);
          const isGridLine = distFt < 5.5 * NM_TO_FT && elev > 4 && (gx < lineTol || gz < lineTol);

          const [r, g, b] = computeTerrainRgb(
            elev,
            slopeShade,
            distRatio,
            eyeAltFt,
            telemetry.onGround,
            isGridLine
          );

          const bottomRow = Math.min(RAY_H, minY);
          const span = Math.max(1, bottomRow - clampedTop);
          const sr = prevR >= 0 && !isGridLine ? prevR : r;
          const sg = prevR >= 0 && !isGridLine ? prevG : g;
          const sb = prevR >= 0 && !isGridLine ? prevB : b;
          for (let row = clampedTop; row < bottomRow; row++) {
            const frac = (bottomRow - row) / span; // 0 at bottom (prev) -> 1 at top (cur)
            const p = (row * RAY_W + col) * 4;
            data[p] = sr + (r - sr) * frac;
            data[p + 1] = sg + (g - sg) * frac;
            data[p + 2] = sb + (b - sb) * frac;
            data[p + 3] = 255;
          }
          prevR = r;
          prevG = g;
          prevB = b;
          minY = clampedTop;
          if (minY <= 0) break;
        }
        prevElev = elev;
      }

      // Fill any tiny unhit bottom rows with local ground color so foreground is 100% solid
      if (minY > Math.ceil(horizonRow) && minY < RAY_H) {
        // already covered down to RAY_H because minY starts at RAY_H
      } else if (minY === RAY_H) {
        const startRow = Math.max(0, Math.min(RAY_H, Math.floor(horizonRow)));
        const [r, g, b] = computeTerrainRgb(groundUnderAc, 0, 0.08, eyeAltFt, telemetry.onGround, false);
        for (let row = startRow; row < RAY_H; row++) {
          const p = (row * RAY_W + col) * 4;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = 255;
        }
      }
    }

    rCtx.putImageData(img, 0, 0);

    // Composite smoothly onto PFW canvas rotated by aircraft bank around (cx, adiCy)
    ctx.save();
    ctx.translate(cx, adiCy);
    ctx.rotate(-bankRad);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(rCanvas, -coverW * 0.5, -coverH * 0.5, coverW, coverH);
    ctx.restore();
  }

  // =========================================================================
  // 2. TRUE 3D WORLD-SPACE RUNWAYS (Survey-Grade FAA Centerlines, Piano Keys & Dashes!)
  // =========================================================================
  const airports = world.navdata.airports;
  const toRelEnu = (lat: number, lon: number, elevFt: number) => {
    const northFt = (lat - acLat) * 60 * NM_TO_FT;
    const eastFt = (lon - acLon) * 60 * cosLat * NM_TO_FT;
    return { eastFt, upFt: elevFt - eyeAltFt, northFt };
  };

  interface RunwayRenderJob {
    pLe: { eastFt: number; upFt: number; northFt: number };
    pHe: { eastFt: number; upFt: number; northFt: number };
    leIdent: string;
    heIdent: string;
    leHeadingDeg: number;
    lengthFt: number;
    widthFt: number;
    distToCenterlineFt: number;
    liveDistNm: number;
  }
  const runwayJobs: RunwayRenderJob[] = [];

  for (const apt of airports) {
    const liveDistNm = approxDistNm(acLat, acLon, apt.lat, apt.lon);
    if (liveDistNm > 12 || apt.runways.length === 0) continue;
    const rawRwyElev = apt.elevFt || sampleBestElevFt(world, apt.lat, apt.lon);
    // On the ground at this airport, lock runway plane precisely 7.5 ft below cockpit eye!
    const isLocalApt = liveDistNm < 2.0;
    const rwyElev =
      telemetry.onGround && isLocalApt
        ? eyeAltFt - 7.5
        : isLocalApt
          ? Math.min(rawRwyElev, eyeAltFt - aglEyeFt)
          : rawRwyElev;

    for (const rwy of apt.runways) {
      const pLe = toRelEnu(rwy.leLat, rwy.leLon, rwyElev);
      const pHe = toRelEnu(rwy.heLat, rwy.heLon, rwyElev);
      const dx = pHe.eastFt - pLe.eastFt;
      const dz = pHe.northFt - pLe.northFt;
      const len = Math.hypot(dx, dz);
      if (len < 300) continue;
      // Compute distance from aircraft (0,0) to closest point on runway segment for clean painter's sort
      const projT = Math.max(0, Math.min(1, (-pLe.eastFt * dx - pLe.northFt * dz) / (len * len)));
      const distToCenterlineFt = Math.hypot(pLe.eastFt + dx * projT, pLe.northFt + dz * projT);
      runwayJobs.push({
        pLe,
        pHe,
        leIdent: rwy.leIdent,
        heIdent: rwy.heIdent,
        leHeadingDeg: rwy.leHeadingDeg,
        lengthFt: rwy.lengthFt || Math.round(len),
        widthFt: rwy.widthFt,
        distToCenterlineFt,
        liveDistNm,
      });
    }
  }

  // Draw distant / crossing runways first, and the runway we're currently ON last (on top)!
  runwayJobs.sort((a, b) => b.distToCenterlineFt - a.distToCenterlineFt);

  const RWY_NEAR_Z = 2;
  for (const job of runwayJobs) {
    const { pLe, pHe } = job;
    const dx = pHe.eastFt - pLe.eastFt;
    const dz = pHe.northFt - pLe.northFt;
    const len = Math.hypot(dx, dz);
    const halfW = Math.max(28, Math.min(110, job.widthFt * 0.5));
    const perpE = (-dz / len) * halfW;
    const perpN = (dx / len) * halfW;

    const projectCam = (e: number, u: number, n: number) =>
      toCameraSpace(e, u, n, cosH, sinH, cosP, sinP, cosB, sinB);

    const camCorners = [
      projectCam(pLe.eastFt + perpE, pLe.upFt, pLe.northFt + perpN),
      projectCam(pLe.eastFt - perpE, pLe.upFt, pLe.northFt - perpN),
      projectCam(pHe.eastFt - perpE, pHe.upFt, pHe.northFt - perpN),
      projectCam(pHe.eastFt + perpE, pHe.upFt, pHe.northFt + perpN),
    ];
    const clipped = clipPolyNearPlane(camCorners, RWY_NEAR_Z);
    if (clipped.length < 3) continue;

    ctx.save();
    ctx.fillStyle = '#252a30';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = 1.6;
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

    // Threshold white piano-key bars at both runway ends (when visible ahead)
    const drawThresholdBars = (endPt: { eastFt: number; upFt: number; northFt: number }, dirSign: number) => {
      const barStart = 20;
      const barEnd = Math.min(140, len * 0.08);
      for (const frac of [-0.72, -0.44, -0.18, 0.18, 0.44, 0.72]) {
        const offE = perpE * frac;
        const offN = perpN * frac;
        const a = projectCam(
          endPt.eastFt + offE + (dx / len) * dirSign * barStart,
          endPt.upFt,
          endPt.northFt + offN + (dz / len) * dirSign * barStart
        );
        const b = projectCam(
          endPt.eastFt + offE + (dx / len) * dirSign * barEnd,
          endPt.upFt,
          endPt.northFt + offN + (dz / len) * dirSign * barEnd
        );
        const seg = clipPolyNearPlane([a, b], RWY_NEAR_Z);
        if (seg.length >= 2) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + (seg[0].x * focalPx) / seg[0].z, adiCy - (seg[0].y * focalPx) / seg[0].z);
          ctx.lineTo(cx + (seg[1].x * focalPx) / seg[1].z, adiCy - (seg[1].y * focalPx) / seg[1].z);
          ctx.stroke();
        }
      }
    };
    drawThresholdBars(pLe, 1);
    drawThresholdBars(pHe, -1);

    // True 3D world-space centerline dashes (120 ft white dash every 200 ft)
    const stepCount = Math.min(34, Math.floor(len / 200));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.5;
    for (let s = 1; s < stepCount; s++) {
      const t0 = (s * 200) / len;
      const t1 = Math.min(0.95, (s * 200 + 115) / len);
      const aCam = projectCam(pLe.eastFt + dx * t0, pLe.upFt, pLe.northFt + dz * t0);
      const bCam = projectCam(pLe.eastFt + dx * t1, pLe.upFt, pLe.northFt + dz * t1);
      const seg = clipPolyNearPlane([aCam, bCam], RWY_NEAR_Z);
      if (seg.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(cx + (seg[0].x * focalPx) / seg[0].z, adiCy - (seg[0].y * focalPx) / seg[0].z);
        ctx.lineTo(cx + (seg[1].x * focalPx) / seg[1].z, adiCy - (seg[1].y * focalPx) / seg[1].z);
        ctx.stroke();
      }
    }

    // 1000-ft Touchdown Zone Aiming Point White Blocks (for runways >= 2800 ft)
    if (len >= 2800) {
      const drawAimingPoints = (endPt: { eastFt: number; upFt: number; northFt: number }, dirSign: number) => {
        const startDist = Math.min(950, len * 0.20);
        const endDist = startDist + 150;
        for (const side of [-1, 1]) {
          const innerFrac = side * 0.28;
          const outerFrac = side * 0.62;
          const blk = [
            projectCam(
              endPt.eastFt + perpE * innerFrac + (dx / len) * dirSign * startDist,
              endPt.upFt,
              endPt.northFt + perpN * innerFrac + (dz / len) * dirSign * startDist
            ),
            projectCam(
              endPt.eastFt + perpE * outerFrac + (dx / len) * dirSign * startDist,
              endPt.upFt,
              endPt.northFt + perpN * outerFrac + (dz / len) * dirSign * startDist
            ),
            projectCam(
              endPt.eastFt + perpE * outerFrac + (dx / len) * dirSign * endDist,
              endPt.upFt,
              endPt.northFt + perpN * outerFrac + (dz / len) * dirSign * endDist
            ),
            projectCam(
              endPt.eastFt + perpE * innerFrac + (dx / len) * dirSign * endDist,
              endPt.upFt,
              endPt.northFt + perpN * innerFrac + (dz / len) * dirSign * endDist
            ),
          ];
          const cBlk = clipPolyNearPlane(blk, RWY_NEAR_Z);
          if (cBlk.length >= 3) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
            ctx.beginPath();
            for (let i = 0; i < cBlk.length; i++) {
              const sx = cx + (cBlk[i].x * focalPx) / cBlk[i].z;
              const sy = adiCy - (cBlk[i].y * focalPx) / cBlk[i].z;
              if (i === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            }
            ctx.closePath();
            ctx.fill();
          }
        }
      };
      drawAimingPoints(pLe, 1);
      drawAimingPoints(pHe, -1);
    }

    // 3D Runway Threshold Designator Numbers ("34", "16") projected cleanly onto pavement!
    const drawRwyIdent = (
      endPt: { eastFt: number; upFt: number; northFt: number },
      dirSign: number,
      ident: string
    ) => {
      if (!ident) return;
      const distIn = Math.min(260, len * 0.14);
      const cPt = projectCam(
        endPt.eastFt + (dx / len) * dirSign * distIn,
        endPt.upFt,
        endPt.northFt + (dz / len) * dirSign * distIn
      );
      if (cPt.z < 55 || cPt.z > 14000) return;
      const lPt = projectCam(
        endPt.eastFt + perpE * 0.6 + (dx / len) * dirSign * distIn,
        endPt.upFt,
        endPt.northFt + perpN * 0.6 + (dz / len) * dirSign * distIn
      );
      const rPt = projectCam(
        endPt.eastFt - perpE * 0.6 + (dx / len) * dirSign * distIn,
        endPt.upFt,
        endPt.northFt - perpN * 0.6 + (dz / len) * dirSign * distIn
      );
      if (lPt.z <= RWY_NEAR_Z || rPt.z <= RWY_NEAR_Z) return;
      const spanPx = Math.abs((rPt.x * focalPx) / rPt.z - (lPt.x * focalPx) / lPt.z);
      if (spanPx < 18) return;
      const sx = cx + (cPt.x * focalPx) / cPt.z;
      const sy = adiCy - (cPt.y * focalPx) / cPt.z;
      if (sx < cx - 125 || sx > cx + 125 || sy < 40 || sy > height * 0.85) return;
      const fontSize = Math.max(9, Math.min(22, Math.round(spanPx * 0.42)));
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-bankRad);
      ctx.transform(1, 0, 0, 0.55, 0, 0); // perspective foreshortening along runway plane!
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.font = `700 ${fontSize}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ident, 0, 0);
      ctx.restore();
    };
    drawRwyIdent(pLe, 1, job.leIdent);
    drawRwyIdent(pHe, -1, job.heIdent);

    // Authentic Garmin SVT 4 NM Extended Runway Centerline (dashed crisp white approach guidance when airborne!)
    if (!telemetry.onGround && job.liveDistNm <= 8.0 && len >= 2000) {
      const drawExtendedCl = (endPt: { eastFt: number; upFt: number; northFt: number }, outSign: number) => {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
        ctx.lineWidth = 1.3;
        const ux = (dx / len) * outSign;
        const uz = (dz / len) * outSign;
        for (let d = 600; d < 22000; d += 1800) {
          const a = projectCam(endPt.eastFt + ux * d, endPt.upFt, endPt.northFt + uz * d);
          const b = projectCam(endPt.eastFt + ux * (d + 900), endPt.upFt, endPt.northFt + uz * (d + 900));
          const seg = clipPolyNearPlane([a, b], RWY_NEAR_Z);
          if (seg.length >= 2) {
            ctx.beginPath();
            ctx.moveTo(cx + (seg[0].x * focalPx) / seg[0].z, adiCy - (seg[0].y * focalPx) / seg[0].z);
            ctx.lineTo(cx + (seg[1].x * focalPx) / seg[1].z, adiCy - (seg[1].y * focalPx) / seg[1].z);
            ctx.stroke();
          }
        }
      };
      drawExtendedCl(pLe, -1);
      drawExtendedCl(pHe, 1);
    }

    ctx.restore();
  }

  // Authentic Garmin AXIS Check Runway / SurfaceWatch Pill (GUID-20D2B444!) when lined up on runway!
  if (telemetry.onGround && telemetry.groundSpeedKt < 45 && runwayJobs.length > 0) {
    const onRwy = runwayJobs[runwayJobs.length - 1];
    if (onRwy && onRwy.distToCenterlineFt <= Math.max(80, onRwy.widthFt * 0.9)) {
      const leHdg = onRwy.leHeadingDeg || (Number(onRwy.leIdent.replace(/\D/g, '')) || 36) * 10;
      const heHdg = (leHdg + 180) % 360;
      const diffLe = Math.abs(((telemetry.headingMagDeg - leHdg + 540) % 360) - 180);
      const diffHe = Math.abs(((telemetry.headingMagDeg - heHdg + 540) % 360) - 180);
      if (Math.min(diffLe, diffHe) <= 30) {
        const activeIdent = diffLe <= diffHe ? onRwy.leIdent : onRwy.heIdent;
        const isShort = onRwy.lengthFt < 2500;
        const badgeText = isShort
          ? `SHORT RWY ${activeIdent} · ${onRwy.lengthFt}FT`
          : `RWY ${activeIdent} · ${onRwy.lengthFt}FT`;
        ctx.save();
        ctx.font = `700 11px ${FONT}`;
        const bw = ctx.measureText(badgeText).width + 16;
        const bh = 18;
        const bx = cx - bw * 0.5;
        const by = 42;
        ctx.fillStyle = isShort ? 'rgba(60, 38, 0, 0.88)' : 'rgba(6, 16, 32, 0.82)';
        ctx.strokeStyle = isShort ? '#ffbe00' : '#00ffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 4) : ctx.rect(bx, by, bw, bh);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isShort ? '#ffbe00' : '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, cx, by + bh * 0.5 + 0.5);
        ctx.restore();
      }
    }
  }

  // =========================================================================
  // 3. 3D PROJECTED GARMIN AIRPORT FLAG SIGNS (Exact 01_full_pfd.png Cyan Sign!)
  // =========================================================================
  const visibleSigns: Array<{ apt: WorldAirport; bx: number; by: number; topY: number; z: number }> = [];
  for (const apt of airports) {
    if (apt.type === 'heliport') continue;
    const dist = approxDistNm(acLat, acLon, apt.lat, apt.lon);
    if (dist < 0.35 || dist > 16) continue;

    const elev = apt.elevFt || sampleBestElevFt(world, apt.lat, apt.lon);
    const rel = toRelEnu(apt.lat, apt.lon, elev);
    const bCam = toCameraSpace(rel.eastFt, rel.upFt, rel.northFt, cosH, sinH, cosP, sinP, cosB, sinB);
    if (bCam.z < 120) continue;

    const bx = cx + (bCam.x * focalPx) / bCam.z;
    const by = adiCy - (bCam.y * focalPx) / bCam.z;
    // Keep airport flag signs cleanly inside the clear ADI window (never overlapping IAS/ALT tapes!)
    const signMinX = width > 720 ? 45 : Math.max(45, cx - 122);
    const signMaxX = width > 720 ? width - 45 : Math.min(width - 45, cx + 122);
    if (bx < signMinX || bx > signMaxX || by < 45 || by > height * 0.72) continue;

    const postHeightFt = Math.max(180, dist * 95);
    const tCam = toCameraSpace(rel.eastFt, rel.upFt + postHeightFt, rel.northFt, cosH, sinH, cosP, sinP, cosB, sinB);
    const topY = Math.min(by - 16, adiCy - (tCam.y * focalPx) / Math.max(60, tCam.z));
    visibleSigns.push({ apt, bx, by, topY, z: bCam.z });
  }

  visibleSigns.sort((a, b) => b.z - a.z);
  for (const s of visibleSigns.slice(0, 5)) {
    ctx.save();
    ctx.strokeStyle = '#9ecbff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(s.bx, s.by);
    ctx.lineTo(s.bx, s.topY);
    ctx.stroke();

    const lbl = s.apt.ident;
    ctx.font = `700 10px ${FONT}`;
    const boxW = Math.max(32, ctx.measureText(lbl).width + 10);
    const boxH = 15;
    const rx = s.bx - boxW * 0.5;
    const ry = s.topY - boxH;

    ctx.fillStyle = 'rgba(10, 46, 114, 0.85)';
    ctx.strokeStyle = '#8ccaff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(rx, ry, boxW, boxH, 3) : ctx.rect(rx, ry, boxW, boxH);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, s.bx, ry + boxH * 0.5 + 0.5);
    ctx.restore();
  }

  // =========================================================================
  // 4. CRISP HORIZON LINE + HEADING TICKS
  // =========================================================================
  ctx.save();
  ctx.translate(cx, adiCy);
  ctx.rotate(-bankRad);
  ctx.translate(0, telemetry.pitchDeg * pxPerDegPitch);

  const diag = Math.hypot(width, height) * 1.6;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(-diag, -1.8, diag * 2, 3.6);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-diag, -1.1, diag * 2, 2.2);

  // Subtle horizon heading ticks
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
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
    ctx.lineWidth = isMajor ? 1.4 : 0.9;
    ctx.beginPath();
    ctx.moveTo(tx, 0);
    ctx.lineTo(tx, isMajor ? -8 : -4);
    ctx.stroke();
    if (isMajor) {
      const txt = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg).padStart(3, '0');
      ctx.fillText(txt, tx, -10);
    }
  }
  ctx.restore();

  // =========================================================================
  // 4B. 3D GARMIN SVT PATHWAYS (HIGHWAY-IN-THE-SKY MAGENTA BOXES WHEN AIRBORNE!)
  // =========================================================================
  if (pathway && !telemetry.onGround && telemetry.groundSpeedKt >= 35) {
    const crsRad = pathway.courseTrueDeg * DEG2RAD;
    const fwdE = Math.sin(crsRad);
    const fwdN = Math.cos(crsRad);
    const rgtE = Math.cos(crsRad);
    const rgtN = -Math.sin(crsRad);
    // Offset from aircraft to target waypoint in world ft
    const tgtE = (pathway.targetLon - acLon) * 60 * cosLat * NM_TO_FT;
    const tgtN = (pathway.targetLat - acLat) * 60 * NM_TO_FT;
    // Cross-track offset of the course line through the target waypoint
    const xtkFt = tgtE * rgtE + tgtN * rgtN;
    const alongTgtFt = tgtE * fwdE + tgtN * fwdN;
    const boxHalfW = 240; // 480 ft wide Garmin HITS gate
    const boxHalfH = 130; // 260 ft tall Garmin HITS gate

    // Draw 5 boxes from farthest to nearest for clean painter's layering
    for (let bi = 4; bi >= 0; bi--) {
      const distFt = (0.35 + bi * 0.45) * NM_TO_FT;
      if (alongTgtFt > 1000 && distFt > alongTgtFt) continue;
      // Gently transition vertical gate center toward targetAltFt
      const altFrac = Math.min(1, distFt / Math.max(NM_TO_FT * 2, Math.abs(alongTgtFt)));
      const gateAltFt = eyeAltFt + (pathway.targetAltFt - eyeAltFt) * altFrac;
      const upFt = gateAltFt - eyeAltFt;
      const centerE = fwdE * distFt + rgtE * Math.max(-1800, Math.min(1800, xtkFt));
      const centerN = fwdN * distFt + rgtN * Math.max(-1800, Math.min(1800, xtkFt));

      const corners = [
        toCameraSpace(centerE - rgtE * boxHalfW, upFt + boxHalfH, centerN - rgtN * boxHalfW, cosH, sinH, cosP, sinP, cosB, sinB),
        toCameraSpace(centerE + rgtE * boxHalfW, upFt + boxHalfH, centerN + rgtN * boxHalfW, cosH, sinH, cosP, sinP, cosB, sinB),
        toCameraSpace(centerE + rgtE * boxHalfW, upFt - boxHalfH, centerN + rgtN * boxHalfW, cosH, sinH, cosP, sinP, cosB, sinB),
        toCameraSpace(centerE - rgtE * boxHalfW, upFt - boxHalfH, centerN - rgtN * boxHalfW, cosH, sinH, cosP, sinP, cosB, sinB),
      ];
      if (corners.some((c) => c.z < 120)) continue;
      const pts = corners.map((c) => ({
        x: cx + (c.x * focalPx) / c.z,
        y: adiCy - (c.y * focalPx) / c.z,
      }));
      const alpha = 0.72 - bi * 0.11;
      ctx.save();
      ctx.strokeStyle = `rgba(242, 101, 255, ${alpha.toFixed(2)})`;
      ctx.lineWidth = bi === 0 ? 2.1 : 1.5;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.lineTo(pts[3].x, pts[3].y);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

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
    // Keep FPM birdie cleanly inside center clear ADI window (never overlapping IAS or ALT tapes!)
    const maxFpmHalfW = Math.min(110, width * 0.20);
    const fpmX = cx + Math.max(-maxFpmHalfW, Math.min(maxFpmHalfW, driftDeg * pxPerDegPitch));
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
