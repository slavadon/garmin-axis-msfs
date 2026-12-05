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
  showFuelRange?: boolean;
  showNexrad?: boolean;
  showTraffic?: boolean;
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
  kind: 'AIRPORT' | 'NAVAID' | 'POINT';
  x: number;
  y: number;
  lat: number;
  lon: number;
  label: string;
  airport?: WorldAirport;
  navaid?: WorldNavaid;
}

// ============================================================================
// Transparent Roads + Place-Name Tile Cache (served locally from @axis/bridge)
// ============================================================================
const overlayTileCache = new Map<string, HTMLImageElement | 'loading' | 'error'>();

function latLonToMercTile(lat: number, lon: number, z: number): { tx: number; ty: number } {
  const n = Math.pow(2, z);
  const clamped = Math.max(-85.05, Math.min(85.05, lat));
  const rad = clamped * DEG2RAD;
  const tx = ((lon + 180) / 360) * n;
  const ty = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

function mercTileToLatLon(tx: number, ty: number, z: number): { lat: number; lon: number } {
  const n = Math.pow(2, z);
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  return { lat: latRad / DEG2RAD, lon };
}

function requestOverlayTile(
  httpBase: string,
  kind: 'roads' | 'labels' | 'nexrad',
  z: number,
  x: number,
  y: number,
  onTileLoaded?: () => void
): HTMLImageElement | null {
  const key = `${kind}/${z}/${x}/${y}`;
  const entry = overlayTileCache.get(key);
  if (entry && entry !== 'loading' && entry !== 'error') return entry;
  if (entry === 'loading' || entry === 'error') return null;

  overlayTileCache.set(key, 'loading');
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    overlayTileCache.set(key, img);
    onTileLoaded?.();
  };
  img.onerror = () => {
    overlayTileCache.set(key, 'error');
  };
  img.src = `${httpBase}/api/tiles/${kind}/${z}/${x}/${y}.png`;
  return null;
}

/**
 * Builds an offscreen shaded-relief topographic terrain canvas from a live DEM grid
 * using Garmin AXIS's exact map palette (deep blue water, lush olive/green lowlands,
 * warm tan foothills, brown mountain peaks with NW hillshade lighting).
 */
export function buildTopoTerrainCanvas(
  grid: TerrainGridData,
  relativeAltFt?: number | null
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(grid.cols, grid.rows);
  const dLatFt = ((grid.latMax - grid.latMin) / Math.max(1, grid.rows - 1)) * 60 * 6076;
  const useRelTerrain = typeof relativeAltFt === 'number' && Number.isFinite(relativeAltFt);

  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const idx = r * grid.cols + c;
      const elev = grid.elevFt[idx];
      const pIdx = idx * 4;

      if (elev <= 0.5) {
        // Authentic Garmin AXIS aviation-chart slate-blue water (matches 11_map.png / 14_waypoint_menu.png!)
        img.data[pIdx] = 42;
        img.data[pIdx + 1] = 102;
        img.data[pIdx + 2] = 146;
        img.data[pIdx + 3] = 255;
        continue;
      }

      const eL = grid.elevFt[r * grid.cols + Math.max(0, c - 1)];
      const eR = grid.elevFt[r * grid.cols + Math.min(grid.cols - 1, c + 1)];
      const eU = grid.elevFt[Math.max(0, r - 1) * grid.cols + c];
      const eD = grid.elevFt[Math.min(grid.rows - 1, r + 1) * grid.cols + c];
      const slopeX = (eR - eL) / Math.max(240, dLatFt * 2);
      const slopeY = (eD - eU) / Math.max(240, dLatFt * 2);
      const shade = Math.max(0.58, Math.min(1.36, 1.0 - slopeX * 2.5 - slopeY * 2.5));

      let red: number;
      let grn: number;
      let blu: number;
      if (useRelTerrain) {
        // Garmin AXIS Relative Terrain (GUID-53C7D8A2): Red <= 100ft below / above acft, Yellow 100..1000ft below!
        const clearanceFt = relativeAltFt! - elev;
        if (clearanceFt <= 100) {
          red = 212;
          grn = 28;
          blu = 28;
        } else if (clearanceFt <= 1000) {
          red = 214;
          grn = 178;
          blu = 18;
        } else {
          red = 28;
          grn = 34;
          blu = 30;
        }
      } else if (elev < 600) {
        const t = elev / 600;
        red = 68 + t * 24;
        grn = 98 + t * 14;
        blu = 46 + t * 10;
      } else if (elev < 2200) {
        const t = (elev - 600) / 1600;
        red = 92 + t * 50;
        grn = 112 + t * 8;
        blu = 56 + t * 14;
      } else if (elev < 5500) {
        const t = (elev - 2200) / 3300;
        red = 142 + t * 18;
        grn = 120 - t * 22;
        blu = 70 - t * 6;
      } else {
        const t = Math.min(1, (elev - 5500) / 6000);
        red = 160 + t * 44;
        grn = 98 + t * 76;
        blu = 64 + t * 98;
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

function drawMercatorOverlayLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  httpBase: string,
  kind: 'roads' | 'labels' | 'nexrad',
  centerLat: number,
  centerLon: number,
  pxPerNm: number,
  rotationDeg: number,
  cx: number,
  cy: number,
  alpha: number,
  onTileLoaded?: () => void
): void {
  // Choose Mercator zoom matching current map scale (z = 8..13)
  const cosLat = Math.max(0.25, Math.cos(centerLat * DEG2RAD));
  const nmPerTileAtZ0 = 21600 * cosLat;
  const idealZ = Math.round(Math.log2((nmPerTileAtZ0 * pxPerNm) / 256));
  const z = Math.max(8, Math.min(13, idealZ));
  const n = Math.pow(2, z);

  // Determine bounding tile range covering screen diagonal
  const diagNm = (Math.hypot(width, height) * 0.55) / Math.max(1, pxPerNm);
  const dLat = diagNm / 60;
  const dLon = diagNm / (60 * cosLat);
  const nw = latLonToMercTile(centerLat + dLat, centerLon - dLon, z);
  const se = latLonToMercTile(centerLat - dLat, centerLon + dLon, z);

  const minX = Math.floor(nw.tx);
  const maxX = Math.floor(se.tx);
  const minY = Math.max(0, Math.floor(nw.ty));
  const maxY = Math.min(n - 1, Math.floor(se.ty));

  if ((maxX - minX + 1) * (maxY - minY + 1) > 25) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const wx = ((tx % n) + n) % n;
      const img = requestOverlayTile(httpBase, kind, z, wx, ty, onTileLoaded);
      if (!img) continue;

      const topLeftLL = mercTileToLatLon(tx, ty, z);
      const botRightLL = mercTileToLatLon(tx + 1, ty + 1, z);
      const tileW = (botRightLL.lon - topLeftLL.lon) * 60 * cosLat * pxPerNm;
      const tileH = (topLeftLL.lat - botRightLL.lat) * 60 * pxPerNm;
      const midLat = (topLeftLL.lat + botRightLL.lat) * 0.5;
      const midLon = (topLeftLL.lon + botRightLL.lon) * 0.5;
      const pos = mapLatLonToScreen(midLat, midLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);

      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(-rotationDeg * DEG2RAD);
      ctx.drawImage(img, -tileW * 0.5, -tileH * 0.5, tileW + 0.8, tileH + 0.8);
      ctx.restore();
    }
  }
  ctx.restore();
}

/**
 * Pure HTML5 Canvas 2D Garmin AXIS Aviation Moving Map renderer (zero WebGL, 60fps!).
 * Layers:
 *  1. Shaded-relief topographic DEM terrain (Garmin olive/tan/brown + deep blue water)
 *  2. Cached transparent Highways/Roads + City/Water Place-Name overlay tiles
 *  3. Real FAA Class B / C / D / E Airspace polygons + ceiling/floor altitude labels
 *  4. Real FAA 5-letter IFR Fixes / Waypoints (cyan triangles + labels)
 *  5. Real VOR / VORTAC Navaids + Airports + Close-Zoom Scaled Runways & Numbers
 *  6. White Distance Ring, Cyan Track Vector, Glide Range Ring, Ownship & Radial Menu Ring
 */
export function renderMovingMapCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AxisState,
  world: WorldSnapshot,
  topoCanvas: HTMLCanvasElement | null,
  view: MapViewParams,
  onTileLoaded?: () => void
): RenderedMapFeature[] {
  const t = state.telemetry;
  const cx = width * 0.5;
  const cy = height * 0.5;

  const centerLat = t.latDeg + view.panOffsetLat;
  const centerLon = t.lonDeg + view.panOffsetLon;
  const effectiveTrackTrue = t.groundSpeedKt >= 3 ? t.trackTrueDeg : t.headingTrueDeg;
  const rotationDeg = view.orientation === 'TRACK_UP' ? effectiveTrackTrue : 0;

  const ringRadiusPx = Math.min(width, height) * 0.295;
  const pxPerNm = ringRadiusPx / Math.max(0.25, view.rangeNm);

  ctx.save();
  ctx.fillStyle = '#1b2c1a';
  ctx.fillRect(0, 0, width, height);

  // =========================================================================
  // 1. SHADED TOPOGRAPHIC TERRAIN RASTER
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

  // =========================================================================
  // 2. REAL HIGHWAYS, ROADS & CITY/WATER PLACE NAMES (Cached Overlay Tiles!)
  // =========================================================================
  if (world.httpBase) {
    drawMercatorOverlayLayer(
      ctx,
      width,
      height,
      world.httpBase,
      'roads',
      centerLat,
      centerLon,
      pxPerNm,
      rotationDeg,
      cx,
      cy,
      0.55,
      onTileLoaded
    );
    drawMercatorOverlayLayer(
      ctx,
      width,
      height,
      world.httpBase,
      'labels',
      centerLat,
      centerLon,
      pxPerNm,
      rotationDeg,
      cx,
      cy,
      0.85,
      onTileLoaded
    );
    if (view.showNexrad) {
      drawMercatorOverlayLayer(
        ctx,
        width,
        height,
        world.httpBase,
        'nexrad',
        centerLat,
        centerLon,
        pxPerNm,
        rotationDeg,
        cx,
        cy,
        0.72,
        onTileLoaded
      );
    }
  }

  // =========================================================================
  // 3. REAL FAA AIRSPACE BOUNDARIES (Class B / C / D / E + Altitude Labels!)
  // =========================================================================
  const airspaces = world.navdata.airspaces ?? [];
  for (const asp of airspaces) {
    // Skip very broad Class E shelves when zoomed in close to keep visual clarity
    if (asp.airspaceClass === 'E' && view.rangeNm > 35) continue;

    ctx.save();
    let stroke = '#2986ff';
    let fill = 'rgba(28, 120, 255, 0.08)';
    let dash: number[] = [];
    let lineW = 2.0;

    if (asp.airspaceClass === 'B') {
      stroke = '#1e78ff';
      fill = 'rgba(20, 110, 255, 0.09)';
      lineW = 2.2;
    } else if (asp.airspaceClass === 'C') {
      stroke = '#d926a9';
      fill = 'rgba(217, 38, 169, 0.09)';
      lineW = 2.1;
    } else if (asp.airspaceClass === 'D') {
      stroke = '#38a2ff';
      fill = 'rgba(56, 162, 255, 0.07)';
      dash = [7, 5];
      lineW = 1.9;
    } else {
      stroke = '#d633a8';
      fill = 'rgba(214, 51, 168, 0.04)';
      dash = [5, 5];
      lineW = 1.5;
    }

    ctx.strokeStyle = stroke;
    ctx.fillStyle = fill;
    ctx.lineWidth = lineW;
    ctx.setLineDash(dash);

    let drewAny = false;
    for (const ring of asp.rings) {
      if (ring.length < 3) continue;
      ctx.beginPath();
      for (let i = 0; i < ring.length; i++) {
        const [lon, lat] = ring[i];
        const pt = mapLatLonToScreen(lat, lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drewAny = true;
    }
    ctx.setLineDash([]);

    // Draw aviation altitude fraction (e.g. 100 / 30 for Class B/C, or [25] dashed box for Class D SFC!)
    if (drewAny && (asp.airspaceClass === 'B' || asp.airspaceClass === 'C' || asp.airspaceClass === 'D')) {
      const cp = mapLatLonToScreen(asp.centerLat, asp.centerLon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      if (cp.x > 20 && cp.x < width - 20 && cp.y > 20 && cp.y < height - 20) {
        const upStr = String(Math.round(asp.upperFt / 100));
        const loStr = asp.lowerFt <= 0 ? 'SFC' : String(Math.round(asp.lowerFt / 100));
        const col = asp.airspaceClass === 'C' ? '#ff7ce0' : '#70c4ff';
        ctx.font = `700 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (asp.airspaceClass === 'D' && asp.lowerFt <= 0) {
          // Authentic FAA/Garmin Class D dashed-bracket ceiling tag (e.g. [25])
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 3;
          ctx.strokeText(upStr, cp.x, cp.y);
          ctx.fillStyle = col;
          ctx.fillText(upStr, cp.x, cp.y);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(cp.x - 12, cp.y - 9, 24, 18);
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 3;
          ctx.strokeText(upStr, cp.x, cp.y - 6.5);
          ctx.fillStyle = col;
          ctx.fillText(upStr, cp.x, cp.y - 6.5);
          ctx.beginPath();
          ctx.moveTo(cp.x - 10, cp.y);
          ctx.lineTo(cp.x + 10, cp.y);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 3;
          ctx.strokeText(loStr, cp.x, cp.y + 7);
          ctx.fillText(loStr, cp.x, cp.y + 7);
        }
      }
    }
    ctx.restore();
  }

  // =========================================================================
  // Screen-space collision box list so labels NEVER pile up on compact or wide-range maps
  const isCompact = height < 260;
  const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const tryPlaceBox = (x: number, y: number, w: number, h: number): boolean => {
    const x1 = x - w * 0.5;
    const y1 = y - h * 0.5;
    const x2 = x + w * 0.5;
    const y2 = y + h * 0.5;
    for (const b of placedBoxes) {
      if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) return false;
    }
    placedBoxes.push({ x1, y1, x2, y2 });
    return true;
  };

  // Reserve active FPL waypoint screen boxes first so route labels ALWAYS win priority
  const activeFplIdents = new Set<string>();
  if (state.flightPlan && state.flightPlan.waypoints.length > 0) {
    for (const wp of state.flightPlan.waypoints) {
      activeFplIdents.add(wp.ident);
      const p = mapLatLonToScreen(wp.lat, wp.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      if (p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) {
        placedBoxes.push({ x1: p.x - 24, y1: p.y - 22, x2: p.x + 24, y2: p.y + 8 });
      }
    }
  }

  const features: RenderedMapFeature[] = [];

  // =========================================================================
  // 4. AIRPORTS & CLOSE-ZOOM SCALED RUNWAYS (Towered/Large prioritized!)
  // =========================================================================
  const showRunways = view.rangeNm <= 6;
  const sortedAirports = [...world.navdata.airports].sort((a, b) => {
    const score = (x: typeof a) =>
      (activeFplIdents.has(x.ident) ? 100 : 0) +
      (x.type === 'large' ? 40 : x.type === 'medium' ? 25 : x.towered ? 20 : x.type === 'heliport' ? -10 : 5);
    return score(b) - score(a);
  });

  for (const apt of sortedAirports) {
    if (apt.type === 'heliport' && (view.rangeNm > 4 || isCompact)) continue;
    if (isCompact && view.rangeNm >= 10 && !apt.towered && apt.type === 'small' && !activeFplIdents.has(apt.ident)) {
      continue;
    }

    const p = mapLatLonToScreen(apt.lat, apt.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    if (p.x < -40 || p.x > width + 40 || p.y < -40 || p.y > height + 40) continue;

    features.push({ kind: 'AIRPORT', x: p.x, y: p.y, lat: apt.lat, lon: apt.lon, label: apt.ident, airport: apt });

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

        if (view.rangeNm <= 2.5 && (rwy.leIdent || rwy.heIdent)) {
          ctx.font = `700 9px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const [pt, id] of [
            [p1, rwy.leIdent],
            [p2, rwy.heIdent],
          ] as const) {
            if (!id) continue;
            ctx.fillStyle = 'rgba(18, 24, 34, 0.88)';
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

    const r = apt.type === 'heliport' ? 5.5 : apt.type === 'large' ? 8.5 : 7;
    const isRouteWpt = activeFplIdents.has(apt.ident);
    const labelAllowed =
      !isRouteWpt && (apt.type !== 'heliport' || view.rangeNm <= 2.5) && tryPlaceBox(p.x, p.y - r - 9, 44, 15);

    // Skip drawing tiny unlabeled background airports if screen is already dense on compact view
    if (!labelAllowed && !isRouteWpt && isCompact && !apt.towered) continue;

    ctx.save();
    ctx.translate(p.x, p.y);
    const col = apt.towered ? '#2986ff' : '#d633a8';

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

    if (labelAllowed) {
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.lineWidth = 3.4;
      ctx.strokeText(apt.ident, 0, -r - 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(apt.ident, 0, -r - 4);
    }
    ctx.restore();
  }

  // =========================================================================
  // 5. VOR / VORTAC / NDB NAVAIDS
  // =========================================================================
  for (const nav of world.navdata.navaids) {
    const p = mapLatLonToScreen(nav.lat, nav.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    if (p.x < -30 || p.x > width + 30 || p.y < -30 || p.y > height + 30) continue;

    features.push({ kind: 'NAVAID', x: p.x, y: p.y, lat: nav.lat, lon: nav.lon, label: nav.ident, navaid: nav });

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = '#00e5ff';
    ctx.fillStyle = 'rgba(0, 40, 80, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * 60 * DEG2RAD;
      const hx = Math.cos(a) * 6.5;
      const hy = Math.sin(a) * 6.5;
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

    if (!activeFplIdents.has(nav.ident) && tryPlaceBox(p.x + 22, p.y, 34, 14)) {
      ctx.font = `700 10.5px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeText(nav.ident, 9, 0);
      ctx.fillStyle = '#8ef4ff';
      ctx.fillText(nav.ident, 9, 0);
    }
    ctx.restore();
  }

  // =========================================================================
  // 6. REAL FAA 5-LETTER IFR WAYPOINTS / FIXES (Collision-Decluttered!)
  // =========================================================================
  const fixes = world.navdata.fixes ?? [];
  if (view.rangeNm <= (isCompact ? 8 : 20)) {
    const maxFixes = isCompact ? 8 : view.rangeNm <= 5 ? 36 : 18;
    let drawnFixes = 0;
    for (const fix of fixes) {
      if (drawnFixes >= maxFixes) break;
      const p = mapLatLonToScreen(fix.lat, fix.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      if (p.x < 18 || p.x > width - 18 || p.y < 18 || p.y > height - 18) continue;
      if (!tryPlaceBox(p.x, p.y - 9, 44, 16)) continue;
      drawnFixes++;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = '#00e5ff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, -4.5);
      ctx.lineTo(4.2, 3.5);
      ctx.lineTo(-4.2, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 9.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineWidth = 2.8;
      ctx.strokeText(fix.ident, 0, -6);
      ctx.fillStyle = '#d4f8ff';
      ctx.fillText(fix.ident, 0, -6);
      ctx.restore();
    }
  }

  // =========================================================================
  // 6A. PILOT-CREATED USER WAYPOINTS (axis_user_wpts_v1 — cyan square/pin!)
  // =========================================================================
  try {
    const rawUsr = typeof window !== 'undefined' ? window.localStorage?.getItem('axis_user_wpts_v1') : null;
    if (rawUsr) {
      const usrList = JSON.parse(rawUsr) as Array<{ ident: string; lat: number; lon: number; elevFt?: number }>;
      for (const uw of usrList.slice(0, 20)) {
        const p = mapLatLonToScreen(uw.lat, uw.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
        if (p.x < 12 || p.x > width - 12 || p.y < 12 || p.y > height - 12) continue;
        features.push({ kind: 'POINT', x: p.x, y: p.y, lat: uw.lat, lon: uw.lon, label: uw.ident });
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = '#00b4ff';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.fillRect(-4.5, -4.5, 9, 9);
        ctx.strokeRect(-4.5, -4.5, 9, 9);
        ctx.font = `700 10.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
        ctx.lineWidth = 3;
        ctx.strokeText(uw.ident, 0, -7);
        ctx.fillStyle = '#7de6ff';
        ctx.fillText(uw.ident, 0, -7);
        ctx.restore();
      }
    }
  } catch {
    // ignore storage errors
  }

  // =========================================================================
  // 6B. ACTIVE FLIGHT PLAN ROUTE & WAYPOINTS (Magenta Active Leg + White Legs!)
  // =========================================================================
  const fpl = state.flightPlan;
  if (fpl && fpl.waypoints.length > 0 && fpl.activeLegIndex >= 0) {
    ctx.save();
    const wpts = fpl.waypoints;
    const actIdx = fpl.activeLegIndex;

    // Draw upcoming white legs first
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = Math.max(1, actIdx + 1); i < wpts.length; i++) {
      const a = mapLatLonToScreen(wpts[i - 1].lat, wpts[i - 1].lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      const b = mapLatLonToScreen(wpts[i].lat, wpts[i].lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Draw active leg in bold Garmin Magenta (#ff2df7) with dark outline
    const toWp = wpts[actIdx];
    const fromLL =
      fpl.isDirectTo && fpl.directToOrigin
        ? fpl.directToOrigin
        : actIdx > 0
          ? { lat: wpts[actIdx - 1].lat, lon: wpts[actIdx - 1].lon }
          : { lat: t.latDeg, lon: t.lonDeg };
    const pFrom = mapLatLonToScreen(fromLL.lat, fromLL.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
    const pTo = mapLatLonToScreen(toWp.lat, toWp.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(pFrom.x, pFrom.y);
    ctx.lineTo(pTo.x, pTo.y);
    ctx.stroke();

    ctx.strokeStyle = '#ff2df7';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(pFrom.x, pFrom.y);
    ctx.lineTo(pTo.x, pTo.y);
    ctx.stroke();

    // Draw flight plan waypoint markers + labels (suppress duplicate generic 'HOLD' label overlapping its hold fix!)
    for (let i = 0; i < wpts.length; i++) {
      const w = wpts[i];
      const isGenericHold = w.ident.toUpperCase() === 'HOLD';
      const prev = i > 0 ? wpts[i - 1] : null;
      const overlapsPrevFix =
        isGenericHold &&
        prev !== null &&
        Math.abs(w.lat - prev.lat) < 0.004 &&
        Math.abs(w.lon - prev.lon) < 0.004;
      if (overlapsPrevFix) continue;
      const displayIdent =
        isGenericHold && fpl.hold && fpl.hold.ident && fpl.hold.ident.toUpperCase() !== 'HOLD'
          ? fpl.hold.ident
          : w.ident;
      const p = mapLatLonToScreen(w.lat, w.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      const isAct = i === actIdx || (i + 1 === actIdx && wpts[i + 1]?.ident.toUpperCase() === 'HOLD');
      ctx.fillStyle = isAct ? '#ff2df7' : '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 6);
      ctx.lineTo(p.x + 6, p.y);
      ctx.lineTo(p.x, p.y + 6);
      ctx.lineTo(p.x - 6, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 3.4;
      ctx.strokeText(displayIdent, p.x + 9, p.y);
      ctx.fillStyle = isAct ? '#ff7aff' : '#ffffff';
      ctx.fillText(displayIdent, p.x + 9, p.y);
    }

    // 6C. HOLDING PATTERN RACETRACK (Magenta when active!)
    if (fpl.hold) {
      const h = fpl.hold;
      const fixPt = mapLatLonToScreen(h.lat, h.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      const legPx = Math.max(22, h.legDistNm * pxPerNm);
      const turnRadiusPx = Math.max(9, Math.min(28, legPx * 0.34));
      // Inbound course rotated to screen coordinates (0 deg = UP / -Y)
      const inRad = (h.inboundCourseDeg - rotationDeg) * DEG2RAD;
      const sideSign = h.turnDirection === 'R' ? 1 : -1;

      ctx.save();
      ctx.translate(fixPt.x, fixPt.y);
      ctx.rotate(inRad);
      // In rotated frame: inbound leg flies UP (-Y) into origin (0,0) from (0, +legPx)
      // Right turn (sideSign = +1) arcs clockwise around (+turnRadiusPx, 0) to (+2*r, 0),
      // outbound leg flies DOWN (+Y) from (+2*r, 0) to (+2*r, +legPx),
      // then arcs around (+r, +legPx) back to (0, +legPx).
      const cxTurn = sideSign * turnRadiusPx;
      const outX = sideSign * 2 * turnRadiusPx;

      const strokeRacetrack = (style: string, widthPx: number) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = widthPx;
        ctx.beginPath();
        // Inbound leg to fix
        ctx.moveTo(0, legPx);
        ctx.lineTo(0, 0);
        // Fix turn
        if (sideSign > 0) {
          ctx.arc(cxTurn, 0, turnRadiusPx, Math.PI, 0, false);
        } else {
          ctx.arc(cxTurn, 0, turnRadiusPx, 0, Math.PI, true);
        }
        // Outbound leg
        ctx.lineTo(outX, legPx);
        // Inbound turn
        if (sideSign > 0) {
          ctx.arc(cxTurn, legPx, turnRadiusPx, 0, Math.PI, false);
        } else {
          ctx.arc(cxTurn, legPx, turnRadiusPx, Math.PI, 0, true);
        }
        ctx.closePath();
        ctx.stroke();
      };

      strokeRacetrack('#000000', 4.6);
      strokeRacetrack(h.active ? '#ff2df7' : '#ffffff', 2.4);

      // Inbound course arrow mid-leg
      ctx.fillStyle = h.active ? '#ff2df7' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, legPx * 0.45 - 5);
      ctx.lineTo(4.5, legPx * 0.45 + 4);
      ctx.lineTo(-4.5, legPx * 0.45 + 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Hold badge near fix
      ctx.font = `700 9.5px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 3;
      const holdTxt = `HOLD ${h.turnDirection} ${String(Math.round(h.inboundCourseDeg)).padStart(3, '0')}° · ${h.entryType}`;
      ctx.strokeText(holdTxt, fixPt.x + 10, fixPt.y + 8);
      ctx.fillStyle = '#ff8cff';
      ctx.fillText(holdTxt, fixPt.x + 10, fixPt.y + 8);
    }

    ctx.restore();
  }

  // =========================================================================
  // 6D. LIVE ADS-B TRAFFIC & TARGETTREND VELOCITY VECTORS
  // =========================================================================
  if (view.showTraffic && world.traffic && world.traffic.length > 0) {
    ctx.save();
    for (const tf of world.traffic) {
      const p = mapLatLonToScreen(tf.lat, tf.lon, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);
      if (p.x < 10 || p.x > width - 10 || p.y < 10 || p.y > height - 10) continue;

      const isTa = tf.threat === 'TA';
      const isProx = tf.threat === 'PROXIMITY';
      const col = isTa ? '#ffd000' : '#00e5ff';

      // 60-second TargetTrend projection line
      const dist1MinNm = Math.max(0.2, tf.gsKt / 60);
      const vecLenPx = Math.min(48, Math.max(10, dist1MinNm * pxPerNm));
      const trkRad = (tf.trackDeg - rotationDeg) * DEG2RAD;
      ctx.strokeStyle = isTa ? 'rgba(255, 208, 0, 0.85)' : 'rgba(0, 229, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.sin(trkRad) * vecLenPx, p.y - Math.cos(trkRad) * vecLenPx);
      ctx.stroke();

      // Directional ADS-B chevron / TA circle
      ctx.save();
      ctx.translate(p.x, p.y);
      if (isTa) {
        ctx.fillStyle = '#ffd000';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.rotate(trkRad);
        ctx.fillStyle = isProx ? '#00e5ff' : 'rgba(0, 24, 42, 0.85)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5.5, 5.5);
        ctx.lineTo(0, 2.5);
        ctx.lineTo(-5.5, 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Relative altitude tag (+05 ↓ / -03 ↑)
      const sign = tf.relAltHundreds >= 0 ? '+' : '-';
      const absH = String(Math.abs(tf.relAltHundreds)).padStart(2, '0');
      const arrow = tf.vsFpm > 250 ? '↑' : tf.vsFpm < -250 ? '↓' : '';
      const altTxt = `${sign}${absH}${arrow}`;
      ctx.font = `700 9.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 3;
      ctx.strokeText(altTxt, p.x, p.y - 9);
      ctx.fillStyle = col;
      ctx.fillText(altTxt, p.x, p.y - 9);
    }
    ctx.restore();
  }

  // =========================================================================
  // 7. OWNSHIP, WHITE RANGE RING, TRACK VECTOR & GLIDE RANGE RING
  // =========================================================================
  const own = mapLatLonToScreen(t.latDeg, t.lonDeg, centerLat, centerLon, pxPerNm, rotationDeg, cx, cy);

  // Authentic Garmin AXIS Fuel Range Rings (45-min Reserve solid green + Max Zero-Fuel dashed amber!)
  if (view.showFuelRange && t.engine.fuelFlowGph >= 1.5 && t.groundSpeedKt >= 25) {
    const fuelRemGal = Math.max(0, t.engine.fuelLeftGal + t.engine.fuelRightGal);
    const resFuelGal = Math.max(0, fuelRemGal - t.engine.fuelFlowGph * 0.75);
    const resNm = (resFuelGal / t.engine.fuelFlowGph) * t.groundSpeedKt;
    const maxNm = (fuelRemGal / t.engine.fuelFlowGph) * t.groundSpeedKt;
    const resPx = resNm * pxPerNm;
    const maxPx = maxNm * pxPerNm;
    const maxVis = Math.max(width, height) * 1.6;
    ctx.save();
    if (resPx > 14 && resPx < maxVis) {
      ctx.strokeStyle = '#24e05a';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(own.x, own.y, resPx, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (maxPx > 18 && maxPx < maxVis) {
      ctx.strokeStyle = '#ffbe00';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(own.x, own.y, maxPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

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

  const rngNum = view.rangeNm >= 10 ? `${Math.round(view.rangeNm)}` : `${view.rangeNm.toFixed(1)}`;
  const pillX = own.x - ringRadiusPx * 0.72;
  const pillY = own.y + ringRadiusPx * 0.72;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `600 15px ${FONT}`;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
  ctx.lineWidth = 4;
  ctx.strokeText(rngNum, pillX + 2, pillY);
  ctx.fillStyle = '#00f5ff';
  ctx.fillText(rngNum, pillX + 2, pillY);
  ctx.textAlign = 'left';
  ctx.font = `600 10px ${FONT}`;
  ctx.strokeText('NM', pillX + 3, pillY + 2);
  ctx.fillText('NM', pillX + 3, pillY + 2);

  // Draw cyan Track Vector only when moving (GS >= 3 KT); suppresses MSFS stale sideways track when parked!
  if (t.groundSpeedKt >= 3) {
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
  }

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
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(own.x, own.y);
    ctx.lineTo(tp.x, tp.y);
    ctx.stroke();
    ctx.setLineDash([]);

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
