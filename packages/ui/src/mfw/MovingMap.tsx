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
  airport?: WorldAirport;
  navaid?: WorldNavaid;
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
      setSelected({
        kind: best.kind,
        lat: best.lat,
        lon: best.lon,
        label: best.airport ? `${best.airport.ident} · ${best.airport.name}` : best.label,
        elevFt: best.airport?.elevFt ?? Math.round(sampleTerrainElevFt(world.terrain, best.lat, best.lon)),
        brgDeg,
        distNm,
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
      setSelected({
        kind: 'POINT',
        lat: pos.lat,
        lon: pos.lon,
        label: `${pos.lat.toFixed(3)}°, ${pos.lon.toFixed(3)}°`,
        elevFt: Math.round(sampleTerrainElevFt(world.terrain, pos.lat, pos.lon)),
        brgDeg,
        distNm,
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

      {/* Garmin AXIS Radial Menu Info & Action Overlay (when user taps map/airport!) */}
      {selected && (
        <div
          style={{
            position: 'absolute',
            left: '8px',
            right: '8px',
            bottom: vsdOpen && !compact ? '166px' : '8px',
            background: 'rgba(14, 16, 20, 0.94)',
            border: '1.5px solid #00ffff',
            borderRadius: '8px',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            zIndex: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>{selected.label}</div>
              <div style={{ fontSize: '11px', color: '#00ffff', fontWeight: 600 }}>
                BRG {String(selected.brgDeg).padStart(3, '0')}° · DIS {selected.distNm.toFixed(1)} NM
                {state.telemetry.groundSpeedKt >= 25
                  ? (() => {
                      const sec = Math.round((selected.distNm / state.telemetry.groundSpeedKt) * 3600);
                      const mm = Math.floor(sec / 60);
                      const ss = sec % 60;
                      return ` · ETE ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
                    })()
                  : ''}{' '}
                · ELEV {selected.elevFt} FT
                {selected.airport && selected.airport.longestRunwayFt > 0
                  ? ` · RWY ${selected.airport.longestRunwayFt}FT`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ padding: '4px 8px', fontSize: '11px' }}
              onClick={() => setSelected(null)}
            >
              ✕
            </button>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              class="axis-pill-btn selected"
              style={{ padding: '5px 10px', fontSize: '11px' }}
              onClick={() => {
                onCommand({
                  type: 'FPL_DIRECT_TO',
                  waypoint: {
                    ident: selected.airport?.ident ?? selected.navaid?.ident ?? 'USR',
                    name: selected.airport?.name ?? selected.navaid?.name ?? selected.label,
                    kind:
                      selected.kind === 'AIRPORT'
                        ? 'AIRPORT'
                        : selected.kind === 'NAVAID'
                          ? 'NAVAID'
                          : 'USER',
                    lat: selected.lat,
                    lon: selected.lon,
                    elevFt: selected.elevFt,
                  },
                });
                setSelected(null);
              }}
            >
              D→ Direct-To
            </button>

            <button
              type="button"
              class="axis-pill-btn"
              style={{ padding: '5px 10px', fontSize: '11px' }}
              onClick={() => {
                onCommand({
                  type: 'FPL_APPEND_WAYPOINT',
                  waypoint: {
                    ident: selected.airport?.ident ?? selected.navaid?.ident ?? 'USR',
                    name: selected.airport?.name ?? selected.navaid?.name ?? selected.label,
                    kind:
                      selected.kind === 'AIRPORT'
                        ? 'AIRPORT'
                        : selected.kind === 'NAVAID'
                          ? 'NAVAID'
                          : 'USER',
                    lat: selected.lat,
                    lon: selected.lon,
                    elevFt: selected.elevFt,
                  },
                });
                setSelected(null);
              }}
            >
              + Add to FPL
            </button>

            {selected.airport && (selected.airport.towerMhz || selected.airport.ctafMhz) && (
              <>
                <button
                  type="button"
                  class="axis-pill-btn cyan-outline"
                  style={{ padding: '5px 10px', fontSize: '11px' }}
                  onClick={() => {
                    const mhz = selected.airport!.towerMhz ?? selected.airport!.ctafMhz!;
                    onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: Math.round(mhz * 1000) });
                    setSelected(null);
                  }}
                >
                  {selected.airport.towerMhz ? 'TWR' : 'CTAF'}{' '}
                  {(selected.airport.towerMhz ?? selected.airport.ctafMhz!).toFixed(3)} → COM1
                </button>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ padding: '5px 10px', fontSize: '11px', color: '#00ffff' }}
                  onClick={() => {
                    const mhz = selected.airport!.atisMhz ?? selected.airport!.towerMhz ?? selected.airport!.ctafMhz!;
                    onCommand({ type: 'COM_SET_STANDBY', radio: 2, freqKhz: Math.round(mhz * 1000) });
                    setSelected(null);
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
                style={{ padding: '5px 10px', fontSize: '11px' }}
                onClick={() => {
                  onCommand({ type: 'NAV_SET_STANDBY', radio: 1, freqKhz: selected.navaid!.freqKhz });
                  setSelected(null);
                }}
              >
                {(selected.navaid.freqKhz / 1000).toFixed(2)} → NAV1 STBY
              </button>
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
