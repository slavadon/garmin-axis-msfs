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
  showGlideRange?: boolean;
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
  showGlideRange = false,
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
  const [panOffset, setPanOffset] = useState<{ lat: number; lon: number }>({ lat: 0, lon: 0 });
  const [selected, setSelected] = useState<SelectedTarget | null>(null);
  const [tileTick, setTileTick] = useState<number>(0);
  const [showNexrad, setShowNexrad] = useState<boolean>(false);
  const [showTraffic, setShowTraffic] = useState<boolean>(true);
  const [vsdOpen, setVsdOpen] = useState<boolean>(() => {
    if (compact) return false;
    try {
      return new URLSearchParams(window.location.search).get('vsd') === '1';
    } catch {
      return false;
    }
  });

  const rangeNm = ZOOM_STEPS[zoomIdx];

  useEffect(() => {
    onRangeChange?.(rangeNm);
  }, [rangeNm, onRangeChange]);

  // Rebuild shaded topographic raster ONLY when new DEM terrain arrives (zero per-frame overhead!)
  const topoCanvas = useMemo(() => {
    if (!world.terrain || world.terrain.source !== 'terrarium') return null;
    return buildTopoTerrainCanvas(world.terrain);
  }, [world.terrain]);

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

    ctx.save();
    ctx.scale(dpr, dpr);
    featuresRef.current = renderMovingMapCanvas(
      ctx,
      rect.width,
      rect.height,
      state,
      world,
      topoCanvas,
      {
        rangeNm,
        orientation,
        panOffsetLat: panOffset.lat,
        panOffsetLon: panOffset.lon,
        showGlideRange,
        showNexrad,
        showTraffic,
        selectedTarget: selected,
      },
      () => setTileTick((n) => n + 1)
    );
    ctx.restore();
  }, [state, world, topoCanvas, rangeNm, orientation, panOffset, showGlideRange, showNexrad, showTraffic, selected, tileTick, vsdOpen]);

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
    ctx.save();
    ctx.scale(dpr, dpr);
    renderVsdCanvas(ctx, rect.width, rect.height, state, world, rangeNm);
    ctx.restore();
  }, [vsdOpen, compact, state, world, rangeNm]);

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
    const ringRadiusPx = Math.min(rect.width, rect.height) * 0.36;
    const pxPerNm = ringRadiusPx / Math.max(0.25, rangeNm);
    const rotRad = (orientation === 'TRACK_UP' ? state.telemetry.trackTrueDeg : 0) * (Math.PI / 180);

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
      const ringRadiusPx = Math.min(rect.width, rect.height) * 0.36;
      const pxPerNm = ringRadiusPx / Math.max(0.25, rangeNm);
      const rotDeg = orientation === 'TRACK_UP' ? state.telemetry.trackTrueDeg : 0;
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
        flex: compact ? undefined : 1,
        height: compact ? '195px' : '100%',
        minHeight: compact ? '195px' : '220px',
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

      {/* Top-Left North-Up / Track-Up Compass Button (Exact 02_split_pfd.png!) */}
      <button
        type="button"
        onClick={() => setOrientation((o) => (o === 'NORTH_UP' ? 'TRACK_UP' : 'NORTH_UP'))}
        style={{
          position: 'absolute',
          top: '8px',
          left: '8px',
          background: 'rgba(0,0,0,0.68)',
          border: '1px solid #48505a',
          borderRadius: '6px',
          padding: '3px 6px',
          color: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '10px',
          fontWeight: 700,
          cursor: 'pointer',
        }}
        title="Toggle North-Up / Track-Up"
      >
        <svg width="16" height="18" viewBox="0 0 26 28">
          <polygon points="13,1 24,25 13,20 2,25" fill="#ffffff" stroke="#000000" stroke-width="1.8" />
          <text x="13" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="#000000">
            N
          </text>
        </svg>
        <span>{orientation === 'NORTH_UP' ? 'NORTH' : 'TRK UP'}</span>
      </button>

      {/* Top-Right Zoom +/- & Recenter Controls */}
      <div
        style={{
          position: 'absolute',
          top: '8px',
          right: '8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            class="axis-pill-btn"
            style={{ width: '30px', height: '28px', padding: 0, fontSize: '16px' }}
            onClick={() => stepZoom(-1)}
            title="Zoom In"
          >
            +
          </button>
          <button
            type="button"
            class="axis-pill-btn"
            style={{ width: '30px', height: '28px', padding: 0, fontSize: '16px' }}
            onClick={() => stepZoom(1)}
            title="Zoom Out"
          >
            −
          </button>
        </div>

        {!compact && (
          <>
            <button
              type="button"
              class={`axis-pill-btn ${vsdOpen ? 'selected' : ''}`}
              style={{ padding: '4px 7px', fontSize: '10px', fontWeight: 700 }}
              onClick={() => setVsdOpen((v) => !v)}
              title="Toggle Vertical Situation Display (VSD)"
            >
              VSD
            </button>
            <button
              type="button"
              class={`axis-pill-btn ${showNexrad ? 'selected' : ''}`}
              style={{ padding: '4px 7px', fontSize: '10px', fontWeight: 700 }}
              onClick={() => setShowNexrad((v) => !v)}
              title="Toggle Live NOAA NEXRAD Weather Radar"
            >
              WX
            </button>
            <button
              type="button"
              class={`axis-pill-btn ${showTraffic ? 'selected' : ''}`}
              style={{ padding: '4px 7px', fontSize: '10px', fontWeight: 700 }}
              onClick={() => setShowTraffic((v) => !v)}
              title="Toggle Live ADS-B Traffic & TargetTrend"
            >
              TFC
            </button>
          </>
        )}

        {isPanned && (
          <button
            type="button"
            class="axis-pill-btn cyan-outline"
            style={{ padding: '4px 7px', fontSize: '10px' }}
            onClick={() => setPanOffset({ lat: 0, lon: 0 })}
          >
            Center
          </button>
        )}
      </div>

      {/* Garmin AXIS Radial Menu Info & Action Overlay (when user taps map/airport!) */}
      {selected && (
        <div
          style={{
            position: 'absolute',
            left: '8px',
            right: '8px',
            bottom: '8px',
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
                BRG {String(selected.brgDeg).padStart(3, '0')}° · DIS {selected.distNm.toFixed(1)} NM · ELEV{' '}
                {selected.elevFt} FT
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
                {(selected.airport.towerMhz ?? selected.airport.ctafMhz!).toFixed(3)} → COM1 STBY
              </button>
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
    </div>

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
