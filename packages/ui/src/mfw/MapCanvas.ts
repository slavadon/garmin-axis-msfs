import type { AxisState, TerrainGridData, WorldAirport, WorldNavaid } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';

const DEG2RAD = Math.PI / 180;
const FONT = 'Roboto, "Segoe UI", Arial, sans-serif';

export type MapOrientation = 'NORTH_UP' | 'TRACK_UP';

export interface MapViewParams {
  rangeNm: number; // radius of outer white range ring in NM
  orientation: MapOrientation;
  panOffsetLat: number;
  panOffsetLon: number;
  showGlideRange: boolean;
  selectedTarget?: {
    kind: 'AIRPORT' | 'NAVAID' | 'POINT';
    lat: number;
    lon: number;
    label: string;
    airport?: WorldAirport;
    navaid?: WorldNavaid;
  } | null;
}

export interface RenderedMapFeature {
  kind: 'AIRPORT' | 'NAVAID';
  x: number;
  y: number;
  lat: number;
  lon: number;
  label: string;
  airport?: WorldAirport;
  navaid?: WorldNavaid;
}

/**
 * Builds an offscreen shaded-relief topographic terrain canvas from a live DEM grid
 * using Garmin AXIS's exact map palette (deep blue water, lush olive/green lowlands,
 * warm tan foothills, brown mountain peaks with NW hillshade lighting).
 */
export function buildTopoTerrainCanvas(grid: TerrainGridData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(grid.cols, grid.rows);
  const dLatFt = ((grid.latMax - grid.latMin) / Math.max(1, grid.rows - 1)) * 60 * 6076;

  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const idx = r * grid.cols + c;
      const elev = grid.elevFt[idx];
      const pIdx = idx * 4;

      if (elev <= 2) {
        // Garmin AXIS deep water blue (Puget Sound / oceans / sea-level bays)
        img.data[pIdx] = 17;
        img.data[pIdx + 1] = 61;
        img.data[pIdx + 2] = 138;
        img.data[pIdx + 3] = 255;
        continue;
      }

      // Compute NW hillshade normal
      const eL = grid.elevFt[r * grid.cols + Math.max(0, c - 1)];
      const eR = grid.elevFt[r * grid.cols + Math.min(grid.cols - 1, c + 1)];
      const eU = grid.elevFt[Math.max(0, r - 1) * grid.cols + c];
      const eD = grid.elevFt[Math.min(grid.rows - 1, r + 1) * grid.cols + c];
      const slopeX = (eR - eL) / Math.max(300, dLatFt * 2);
      const slopeY = (eD - eU) / Math.max(300, dLatFt * 2);
      const shade = Math.max(0.58, Math.min(1.36, 1.0 - slopeX * 2.4 - slopeY * 2.4));

      // Hypsometric Garmin AXIS map palette (exact match to 02_split_pfd.png & 08_nearest.png!)
      let red: number;
      let grn: number;
      let blu: number;
      if (elev < 600) {
        const t = elev / 600;
        red = 68 + t * 24;
        grn = 104 + t * 14;
        blu = 48 + t * 10;
      } else if (elev < 2200) {
        const t = (elev - 600) / 1600;
        red = 92 + t * 52;
        grn = 118 + t * 8;
        blu = 58 + t * 14;
      } else if (elev < 5500) {
        const t = (elev - 2200) / 3300;
        red = 144 + t * 14;
        grn = 126 - t * 24;
        blu = 72 - t * 6;
      } else {
        const t = Math.min(1, (elev - 5500) / 6000);
        red = 158 + t * 44;
        grn = 102 + t * 76;
        blu = 66 + t * 102;
      }

      img.data[pIdx] = Math.round(Math.max(0, Math.min(255, red * shade)));
      img.data[pIdx + 1] = Math.round(Math.max(0, Math.min(255, grn * shade)));
      img.data[pIdx + 2] = Math.round(Math.max(0, Math.min(255, blu * shade)));
      img.data[pIdx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function mapLatLonToScreen(
  lat: number,
  lon: number,
  centerLat: number,
  centerLon: number,
  pxPerNm: number,
  rotationDeg: number,
  cx: number,
  cy: number
): { x: number; y: number } {
  const cosLat = Math.max(0.2, Math.cos(centerLat * DEG2RAD));
  const eastNm = (lon - centerLon) * 60 * cosLat;
  const northNm = (lat - centerLat) * 60;

  const rad = -rotationDeg * DEG2RAD;
  const rx = eastNm * Math.cos(rad) - northNm * Math.sin(rad);
  const ry = eastNm * Math.sin(rad) + northNm * Math.cos(rad);

  return {
    x: cx + rx * pxPerNm,
    y: cy - ry * pxPerNm,
  };
}

export function mapScreenToLatLon(
  x: number,
  y: number,
  centerLat: number,
  centerLon: number,
  pxPerNm: number,
  rotationDeg: number,
  cx: number,
  cy: number
): { lat: number; lon: number } {
  const rx = (x - cx) / pxPerNm;
  const ry = (cy - y) / pxPerNm;

  const rad = rotationDeg * DEG2RAD;
  const eastNm = rx * Math.cos(rad) - ry * Math.sin(rad);
  const northNm = rx * Math.sin(rad) + ry * Math.cos(rad);
  const cosLat = Math.max(0.2, Math.cos(centerLat * DEG2RAD));

  return {
    lat: centerLat + northNm / 60,
    lon: centerLon + eastNm / (60 * cosLat),
  };
}

/**
 * Pure HTML5 Canvas 2D Garmin AXIS Moving Map renderer (zero WebGL, 60fps!).
 * Renders shaded topographic DEM terrain, real airports, scaled runway diagrams,
 * VOR/VORTAC navaids, range ring, track vector, glide range ring, ownship icon,
 * and Radial Menu target ring.
 */
export function renderMovingMapCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AxisState,
  world: WorldSnapshot,
  topoCanvas: HTMLCanvasElement | null,
  view: MapViewParams
): RenderedMapFeature[] {
  const t = state.telemetry;
  const cx = width * 0.5;
  const cy = height * 0.5;

  const centerLat = t.latDeg + view.panOffsetLat;
  const centerLon = t.lonDeg + view.panOffsetLon;
  const rotationDeg = view.orientation === 'TRACK_UP' ? t.trackTrueDeg : 0;

  // White distance ring radius is ~38% of min(width, height)
  const ringRadiusPx = Math.min(width, height) * 0.36;
  const pxPerNm = ringRadiusPx / Math.max(0.25, view.rangeNm);

  ctx.save();
  ctx.fillStyle = '#1b2c1a';
  ctx.fillRect(0, 0, width, height);

  // =========================================================================
  // 1. SHADED TOPOGRAPHIC TERRAIN RASTER (Rotated & Scaled smoothly!)
  // =========================================================================
  if (topoCanvas && world.terrain && world.terrain.source === 'terrarium') {
    const g = world.terrain;
    const cosLat = Math.max(0.2, Math.cos(centerLat * DEG2RAD));
    const gridW = (g.lonMax - g.lonMin) * 60 * cosLat * pxPerNm;
    const gridH = (g.latMax - g.latMin) * 60 * pxPerNm;

    const gCenterLat = (g.latMin + g.latMax) * 0.5;
    const gCenterLon = (g.lonMin + g.lonMax) * 0.5;
    const gPos = mapLatLonToScreen(gCenterLat, gCenterLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);

    ctx.save();
    ctx.translate(gPos.x, gPos.y);
    ctx.rotate(-rotationDeg * DEG2RAD);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(topoCanvas, -gridW * 0.5, -gridH * 0.5, gridW, gridH);
    ctx.restore();
  }

  // Subtle lat/lon tactical grid overlay
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  const gridStepDeg = view.rangeNm <= 5 ? 0.1 : view.rangeNm <= 20 ? 0.25 : 0.5;
  const startLat = Math.floor((centerLat - 1.5) / gridStepDeg) * gridStepDeg;
  const endLat = centerLat + 1.5;
  const startLon = Math.floor((centerLon - 2.0) / gridStepDeg) * gridStepDeg;
  const endLon = centerLon + 2.0;

  for (let la = startLat; la <= endLat; la += gridStepDeg) {
    const p1 = mapLatLonToScreen(la, startLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    const p2 = mapLatLonToScreen(la, endLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
  for (let lo = startLon; lo <= endLon; lo += gridStepDeg) {
    const p1 = mapLatLonToScreen(startLat, lo, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    const p2 = mapLatLonToScreen(endLat, lo, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  const features: RenderedMapFeature[] = [];

  // =========================================================================
  // 2. NAVAIDS (VOR / VORTAC / NDB)
  // =========================================================================
  for (const nav of world.navdata.navaids) {
    const p = mapLatLonToScreen(nav.lat, nav.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    if (p.x < -30 || p.x > width + 30 || p.y < -30 || p.y > height + 30) continue;

    features.push({ kind: 'NAVAID', x: p.x, y: p.y, lat: nav.lat, lon: nav.lon, label: nav.ident, navaid: nav });

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = '#00e5ff';
    ctx.fillStyle = 'rgba(0, 40, 80, 0.8)';
    ctx.lineWidth = 1.6;
    // VOR hexagon
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * 60) * DEG2RAD;
      const hx = Math.cos(a) * 6;
      const hy = Math.sin(a) * 6;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 3;
    ctx.strokeText(nav.ident, 9, 0);
    ctx.fillStyle = '#8ef4ff';
    ctx.fillText(nav.ident, 9, 0);
    ctx.restore();
  }

  // =========================================================================
  // 3. AIRPORTS & CLOSE-ZOOM SCALED RUNWAYS (Exact Garmin AXIS Symbology!)
  // =========================================================================
  const showRunways = view.rangeNm <= 6;

  for (const apt of world.navdata.airports) {
    // Filter heliports when zoomed out to prevent visual clutter
    if (apt.type === 'heliport' && view.rangeNm > 4) continue;

    const p = mapLatLonToScreen(apt.lat, apt.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    if (p.x < -40 || p.x > width + 40 || p.y < -40 || p.y > height + 40) continue;

    features.push({ kind: 'AIRPORT', x: p.x, y: p.y, lat: apt.lat, lon: apt.lon, label: apt.ident, airport: apt });

    // Draw real scaled runways when zoomed in <= 6 NM (just like 07_fpl.png!)
    if (showRunways && apt.runways.length > 0) {
      for (const rwy of apt.runways) {
        const p1 = mapLatLonToScreen(rwy.leLat, rwy.leLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
        const p2 = mapLatLonToScreen(rwy.heLat, rwy.heLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
        const rwyW = Math.max(3, (rwy.widthFt / 6076) * pxPerNm * 2.2);

        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = rwyW + 2;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        ctx.strokeStyle = '#2c323b';
        ctx.lineWidth = rwyW;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        // Runway end numbers when very close (<= 2 NM)
        if (view.rangeNm <= 2.5 && (rwy.leIdent || rwy.heIdent)) {
          ctx.font = `700 9px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const [pt, id] of [
            [p1, rwy.leIdent],
            [p2, rwy.heIdent],
          ] as const) {
            if (!id) continue;
            ctx.fillStyle = 'rgba(20, 26, 36, 0.85)';
            ctx.fillRect(pt.x - 9, pt.y - 6, 18, 12);
            ctx.strokeStyle = '#70b5ff';
            ctx.lineWidth = 1;
            ctx.strokeRect(pt.x - 9, pt.y - 6, 18, 12);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(id, pt.x, pt.y + 0.5);
          }
        }
        ctx.restore();
      }
    }

    // Airport circle icon (Blue = Towered, Magenta = Non-Towered)
    ctx.save();
    ctx.translate(p.x, p.y);
    const col = apt.towered ? '#2986ff' : '#d633a8';
    const r = apt.type === 'heliport' ? 5.5 : apt.type === 'large' ? 8.5 : 7;

    if (apt.type === 'heliport') {
      ctx.fillStyle = '#b8288f';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 8px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', 0, 0.5);
    } else {
      // 4 outer fuel/services stubs (authentic Garmin airport icon!)
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(0, -(r + 3));
      ctx.lineTo(0, r + 3);
      ctx.moveTo(-(r + 3), 0);
      ctx.lineTo(r + 3, 0);
      ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -(r + 3));
      ctx.lineTo(0, r + 3);
      ctx.moveTo(-(r + 3), 0);
      ctx.lineTo(r + 3, 0);
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner white runway notch aligned with longest runway heading
      const rwyHdg = (apt.runways[0]?.leHeadingDeg ?? 0) - rotationDeg;
      ctx.save();
      ctx.rotate(rwyHdg * DEG2RAD);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -(r - 2));
      ctx.lineTo(0, r - 2);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp Garmin ident label with dark halo
    if (apt.type !== 'heliport' || view.rangeNm <= 5) {
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineWidth = 3.2;
      ctx.strokeText(apt.ident, 0, -r - 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(apt.ident, 0, -r - 4);
    }
    ctx.restore();
  }

  // =========================================================================
  // 4. OWNSHIP, WHITE RANGE RING, TRACK VECTOR & GLIDE RANGE RING
  // =========================================================================
  const own = mapLatLonToScreen(t.latDeg, t.lonDeg, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);

  // Cyan Glide Range Ring (computed live from AGL altitude * aircraft glide ratio!)
  if (view.showGlideRange) {
    const aglFt = Math.max(500, t.radarAltFt);
    const glideNm = (aglFt / 6076.115) * 9.0;
    const glidePx = glideNm * pxPerNm;
    if (glidePx > 14 && glidePx < Math.max(width, height) * 1.5) {
      ctx.save();
      ctx.strokeStyle = '#00ffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(own.x, own.y, glidePx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // White Garmin AXIS Distance Ring around ownship
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(own.x, own.y, ringRadiusPx, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(own.x, own.y, ringRadiusPx, 0, Math.PI * 2);
  ctx.stroke();

  // Range pill sitting on lower-left arc of distance ring (exact 02_split_pfd.png / 07_fpl.png!)
  const rngLabel = view.rangeNm >= 10 ? `${Math.round(view.rangeNm)}NM` : `${view.rangeNm.toFixed(1)}NM`;
  const pillX = own.x - ringRadiusPx * 0.72;
  const pillY = own.y + ringRadiusPx * 0.72;
  ctx.font = `700 11px ${FONT}`;
  const rw = ctx.measureText(rngLabel).width + 10;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.fillRect(pillX - rw * 0.5, pillY - 9, rw, 18);
  ctx.strokeStyle = '#555c66';
  ctx.lineWidth = 1;
  ctx.strokeRect(pillX - rw * 0.5, pillY - 9, rw, 18);
  ctx.fillStyle = '#00ffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rngLabel, pillX, pillY + 0.5);

  // Cyan Track Vector
  ctx.save();
  ctx.translate(own.x, own.y);
  ctx.rotate((t.trackTrueDeg - rotationDeg) * DEG2RAD);
  ctx.strokeStyle = '#00ffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(0, -ringRadiusPx);
  ctx.stroke();
  ctx.restore();

  // Garmin AXIS Ownship Airplane Icon
  ctx.save();
  ctx.translate(own.x, own.y);
  ctx.rotate((t.headingTrueDeg - rotationDeg) * DEG2RAD);
  ctx.fillStyle = '#e8ecf2';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(2.8, -4.5);
  ctx.lineTo(15, -2);
  ctx.lineTo(15, 2);
  ctx.lineTo(2.8, 2);
  ctx.lineTo(2.2, 10.5);
  ctx.lineTo(6.5, 13);
  ctx.lineTo(6.5, 15.5);
  ctx.lineTo(0, 13.5);
  ctx.lineTo(-6.5, 15.5);
  ctx.lineTo(-6.5, 13);
  ctx.lineTo(-2.2, 10.5);
  ctx.lineTo(-2.8, 2);
  ctx.lineTo(-15, 2);
  ctx.lineTo(-15, -2);
  ctx.lineTo(-2.8, -4.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // =========================================================================
  // 5. RADIAL MENU TARGET INFO RING (When pilot taps map / airport!)
  // =========================================================================
  if (view.selectedTarget) {
    const tp = mapLatLonToScreen(
      view.selectedTarget.lat,
      view.selectedTarget.lon,
      centerLat,
      centerLon,
      pxPerNm,
      rotationDeg,
      cx,
      cy
    );
    ctx.save();
    // Dashed white bearing line from ownship to selected target
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(own.x, own.y);
    ctx.lineTo(tp.x, tp.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glowing cyan/white Garmin Radial Menu Info Ring
    ctx.strokeStyle = '#00ffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
  return features;
}
