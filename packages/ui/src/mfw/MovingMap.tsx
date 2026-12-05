import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, WorldAirport, WorldNavaid } from '@axis/protocol';
import { sampleTerrainElevFt, type WorldSnapshot } from '../world/worldDataStore.js';
import {
  buildTopoTerrainCanvas,
  mapScreenToLatLon,
  renderMovingMapCanvas,
  type MapOrientation,
  type RenderedMapFeature,
} from './MapCanvas.js';
import { renderVsdCanvas } from './VsdCanvas.js';

export interface MovingMapProps {
  state: AxisState;
  world: WorldSnapshot;
  onCommand: (cmd: DisplayCommand) => void;
  onRangeChange?: (rangeNm: number) => void;
  initialRangeNm?: number;
  compact?: boolean;
  compactHeight?: string;
  showGlideRange?: boolean;
  highlightTarget?: {
    kind: 'AIRPORT' | 'NAVAID' | 'POINT';
    lat: number;
    lon: number;
    label: string;
    airport?: WorldAirport;
    navaid?: WorldNavaid;
  } | null;
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
}

const ZOOM_STEPS = [0.5, 1.0, 2.0, 4.0, 8.0, 15, 30, 60];

interface SelectedTarget {
  kind: 'AIRPORT' | 'NAVAID' | 'POINT';
  lat: number;
  lon: number;
  label: string;
  elevFt: number;
  brgDeg: number;
  distNm: number;
  screenX: number;
  screenY: number;
  viewW: number;
  viewH: number;
  airport?: WorldAirport;
  navaid?: WorldNavaid;
}

function polarPt(cx: number, cy: number, r: number, degFromTop: number) {
  const rad = ((degFromTop - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function wedgePath(cx: number, cy: number, rIn: number, rOut: number, startDeg: number, endDeg: number): string {
  const p1 = polarPt(cx, cy, rOut, startDeg);
  const p2 = polarPt(cx, cy, rOut, endDeg);
  const p3 = polarPt(cx, cy, rIn, endDeg);
  const p4 = polarPt(cx, cy, rIn, startDeg);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${rOut} ${rOut} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} A ${rIn} ${rIn} 0 ${large} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)} Z`;
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number, sweep = 1): string {
  const p1 = polarPt(cx, cy, r, startDeg);
  const p2 = polarPt(cx, cy, r, endDeg);
  const span = Math.abs(endDeg - startDeg);
  const large = span > 180 ? 1 : 0;
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

function calcBrgDist(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * 60;
  const dLon = (lon2 - lon1) * 60 * Math.cos(((lat1 + lat2) * 0.5) * rad);
  const distNm = Math.hypot(dLat, dLon);
  const brgDeg = ((Math.atan2(dLon, dLat) / rad) % 360 + 360) % 360;
  return { brgDeg: Math.round(brgDeg), distNm };
}

export function MovingMap({
  state,
  world,
  onCommand,
  onRangeChange,
  initialRangeNm = 8.0,
  compact = false,
  compactHeight,
  showGlideRange = false,
  highlightTarget = null,
  externalMenuOpen = false,
  onExternalMenuClose,
}: MovingMapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const vsdCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const featuresRef = useRef<RenderedMapFeature[]>([]);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origLat: number;
    origLon: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origLat: 0, origLon: 0 });

  const [zoomIdx, setZoomIdx] = useState<number>(() => {
    const idx = ZOOM_STEPS.findIndex((z) => z >= initialRangeNm);
    return idx >= 0 ? idx : 4;
  });
  const [orientation, setOrientation] = useState<MapOrientation>('NORTH_UP');
  const [autoNorthUp, setAutoNorthUp] = useState<boolean>(true);
  const [panOffset, setPanOffset] = useState<{ lat: number; lon: number }>({ lat: 0, lon: 0 });
  const [selected, setSelected] = useState<SelectedTarget | null>(null);
  const [radialSubSheet, setRadialSubSheet] = useState<'NONE' | 'INFO' | 'AIRSPACE'>('NONE');
  const [hoverWedge, setHoverWedge] = useState<string | null>(null);
  const [tileTick, setTileTick] = useState<number>(0);
  const [sizeTick, setSizeTick] = useState<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bump = () => setSizeTick((n) => n + 1);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(bump);
      ro.observe(canvas);
    }
    window.addEventListener('resize', bump);
    const raf = requestAnimationFrame(bump);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', bump);
      ro?.disconnect();
    };
  }, []);
  const [showNexrad, setShowNexrad] = useState<boolean>(false);
  const [showFuelRange, setShowFuelRange] = useState<boolean>(true);
  const [showTraffic, setShowTraffic] = useState<boolean>(true);
  const [basemap, setBasemap] = useState<'Topo' | 'Rel Terrain' | 'Dark'>('Topo');
  const [localMenuOpen, setLocalMenuOpen] = useState<boolean>(false);
  const [legendOpen, setLegendOpen] = useState<boolean>(false);
  const [vsdOpen, setVsdOpen] = useState<boolean>(() => {
    if (compact) return false;
    try {
      return new URLSearchParams(window.location.search).get('vsd') === '1';
    } catch {
      return false;
    }
  });
  const mapMenuOpen = !compact && (localMenuOpen || externalMenuOpen);
  const closeMapMenu = () => {
    setLocalMenuOpen(false);
    setLegendOpen(false);
    onExternalMenuClose?.();
  };

  const rangeNm = ZOOM_STEPS[zoomIdx];
  const effectiveOrientation: MapOrientation =
    orientation === 'TRACK_UP' && autoNorthUp && rangeNm >= 30 ? 'NORTH_UP' : orientation;

  useEffect(() => {
    onRangeChange?.(rangeNm);
  }, [rangeNm, onRangeChange]);

  // Rebuild shaded topographic (or Relative Terrain TAWS) raster only when DEM or quantized 200-ft altitude changes
  const relAltBucketFt = basemap === 'Rel Terrain' ? Math.round(state.telemetry.indicatedAltFt / 200) * 200 : null;
  const topoCanvas = useMemo(() => {
    if (!world.terrain || world.terrain.source !== 'terrarium') return null;
    return buildTopoTerrainCanvas(world.terrain, relAltBucketFt);
  }, [world.terrain, relAltBucketFt]);

  // Render Moving Map canvas whenever telemetry, terrain, navdata, pan, or zoom updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const tw = Math.max(1, Math.floor(rect.width * dpr));
    const th = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    featuresRef.current = renderMovingMapCanvas(
      ctx,
      rect.width,
      rect.height,
      state,
      world,
      basemap === 'Dark' ? null : topoCanvas,
      {
        rangeNm,
        orientation: effectiveOrientation,
        panOffsetLat: panOffset.lat,
        panOffsetLon: panOffset.lon,
        showGlideRange,
        showFuelRange: !compact && showFuelRange,
        showNexrad,
        showTraffic,
        selectedTarget: selected ?? highlightTarget,
      },
      () => setTileTick((n) => n + 1)
    );
    ctx.restore();
  }, [state, world, topoCanvas, basemap, rangeNm, effectiveOrientation, panOffset, showGlideRange, showFuelRange, showNexrad, showTraffic, selected, highlightTarget, tileTick, sizeTick, vsdOpen]);

  // Render Vertical Situation Display (VSD) when split drawer is open
  useEffect(() => {
    if (!vsdOpen || compact) return;
    const canvas = vsdCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const tw = Math.max(1, Math.floor(rect.width * dpr));
    const th = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    renderVsdCanvas(ctx, rect.width, rect.height, state, world, rangeNm);
    ctx.restore();
  }, [vsdOpen, compact, state, world, rangeNm, sizeTick]);

  const stepZoom = (delta: number) => {
    setZoomIdx((prev) => Math.max(0, Math.min(ZOOM_STEPS.length - 1, prev + delta)));
  };

  const handlePointerDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origLat: panOffset.lat,
      origLon: panOffset.lon,
    };
  };

  const handlePointerMove = (e: PointerEvent) => {
    const d = dragRef.current;
    if (!d.active || !canvasRef.current) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 5) d.moved = true;
    if (!d.moved) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const ringRadiusPx = Math.min(rect.width, rect.height) * 0.295;
    const pxPerNm = ringRadiusPx / Math.max(0.25, rangeNm);
    const effTrk = state.telemetry.groundSpeedKt >= 3 ? state.telemetry.trackTrueDeg : state.telemetry.headingTrueDeg;
    const rotRad = (effectiveOrientation === 'TRACK_UP' ? effTrk : 0) * (Math.PI / 180);

    const rx = -dx / pxPerNm;
    const ry = dy / pxPerNm;
    const dEastNm = rx * Math.cos(rotRad) - ry * Math.sin(rotRad);
    const dNorthNm = rx * Math.sin(rotRad) + ry * Math.cos(rotRad);
    const cosLat = Math.max(0.2, Math.cos(state.telemetry.latDeg * (Math.PI / 180)));

    setPanOffset({
      lat: d.origLat + dNorthNm / 60,
      lon: d.origLon + dEastNm / (60 * cosLat),
    });
  };

  const handlePointerUp = (e: PointerEvent) => {
    const d = dragRef.current;
    dragRef.current.active = false;
    if (d.moved || !canvasRef.current) return;

    // Tap -> Open Garmin AXIS Radial Menu on closest airport/navaid or tapped lat/lon!
    const rect = canvasRef.current.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    let best: RenderedMapFeature | null = null;
    let bestDistPx = 26;
    for (const f of featuresRef.current) {
      const dist = Math.hypot(f.x - lx, f.y - ly);
      if (dist < bestDistPx) {
        bestDistPx = dist;
        best = f;
      }
    }

    const acLat = state.telemetry.latDeg;
    const acLon = state.telemetry.lonDeg;
    if (best) {
      const { brgDeg, distNm } = calcBrgDist(acLat, acLon, best.lat, best.lon);
      setRadialSubSheet('NONE');
      setSelected({
        kind: best.kind,
        lat: best.lat,
        lon: best.lon,
        label: best.airport ? `${best.airport.ident} · ${best.airport.name}` : best.label,
        elevFt: best.airport?.elevFt ?? Math.round(sampleTerrainElevFt(world.terrain, best.lat, best.lon)),
        brgDeg,
        distNm,
        screenX: best.x,
        screenY: best.y,
        viewW: rect.width,
        viewH: rect.height,
        airport: best.airport,
        navaid: best.navaid,
      });
    } else {
      const ringRadiusPx = Math.min(rect.width, rect.height) * 0.295;
      const pxPerNm = ringRadiusPx / Math.max(0.25, rangeNm);
      const effTrk = state.telemetry.groundSpeedKt >= 3 ? state.telemetry.trackTrueDeg : state.telemetry.headingTrueDeg;
      const rotDeg = effectiveOrientation === 'TRACK_UP' ? effTrk : 0;
      const pos = mapScreenToLatLon(
        lx,
        ly,
        acLat + panOffset.lat,
        acLon + panOffset.lon,
        pxPerNm,
        rotDeg,
        rect.width * 0.5,
        rect.height * 0.5
      );
      const { brgDeg, distNm } = calcBrgDist(acLat, acLon, pos.lat, pos.lon);
      setRadialSubSheet('NONE');
      setSelected({
        kind: 'POINT',
        lat: pos.lat,
        lon: pos.lon,
        label: `${pos.lat.toFixed(3)}°, ${pos.lon.toFixed(3)}°`,
        elevFt: Math.round(sampleTerrainElevFt(world.terrain, pos.lat, pos.lon)),
        brgDeg,
        distNm,
        screenX: lx,
        screenY: ly,
        viewW: rect.width,
        viewH: rect.height,
      });
    }
  };

  const isPanned = Math.abs(panOffset.lat) > 0.0002 || Math.abs(panOffset.lon) > 0.0002;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '5px',
        flex: compact && compactHeight !== '100%' ? undefined : 1,
        height: compact ? (compactHeight ?? '195px') : '100%',
        minHeight: compact ? (compactHeight === '100%' ? 0 : (compactHeight ?? '195px')) : '220px',
      }}
    >
    <div
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        borderRadius: '8px',
        overflow: 'hidden',
        border: '1px solid #2b323b',
        background: '#162417',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab' }}
        onWheel={(e) => {
          e.preventDefault();
          stepZoom(e.deltaY > 0 ? 1 : -1);
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />

      {/* Top-Left North-Up / Track-Up Compass Indicator (Exact 11_map.png!) */}
      <button
        type="button"
        onClick={() => setOrientation((o) => (o === 'NORTH_UP' ? 'TRACK_UP' : 'NORTH_UP'))}
        style={{
          position: 'absolute',
          top: '6px',
          left: '8px',
          background: 'transparent',
          border: 'none',
          padding: '2px',
          color: '#ffffff',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1px',
          fontSize: '12px',
          fontWeight: 500,
          textShadow: '0 1px 3px #000, 0 0 4px #000',
          cursor: 'pointer',
        }}
        title="Toggle North Up / Track Up"
      >
        <svg width="20" height="22" viewBox="0 0 26 28">
          <polygon points="13,1 24,25 13,20 2,25" fill="#ffffff" stroke="#000000" stroke-width="2" />
          <text x="13" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="#000000">
            N
          </text>
        </svg>
        <span>{effectiveOrientation === 'NORTH_UP' ? 'North' : 'Trk Up'}</span>
      </button>

      {/* Bottom-Left Cursor / Recenter Button (Exact 11_map.png dark square!) */}
      {!compact && (
        <button
          type="button"
          onClick={() => {
            if (isPanned) setPanOffset({ lat: 0, lon: 0 });
            else setLocalMenuOpen(true);
          }}
          style={{
            position: 'absolute',
            left: '8px',
            bottom: '8px',
            width: '34px',
            height: '34px',
            background: 'rgba(18, 22, 28, 0.82)',
            border: isPanned ? '1.5px solid #00ffff' : '1px solid #48505a',
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: 0,
          }}
          title={isPanned ? 'Recenter on Aircraft' : 'Map Menu'}
        >
          <svg width="18" height="18" viewBox="0 0 24 24">
            <polygon points="3,11 21,3 13,21 11,13" fill="none" stroke={isPanned ? '#00ffff' : '#cfd6e0'} stroke-width="1.9" stroke-linejoin="round" />
          </svg>
        </button>
      )}

      {/* Subtle Top-Right Zoom +/- & Map Menu Trigger */}
      <div
        style={{
          position: 'absolute',
          top: '8px',
          right: '8px',
          display: 'flex',
          gap: '4px',
        }}
      >
        <button
          type="button"
          class="axis-pill-btn"
          style={{ width: '28px', height: '26px', padding: 0, fontSize: '16px', background: 'rgba(20,22,26,0.72)' }}
          onClick={() => stepZoom(-1)}
          title="Zoom In"
        >
          +
        </button>
        <button
          type="button"
          class="axis-pill-btn"
          style={{ width: '28px', height: '26px', padding: 0, fontSize: '16px', background: 'rgba(20,22,26,0.72)' }}
          onClick={() => stepZoom(1)}
          title="Zoom Out"
        >
          −
        </button>
        {!compact && (
          <button
            type="button"
            class="axis-pill-btn"
            style={{ width: '28px', height: '26px', padding: 0, fontSize: '15px', background: 'rgba(20,22,26,0.72)' }}
            onClick={() => setLocalMenuOpen(true)}
            title="Map Menu"
          >
            ≡
          </button>
        )}
      </div>

      {/* Authentic Garmin AXIS Concentric SVG Map Radial Menu (Inside position:relative map viewport so it anchors DEAD-ON the tapped point!) */}
      {selected && (() => {
        const wheelSize = 188;
        const half = wheelSize * 0.5;
        const rCenter = 25;
        const rInfo = 45;
        const rOuter = 88;
        const maxBottom = Math.max(half + 10, selected.viewH - half - 8);
        const wx = Math.max(half + 8, Math.min(selected.viewW - half - 8, selected.screenX));
        const wy = Math.max(half + 26, Math.min(maxBottom, selected.screenY));
        const wptPayload = {
          ident: selected.airport?.ident ?? selected.navaid?.ident ?? 'USR',
          name: selected.airport?.name ?? selected.navaid?.name ?? selected.label,
          kind: (selected.kind === 'AIRPORT' ? 'AIRPORT' : selected.kind === 'NAVAID' ? 'NAVAID' : 'USER') as
            | 'AIRPORT'
            | 'NAVAID'
            | 'USER',
          lat: selected.lat,
          lon: selected.lon,
          elevFt: selected.elevFt,
        };
        const hitAirspaces = (world.navdata?.airspaces ?? []).filter((asp) => {
          const cosLat = Math.max(0.2, Math.cos((selected.lat * Math.PI) / 180));
          const approxNm = Math.hypot((asp.centerLat - selected.lat) * 60, (asp.centerLon - selected.lon) * 60 * cosLat);
          return approxNm <= 20;
        }).slice(0, 6);

        const silverRingPath =
          `M ${half} ${half - rInfo} A ${rInfo} ${rInfo} 0 1 0 ${half} ${half + rInfo} A ${rInfo} ${rInfo} 0 1 0 ${half} ${half - rInfo} Z ` +
          `M ${half} ${half - rCenter} A ${rCenter} ${rCenter} 0 1 1 ${half} ${half + rCenter} A ${rCenter} ${rCenter} 0 1 1 ${half} ${half - rCenter} Z`;

        const wedges: Array<{
          id: string;
          start: number;
          end: number;
          title: string;
          onClick: () => void;
          icon: (ix: number, iy: number) => JSX.Element;
        }> = [
          {
            id: 'DTO',
            start: 270,
            end: 360,
            title: 'Direct-To',
            onClick: () => {
              onCommand({ type: 'FPL_DIRECT_TO', waypoint: wptPayload });
              setSelected(null);
            },
            icon: (ix, iy) => (
              <g transform={`translate(${ix - 12}, ${iy - 11})`}>
                <path d="M3 2 H11 C17 2 19 6 19 11 C19 16 17 20 11 20 H3 Z" fill="none" stroke="#ffffff" stroke-width="2.4" />
                <path d="M1 11 H17 M14 7 L21 11 L14 15 Z" fill="#f265ff" stroke="#f265ff" stroke-width="1.8" stroke-linejoin="round" />
              </g>
            ),
          },
          {
            id: 'AIRSPACE',
            start: 0,
            end: 90,
            title: 'Airspace Information',
            onClick: () => setRadialSubSheet((cur) => (cur === 'AIRSPACE' ? 'NONE' : 'AIRSPACE')),
            icon: (ix, iy) => (
              <g transform={`translate(${ix - 11}, ${iy - 11})`}>
                <rect x="2" y="2" width="18" height="6" rx="2" fill="#b8bec8" stroke="#000000" stroke-width="1.4" />
                <rect x="4.5" y="8.5" width="13" height="5.5" rx="1.5" fill="#9ea6b2" stroke="#000000" stroke-width="1.4" />
                <rect x="6.5" y="14.5" width="9" height="5" rx="1.5" fill="#828a96" stroke="#000000" stroke-width="1.4" />
              </g>
            ),
          },
          {
            id: 'INFO',
            start: 90,
            end: 180,
            title: selected.airport ? 'Airport Info & Frequencies' : selected.navaid ? 'Navaid Info & Tune' : 'Point Details',
            onClick: () => setRadialSubSheet((cur) => (cur === 'INFO' ? 'NONE' : 'INFO')),
            icon: (ix, iy) =>
              selected.airport ? (
                <g transform={`translate(${ix - 11}, ${iy - 11})`}>
                  <circle cx="11" cy="11" r="8.5" fill="#2d90ff" stroke="#000000" stroke-width="1.5" />
                  <line x1="11" y1="5" x2="11" y2="17" stroke="#ffffff" stroke-width="2.2" />
                  <line x1="7.5" y1="13.5" x2="15" y2="7.5" stroke="#ffffff" stroke-width="2.2" />
                </g>
              ) : (
                <g transform={`translate(${ix - 10}, ${iy - 11})`}>
                  <path
                    d="M10 1 C5.5 1 2 4.5 2 9 C2 14.5 10 21 10 21 C10 21 18 14.5 18 9 C18 4.5 14.5 1 10 1 Z"
                    fill="#34a0ff"
                    stroke="#000000"
                    stroke-width="1.4"
                  />
                  <circle cx="10" cy="8.5" r="3" fill="#ffffff" stroke="#000000" stroke-width="1.2" />
                </g>
              ),
          },
          {
            id: 'FPL',
            start: 180,
            end: 270,
            title: 'Insert into Flight Plan',
            onClick: () => {
              onCommand({ type: 'FPL_APPEND_WAYPOINT', waypoint: wptPayload });
              setSelected(null);
            },
            icon: (ix, iy) => (
              <g transform={`translate(${ix - 11}, ${iy - 10})`}>
                <path d="M8 20 V6 M4.5 8 L8 2 L11.5 8 Z" fill="#ffffff" stroke="#000000" stroke-width="1.2" stroke-linejoin="round" />
                <path d="M19 18 C13 18 10 15 10 10" fill="none" stroke="#00f0ff" stroke-width="3.2" stroke-linecap="round" />
                <path d="M6.5 11.5 L10 6.5 L13.5 11.5 Z" fill="#00f0ff" stroke="#000000" stroke-width="1" />
              </g>
            ),
          },
        ];

        return (
          <>
            <div
              style={{ position: 'absolute', inset: 0, zIndex: 14 }}
              onClick={() => {
                setSelected(null);
                setRadialSubSheet('NONE');
              }}
            />

            <div
              style={{
                position: 'absolute',
                left: `${wx}px`,
                top: `${Math.max(4, wy - half - 22)}px`,
                transform: 'translateX(-50%)',
                background: 'rgba(10, 12, 16, 0.92)',
                border: '1px solid rgba(255, 255, 255, 0.35)',
                borderRadius: '4px',
                padding: '2px 8px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#ffffff',
                whiteSpace: 'nowrap',
                zIndex: 16,
                pointerEvents: 'none',
                boxShadow: '0 2px 8px rgba(0,0,0,0.75)',
              }}
            >
              {selected.label}
            </div>

            <svg
              width={wheelSize}
              height={wheelSize}
              viewBox={`0 0 ${wheelSize} ${wheelSize}`}
              style={{
                position: 'absolute',
                left: `${wx - half}px`,
                top: `${wy - half}px`,
                zIndex: 16,
                overflow: 'visible',
                filter: 'drop-shadow(0 4px 14px rgba(0,0,0,0.85))',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <defs>
                <path id="rad-arc-dist" d={arcPath(half, half, (rCenter + rInfo) * 0.5, 240, 345, 1)} />
                <path id="rad-arc-brg" d={arcPath(half, half, (rCenter + rInfo) * 0.5, 15, 120, 1)} />
                <path id="rad-arc-elev" d={arcPath(half, half, (rCenter + rInfo) * 0.5 + 3, 232, 128, 0)} />
              </defs>

              {wedges.map((w) => {
                const midDeg = (w.start + w.end) * 0.5;
                const ip = polarPt(half, half, (rInfo + rOuter) * 0.5, midDeg);
                const isHover = hoverWedge === w.id;
                return (
                  <g
                    key={w.id}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHoverWedge(w.id)}
                    onMouseLeave={() => setHoverWedge(null)}
                    onClick={w.onClick}
                  >
                    <title>{w.title}</title>
                    <path
                      d={wedgePath(half, half, rInfo, rOuter, w.start, w.end)}
                      fill={isHover ? 'rgba(18, 56, 92, 0.94)' : 'rgba(22, 26, 32, 0.88)'}
                      stroke={isHover ? '#00f0ff' : '#d8dee8'}
                      stroke-width={isHover ? '2' : '1.4'}
                    />
                    {w.icon(ip.x, ip.y)}
                  </g>
                );
              })}

              <path
                d={silverRingPath}
                fill="rgba(220, 224, 230, 0.92)"
                fill-rule="evenodd"
                stroke="#181b20"
                stroke-width="1.6"
              />
              <circle cx={half} cy={half} r={rCenter} fill="none" stroke="#111418" stroke-width="1.8" />
              <line x1={half - 6} y1={half} x2={half + 6} y2={half} stroke="#ffffff" stroke-width="1.2" opacity="0.85" />
              <line x1={half} y1={half - 6} x2={half} y2={half + 6} stroke="#ffffff" stroke-width="1.2" opacity="0.85" />

              <text font-size="10.5" font-weight="700" fill="#0d1014" font-family='"Bahnschrift SemiCondensed", Arial, sans-serif'>
                <textPath href="#rad-arc-dist" startOffset="50%" text-anchor="middle">
                  {selected.distNm < 10 ? selected.distNm.toFixed(1) : Math.round(selected.distNm)}NM
                </textPath>
              </text>
              <text font-size="10.5" font-weight="700" fill="#0d1014" font-family='"Bahnschrift SemiCondensed", Arial, sans-serif'>
                <textPath href="#rad-arc-brg" startOffset="50%" text-anchor="middle">
                  {String(selected.brgDeg).padStart(3, '0')}°
                </textPath>
              </text>
              <text font-size="10.5" font-weight="700" fill="#0d1014" font-family='"Bahnschrift SemiCondensed", Arial, sans-serif'>
                <textPath href="#rad-arc-elev" startOffset="50%" text-anchor="middle">
                  {selected.elevFt}FT
                </textPath>
              </text>
            </svg>

            {radialSubSheet !== 'NONE' && (
              <div
                class="axis-trainer-modal"
                style={{
                  position: 'absolute',
                  left: '10px',
                  right: '10px',
                  bottom: '10px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                  zIndex: 18,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
                  <button
                    type="button"
                    class="axis-modal-back-btn"
                    onClick={() => setRadialSubSheet('NONE')}
                  >
                    <svg width="20" height="16" viewBox="0 0 24 20">
                      <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                    </svg>
                  </button>
                  <span class="axis-modal-title" style={{ fontSize: '14px' }}>
                    {radialSubSheet === 'AIRSPACE' ? 'Airspace Information' : selected.label}
                  </span>
                  <span style={{ width: '20px' }} />
                </div>

                {radialSubSheet === 'AIRSPACE' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '130px', overflowY: 'auto' }}>
                    {hitAirspaces.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#9ea6b2', textAlign: 'center', padding: '8px 0' }}>
                        Class E / G Airspace — No Class B/C/D or SUA within 20 NM
                      </div>
                    ) : (
                      hitAirspaces.map((a, idx) => (
                        <div
                          key={`${a.name}_${idx}`}
                          class="axis-menu-row"
                          style={{ height: '34px', padding: '0 10px', cursor: 'default' }}
                        >
                          <span style={{ fontSize: '13px' }}>
                            <strong style={{ color: '#00f0ff' }}>Class {a.airspaceClass}</strong> · {a.name}
                          </span>
                          <span class="axis-menu-row-val" style={{ fontSize: '12px' }}>
                            {a.lowerFt <= 50 ? 'SFC' : `${a.lowerFt}FT`}–{a.upperFt}FT
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#cfd4dc' }}>
                      <span>
                        BRG <strong style={{ color: '#00f0ff' }}>{String(selected.brgDeg).padStart(3, '0')}°</strong> · DIS{' '}
                        <strong style={{ color: '#00f0ff' }}>{selected.distNm.toFixed(1)}NM</strong>
                      </span>
                      <span>
                        ELEV <strong style={{ color: '#ffffff' }}>{selected.elevFt}FT</strong>
                        {selected.airport && selected.airport.longestRunwayFt > 0
                          ? ` · RWY ${selected.airport.longestRunwayFt}FT`
                          : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {selected.airport && (selected.airport.towerMhz || selected.airport.ctafMhz) && (
                        <>
                          <button
                            type="button"
                            class="axis-pill-btn cyan-outline"
                            style={{ flex: 1, height: '38px', fontSize: '12.5px', fontWeight: 600 }}
                            onClick={() => {
                              const mhz = selected.airport!.towerMhz ?? selected.airport!.ctafMhz!;
                              onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: Math.round(mhz * 1000) });
                              setSelected(null);
                              setRadialSubSheet('NONE');
                            }}
                          >
                            {selected.airport.towerMhz ? 'TWR' : 'CTAF'}{' '}
                            {(selected.airport.towerMhz ?? selected.airport.ctafMhz!).toFixed(3)} → COM1
                          </button>
                          <button
                            type="button"
                            class="axis-pill-btn"
                            style={{ flex: 1, height: '38px', fontSize: '12.5px', color: '#00f0ff' }}
                            onClick={() => {
                              const mhz = selected.airport!.atisMhz ?? selected.airport!.towerMhz ?? selected.airport!.ctafMhz!;
                              onCommand({ type: 'COM_SET_STANDBY', radio: 2, freqKhz: Math.round(mhz * 1000) });
                              setSelected(null);
                              setRadialSubSheet('NONE');
                            }}
                          >
                            {selected.airport.atisMhz ? 'ATIS' : selected.airport.towerMhz ? 'TWR' : 'CTAF'}{' '}
                            {(selected.airport.atisMhz ?? selected.airport.towerMhz ?? selected.airport.ctafMhz!).toFixed(3)} → COM2
                          </button>
                        </>
                      )}
                      {selected.navaid && selected.navaid.freqKhz >= 108000 && selected.navaid.freqKhz <= 117950 && (
                        <button
                          type="button"
                          class="axis-pill-btn cyan-outline"
                          style={{ flex: 1, height: '38px', fontSize: '12.5px', fontWeight: 600 }}
                          onClick={() => {
                            onCommand({ type: 'NAV_SET_STANDBY', radio: 1, freqKhz: selected.navaid!.freqKhz });
                            setSelected(null);
                            setRadialSubSheet('NONE');
                          }}
                        >
                          {(selected.navaid.freqKhz / 1000).toFixed(2)} → NAV1 STBY
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        );
      })()}

      {/* Exact 12_map_menu.png Map Menu Modal (W=382, H=541, centered in MFW, botGap=28) */}
      </div>
      {mapMenuOpen && (
        <div class="axis-right-modal-backdrop" onClick={closeMapMenu}>
          <div
            class="axis-trainer-modal"
            style={{ width: '382px', height: '541px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={closeMapMenu}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">{legendOpen ? 'Map Legend' : 'Map Menu'}</span>
              <span style={{ width: '26px' }} />
            </div>

            {legendOpen ? (
              <div class="axis-menu-stack" style={{ fontSize: '14px', color: '#dce1e8' }}>
                <div class="axis-menu-group" style={{ padding: '10px 12px', gap: '8px' }}>
                  <div><span style={{ color: '#2986ff', fontWeight: 700 }}>●</span> Towered Airport (Class B/C/D)</div>
                  <div><span style={{ color: '#d633a8', fontWeight: 700 }}>●</span> Non-Towered Airport (CTAF)</div>
                  <div><span style={{ color: '#00ffff', fontWeight: 700 }}>▲</span> IFR Waypoint / Fix</div>
                  <div><span style={{ color: '#f265ff', fontWeight: 700 }}>━</span> Active GPS Course / Flight Plan</div>
                  <div><span style={{ color: '#00e5ff', fontWeight: 700 }}>▷</span> ADS-B Traffic Target &amp; TargetTrend</div>
                  <div><span style={{ color: '#00ff00', fontWeight: 700 }}>■</span> Live NEXRAD Precipitation Radar</div>
                </div>
                <button type="button" class="axis-pill-btn selected" onClick={() => setLegendOpen(false)}>
                  Back to Map Menu
                </button>
              </div>
            ) : (
              <div class="axis-menu-stack" style={{ flex: 1, justifyContent: 'space-between' }}>
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row focused"
                    onClick={() => {
                      if (!showNexrad && !showFuelRange) setShowFuelRange(true);
                      else if (!showNexrad && showFuelRange) setShowNexrad(true);
                      else if (showNexrad && showFuelRange) setShowFuelRange(false);
                      else setShowNexrad(false);
                    }}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" width="26" height="26" viewBox="0 0 24 24">
                        <polygon points="12,3 22,8.5 12,14 2,8.5" fill="none" stroke="#00d8ff" stroke-width="1.9" />
                        <polyline points="2,13 12,18.5 22,13" fill="none" stroke="#cfd6e0" stroke-width="1.8" />
                        <polyline points="2,17 12,22.5 22,17" fill="none" stroke="#8a929e" stroke-width="1.7" />
                      </svg>
                      <span>Overlay</span>
                    </span>
                    <span class="axis-menu-row-val">
                      {showNexrad && showFuelRange
                        ? 'WX + Fuel'
                        : showNexrad
                          ? 'NEXRAD'
                          : showFuelRange
                            ? 'Fuel Rng'
                            : 'Off'}
                    </span>
                  </button>
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setShowTraffic((v) => !v)}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" width="26" height="26" viewBox="0 0 24 24">
                        <polygon points="3,6 19,10 10,19 9,12" fill="none" stroke="#ffffff" stroke-width="1.8" />
                        <path d="M16 20V11M13 14l3-3 3 3" fill="none" stroke="#00d8ff" stroke-width="2.1" />
                      </svg>
                      <span>Traffic</span>
                    </span>
                    <span class={`axis-toggle-pill ${showTraffic ? 'on' : ''}`} />
                  </button>
                </div>

                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setVsdOpen((v) => !v)}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" width="26" height="26" viewBox="0 0 24 24">
                        <rect x="2" y="4" width="20" height="16" rx="2" fill="none" stroke="#cfd6e0" stroke-width="1.7" />
                        <path d="M3 16 L8 11 L13 14 L18 9 L21 13 V19 H3 Z" fill="#4f6d32" />
                        <line x1="4" y1="8" x2="20" y2="8" stroke="#f265ff" stroke-width="1.9" />
                      </svg>
                      <span>VSD</span>
                    </span>
                    <span class={`axis-toggle-pill ${vsdOpen ? 'on' : ''}`} />
                  </button>
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      setBasemap((b) => (b === 'Topo' ? 'Rel Terrain' : b === 'Rel Terrain' ? 'Dark' : 'Topo'))
                    }
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" width="26" height="26" viewBox="0 0 24 24">
                        <rect x="3" y="4" width="18" height="16" rx="1.5" fill="none" stroke="#ffffff" stroke-width="1.8" />
                        <path d="M3 10h18M9 4v16M15 4v16" stroke="#2986ff" stroke-width="1.6" />
                      </svg>
                      <span>Basemap</span>
                    </span>
                    <span class="axis-menu-row-val">{basemap}</span>
                  </button>
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => {
                      if (orientation === 'NORTH_UP') {
                        setOrientation('TRACK_UP');
                        setAutoNorthUp(true);
                      } else if (autoNorthUp) {
                        setAutoNorthUp(false);
                      } else {
                        setOrientation('NORTH_UP');
                      }
                    }}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" width="26" height="26" viewBox="0 0 24 24">
                        <polygon points="12,2 21,21 12,17 3,21" fill="#ffffff" />
                        <text x="12" y="15" text-anchor="middle" font-size="9" font-weight="800" fill="#000000">N</text>
                      </svg>
                      <span>Map Orientation</span>
                    </span>
                    <span class="axis-menu-row-val">
                      {orientation === 'NORTH_UP' ? 'North Up' : autoNorthUp ? 'Trk (Auto N)' : 'Track Up'}
                    </span>
                  </button>
                </div>

                <div class="axis-menu-group">
                  <div class="axis-menu-split">
                    <button type="button" onClick={() => setLegendOpen(true)}>Map Legend</button>
                    <button type="button" onClick={() => setShowNexrad((v) => !v)}>Overlay Details</button>
                  </div>
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => {
                      setPanOffset({ lat: 0, lon: 0 });
                      closeMapMenu();
                    }}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" width="26" height="26" viewBox="0 0 24 24">
                        <circle cx="10" cy="11" r="7" fill="none" stroke="#5fb3ff" stroke-width="1.8" />
                        <circle cx="17.5" cy="17.5" r="3" fill="none" stroke="#ffffff" stroke-width="1.7" />
                      </svg>
                      <span>Map Settings</span>
                    </span>
                    <span />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    {/* Split-Bottom Vertical Situation Display (VSD) Drawer */}
    {vsdOpen && !compact && (
      <div
        style={{
          height: '155px',
          minHeight: '155px',
          borderRadius: '8px',
          overflow: 'hidden',
          border: '1px solid #2b323b',
          background: '#06090e',
        }}
      >
        <canvas ref={vsdCanvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      </div>
    )}
    </div>
  );
}
