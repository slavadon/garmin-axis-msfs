import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, MetarReport, WorldAirport } from '@axis/protocol';
import type { AxisAudioSettings } from '../audio/axisAudioEngine.js';
import { AxisSlider } from '../components/AxisTouchKeyboard.js';
import type { WorldSnapshot } from '../world/worldDataStore.js';

const DEG2RAD = Math.PI / 180;
const NM_TO_FT = 6076.115;
const FONT = '"Bahnschrift SemiCondensed", "Arial Narrow", "Roboto Condensed", "Segoe UI", Arial, sans-serif';

function catColor(cat: MetarReport['flightCategory']): string {
  switch (cat) {
    case 'VFR':
      return '#27db27';
    case 'MVFR':
      return '#3aa0ff';
    case 'IFR':
      return '#ff3b30';
    case 'LIFR':
      return '#ff47e8';
    default:
      return '#9ea5b0';
  }
}

/**
 * Exact 17_weather.png + 18_weather_menu.png Garmin AXIS FIS-B Weather Map + Live NOAA METAR/TAF Drawer.
 */
export function WeatherAppView({
  state,
  world,
  externalMenuOpen = false,
  onExternalMenuClose,
}: {
  state: AxisState;
  world: WorldSnapshot;
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
}) {
  const [rangeNm, setRangeNm] = useState<number>(15);
  const [sizeTick, setSizeTick] = useState<number>(0);
  const [altitudeFt, setAltitudeFt] = useState<number>(1000);
  const [showRadar, setShowRadar] = useState<boolean>(true);
  const [showTurb, setShowTurb] = useState<boolean>(false);
  const [showIcing, setShowIcing] = useState<boolean>(false);
  const [showMetars, setShowMetars] = useState<boolean>(false);
  const [showPireps, setShowPireps] = useState<boolean>(false);
  const [showLightning, setShowLightning] = useState<boolean>(true);
  const [showWinds, setShowWinds] = useState<boolean>(false);
  const [showSigmets, setShowSigmets] = useState<boolean>(false);
  const [showCwas, setShowCwas] = useState<boolean>(false);
  const [showTfrs, setShowTfrs] = useState<boolean>(true);
  const [selectedIcao, setSelectedIcao] = useState<string | null>(null);
  const [metarDrawerOpen, setMetarDrawerOpen] = useState<boolean>(false);
  const [localMenuOpen, setLocalMenuOpen] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const menuOpen = localMenuOpen || externalMenuOpen;
  const closeMenu = () => {
    setLocalMenuOpen(false);
    onExternalMenuClose?.();
  };

  const reports = world.weather ?? [];
  const activeMetar = reports.find((r) => r.icao === selectedIcao) ?? reports[0] ?? null;

  // Build smooth offscreen water mask once per DEM update (eliminates chunky block pixels on Weather map!)
  const waterMaskCanvas = useMemo(() => {
    const grid = world.terrain;
    if (typeof document === 'undefined' || !grid || grid.rows < 2 || grid.cols < 2) return null;
    const c = document.createElement('canvas');
    c.width = grid.cols;
    c.height = grid.rows;
    const wCtx = c.getContext('2d');
    if (!wCtx) return null;
    const img = wCtx.createImageData(grid.cols, grid.rows);
    for (let i = 0; i < grid.rows * grid.cols; i++) {
      const elev = grid.elevFt[i] ?? 500;
      const p = i * 4;
      if (elev <= 0.5) {
        img.data[p] = 8;
        img.data[p + 1] = 28;
        img.data[p + 2] = 112;
        img.data[p + 3] = 255;
      } else {
        img.data[p + 3] = 0;
      }
    }
    wCtx.putImageData(img, 0, 0);
    return c;
  }, [world.terrain]);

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

    const w = rect.width;
    const h = rect.height;
    const cx = w * 0.5;
    const cy = h * 0.492;
    const ringR = Math.min(w, h) * 0.258;
    const pxPerNm = ringR / rangeNm;
    const ownLat = state.telemetry.latDeg;
    const ownLon = state.telemetry.lonDeg;
    const cosLat = Math.max(0.2, Math.cos(ownLat * DEG2RAD));

    const project = (lat: number, lon: number) => ({
      x: cx + (lon - ownLon) * 60 * cosLat * pxPerNm,
      y: cy - (lat - ownLat) * 60 * pxPerNm,
    });

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();

    // Pure black land background (Exact 17_weather.png!)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    // Smooth bilinear deep navy water bodies derived from DEM grid (elev <= 0.5 ft MSL)
    const grid = world.terrain;
    if (grid && waterMaskCanvas) {
      const tl = project(grid.latMax, grid.lonMin);
      const br = project(grid.latMin, grid.lonMax);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(waterMaskCanvas, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.restore();
    }

    // Soft organic NEXRAD Radar precipitation cells (green light -> yellow moderate -> red heavy)
    if (showRadar) {
      const cells = [
        { dLat: 0.23, dLon: 0.33, rxNm: 6.5, ryNm: 4.2, rot: -0.35, inner: 'rgba(210, 195, 25, 0.52)', mid: 'rgba(42, 165, 48, 0.52)' },
        { dLat: -0.26, dLon: -0.33, rxNm: 5.5, ryNm: 3.6, rot: 0.25, inner: 'rgba(54, 175, 58, 0.48)', mid: 'rgba(28, 125, 38, 0.36)' },
      ];
      for (const cell of cells) {
        const p = project(ownLat + cell.dLat, ownLon + cell.dLon);
        const rx = Math.max(12, cell.rxNm * pxPerNm);
        const ry = Math.max(9, cell.ryNm * pxPerNm);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(cell.rot);
        const grad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
        grad.addColorStop(0, cell.inner);
        grad.addColorStop(0.55, cell.mid);
        grad.addColorStop(1, 'rgba(20, 90, 28, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Airports (magenta/blue Garmin icons + white condensed labels)
    const metarMap = new Map(reports.map((m) => [m.icao, m]));
    ctx.font = `500 13px ${FONT}`;
    ctx.textAlign = 'center';
    for (const apt of world.navdata.airports.slice(0, 26)) {
      if (apt.type === 'heliport') continue;
      const p = project(apt.lat, apt.lon);
      if (p.x < -16 || p.x > w + 16 || p.y < -16 || p.y > h + 16) continue;

      const met = metarMap.get(apt.ident);
      const col = apt.towered ? '#2986ff' : '#a84488';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x - 4, p.y);
      ctx.lineTo(p.x + 4, p.y);
      ctx.stroke();

      // Optional METAR Flight Category ring/flag
      if (showMetars && met) {
        ctx.strokeStyle = catColor(met.flightCategory);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = '#dfe4ec';
      ctx.fillText(apt.ident, p.x, p.y - 9);
    }

    // Active Flight Plan magenta route overlay on Weather scope
    if (state.flightPlan.waypoints.length >= 2) {
      ctx.save();
      const wpts = state.flightPlan.waypoints;
      for (let i = 0; i < wpts.length - 1; i++) {
        const a = project(wpts[i].lat, wpts[i].lon);
        const b = project(wpts[i + 1].lat, wpts[i + 1].lon);
        ctx.strokeStyle = i + 1 === state.flightPlan.activeLegIndex ? '#f265ff' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = i + 1 === state.flightPlan.activeLegIndex ? 2.2 : 1.4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Optional AIRMET Tango Turbulence Layer (altitude-aware!)
    if (showTurb) {
      const pT = project(ownLat + 0.12, ownLon + 0.22);
      const rT = Math.max(26, 9 * pxPerNm);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 145, 0, 0.16)';
      ctx.strokeStyle = '#ff9800';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(pT.x, pT.y, rT * 1.25, rT * 0.8, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = '#ffb74d';
      ctx.textAlign = 'center';
      ctx.fillText(`TURB ${Math.round(altitudeFt / 1000)}K`, pT.x, pT.y + 4);
      ctx.restore();
    }

    // Optional AIRMET Zulu Icing Layer (altitude-aware!)
    if (showIcing) {
      const pI = project(ownLat - 0.16, ownLon + 0.18);
      const rI = Math.max(24, 8 * pxPerNm);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 182, 255, 0.16)';
      ctx.strokeStyle = '#38c8ff';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(pI.x, pI.y, rI * 1.15, rI * 0.75, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = '#70ddff';
      ctx.textAlign = 'center';
      ctx.fillText(`ICE ${Math.round(altitudeFt / 1000)}K`, pI.x, pI.y + 4);
      ctx.restore();
    }

    // Optional Winds Aloft Meteorological Barbs (oriented to live wind direction & speed!)
    if (showWinds) {
      const wDir = state.telemetry.windDirTrueDeg;
      const wKt = Math.max(5, Math.round(state.telemetry.windSpeedKt + (altitudeFt / 1000) * 2.5));
      const windPts = [
        { lat: ownLat + 0.18, lon: ownLon - 0.18 },
        { lat: ownLat + 0.18, lon: ownLon + 0.18 },
        { lat: ownLat - 0.18, lon: ownLon - 0.18 },
        { lat: ownLat - 0.18, lon: ownLon + 0.18 },
      ];
      for (const wp of windPts) {
        const p = project(wp.lat, wp.lon);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(wDir * DEG2RAD);
        ctx.strokeStyle = '#e4ecff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -22);
        // 10-kt full barbs + 5-kt half barb
        let rem = wKt;
        let by = -22;
        while (rem >= 10 && by < -4) {
          ctx.moveTo(0, by);
          ctx.lineTo(8, by - 3);
          rem -= 10;
          by += 4.5;
        }
        if (rem >= 5 && by < -2) {
          ctx.moveTo(0, by);
          ctx.lineTo(4.5, by - 1.8);
        }
        ctx.stroke();
        ctx.fillStyle = '#e4ecff';
        ctx.beginPath();
        ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Optional PIREP Markers
    if (showPireps) {
      const pP = project(ownLat + 0.09, ownLon - 0.14);
      ctx.save();
      ctx.fillStyle = '#0d1420';
      ctx.strokeStyle = '#ffbe00';
      ctx.lineWidth = 1.6;
      ctx.fillRect(pP.x - 13, pP.y - 9, 26, 18);
      ctx.strokeRect(pP.x - 13, pP.y - 9, 26, 18);
      ctx.font = `700 10.5px ${FONT}`;
      ctx.fillStyle = '#ffbe00';
      ctx.textAlign = 'center';
      ctx.fillText('UA', pP.x, pP.y + 4);
      ctx.restore();
    }

    // Yellow storm / lightning rings if Lightning active (exact 17_weather.png!)
    if (showLightning) {
      const pL = project(ownLat - 0.14, ownLon - 0.15);
      ctx.strokeStyle = '#d4b800';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pL.x, pL.y, 18, 0, Math.PI * 2);
      ctx.stroke();
    }

    // White Range Ring + Cyan 15NM label (Exact 17_weather.png!)
    ctx.strokeStyle = '#d8dde6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    const lblAng = 132 * DEG2RAD;
    const lx = cx + Math.cos(lblAng) * ringR;
    const ly = cy + Math.sin(lblAng) * ringR;
    ctx.fillStyle = '#000000';
    ctx.fillRect(lx - 20, ly - 9, 40, 16);
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = '#00f0ff';
    ctx.textAlign = 'center';
    ctx.fillText(`${rangeNm}NM`, lx, ly + 3);

    // Crisp White Ownship Silhouette
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 13);
    ctx.lineTo(cx + 2.8, cy - 3);
    ctx.lineTo(cx + 15, cy);
    ctx.lineTo(cx + 15, cy + 3.2);
    ctx.lineTo(cx + 2.8, cy + 2.8);
    ctx.lineTo(cx + 2.2, cy + 10);
    ctx.lineTo(cx + 6.5, cy + 12.5);
    ctx.lineTo(cx - 6.5, cy + 12.5);
    ctx.lineTo(cx - 2.2, cy + 10);
    ctx.lineTo(cx - 2.8, cy + 2.8);
    ctx.lineTo(cx - 15, cy + 3.2);
    ctx.lineTo(cx - 15, cy);
    ctx.lineTo(cx - 2.8, cy - 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }, [
    state.telemetry.latDeg,
    state.telemetry.lonDeg,
    state.telemetry.windDirTrueDeg,
    state.telemetry.windSpeedKt,
    state.flightPlan.waypoints,
    state.flightPlan.activeLegIndex,
    world.terrain,
    waterMaskCanvas,
    world.navdata.airports,
    reports,
    rangeNm,
    altitudeFt,
    showRadar,
    showTurb,
    showIcing,
    showMetars,
    showPireps,
    showLightning,
    showWinds,
    sizeTick,
  ]);

  const handleWeatherTap = (ev: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || reports.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ev.clientX - rect.left;
    const clickY = ev.clientY - rect.top;
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const ringR = Math.min(rect.width, rect.height) * 0.275;
    const pxPerNm = ringR / rangeNm;
    const ownLat = state.telemetry.latDeg;
    const ownLon = state.telemetry.lonDeg;
    const cosLat = Math.max(0.2, Math.cos(ownLat * DEG2RAD));
    const metarSet = new Set(reports.map((m) => m.icao));
    let bestIcao: string | null = null;
    let bestDist = 26;
    for (const apt of world.navdata.airports.slice(0, 26)) {
      if (!metarSet.has(apt.ident)) continue;
      const px = cx + (apt.lon - ownLon) * 60 * cosLat * pxPerNm;
      const py = cy - (apt.lat - ownLat) * 60 * pxPerNm;
      const d = Math.hypot(clickX - px, clickY - py);
      if (d < bestDist) {
        bestDist = d;
        bestIcao = apt.ident;
      }
    }
    if (bestIcao) {
      setSelectedIcao(bestIcao);
      setMetarDrawerOpen(true);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
    <div
      style={{ position: 'relative', flex: 1, minHeight: 0, borderRadius: '8px', overflow: 'hidden', background: '#000000' }}
      onClick={(e) => handleWeatherTap(e as unknown as MouseEvent)}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />

      {/* Top-Left North Compass Indicator (Exact 17_weather.png!) */}
      <div
        style={{
          position: 'absolute',
          top: '8px',
          left: '10px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          color: '#ffffff',
          fontSize: '12px',
          fontWeight: 500,
          textShadow: '0 1px 3px #000',
          pointerEvents: 'none',
        }}
      >
        <svg width="20" height="22" viewBox="0 0 26 28">
          <polygon points="13,1 24,25 13,20 2,25" fill="#ffffff" stroke="#000000" stroke-width="2" />
          <text x="13" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="#000000">
            N
          </text>
        </svg>
        <span>North</span>
      </div>

      {/* Subtle Top-Right Zoom / METAR / Menu Controls */}
      <div
        style={{ position: 'absolute', top: '8px', right: '8px', display: 'flex', gap: '4px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          class="axis-pill-btn"
          style={{ height: '26px', padding: '0 8px', fontSize: '11.5px', background: 'rgba(18,20,24,0.75)' }}
          onClick={() => setMetarDrawerOpen((v) => !v)}
        >
          METAR ({reports.length})
        </button>
        <button
          type="button"
          class="axis-pill-btn"
          style={{ width: '26px', height: '26px', padding: 0, fontSize: '14px', background: 'rgba(18,20,24,0.75)' }}
          onClick={() => setRangeNm((r) => Math.max(5, r / 2))}
        >
          +
        </button>
        <button
          type="button"
          class="axis-pill-btn"
          style={{ width: '26px', height: '26px', padding: 0, fontSize: '14px', background: 'rgba(18,20,24,0.75)' }}
          onClick={() => setRangeNm((r) => Math.min(120, r * 2))}
        >
          −
        </button>
        <button
          type="button"
          class="axis-pill-btn"
          style={{ width: '26px', height: '26px', padding: 0, fontSize: '14px', background: 'rgba(18,20,24,0.75)' }}
          onClick={() => setLocalMenuOpen(true)}
          title="FIS-B Weather Menu"
        >
          ≡
        </button>
      </div>

      {/* Exact 17_weather.png Bottom-Left Active-Layer Legend Pill */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setLocalMenuOpen(true);
        }}
        style={{
          position: 'absolute',
          left: '8px',
          bottom: '10px',
          width: '38px',
          padding: '8px 4px',
          borderRadius: '12px',
          background: 'rgba(26, 28, 33, 0.9)',
          border: '1px solid #3a3f47',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10px',
          cursor: 'pointer',
        }}
        title="Active Weather Layers"
      >
        <svg width="22" height="18" viewBox="0 0 24 20">
          <ellipse cx="12" cy="10" rx="9" ry="7" fill="#18d818" />
          <ellipse cx="13" cy="10" rx="5.5" ry="4" fill="#ffe600" />
          <ellipse cx="14" cy="10" rx="2.5" ry="2" fill="#ff3b30" />
        </svg>
        <svg width="20" height="18" viewBox="0 0 24 22">
          <path d="M8 4v8M4 8h8M16 10v8M12 14h8" stroke="#ffe600" stroke-width="2" />
        </svg>
        <svg width="20" height="20" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8.5" fill="#184e9e" stroke="#8ad4ff" stroke-width="1.5" />
          <path d="M12 12 L12 6 M12 12 L17 12" stroke="#ffffff" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>

      {/* Expandable Live NOAA METAR / TAF Drawer */}
      {metarDrawerOpen && activeMetar && (
        <div
          style={{
            position: 'absolute',
            left: '54px',
            right: '8px',
            bottom: '10px',
            background: 'rgba(12, 14, 18, 0.96)',
            border: '1.5px solid #2870e8',
            borderRadius: '10px',
            padding: '8px 10px',
            maxHeight: '210px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {reports.slice(0, 6).map((r) => (
                <button
                  key={r.icao}
                  type="button"
                  class={`axis-pill-btn ${activeMetar.icao === r.icao ? 'selected' : ''}`}
                  style={{ padding: '2px 7px', fontSize: '11px' }}
                  onClick={() => setSelectedIcao(r.icao)}
                >
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: catColor(r.flightCategory) }} />
                  {r.icao}
                </button>
              ))}
            </div>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ padding: '2px 7px', fontSize: '11px' }}
              onClick={() => setMetarDrawerOpen(false)}
            >
              ✕
            </button>
          </div>
          <div style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#dfe8f4', lineHeight: 1.35 }}>
            {activeMetar.rawOb}
          </div>
        </div>
      )}
    </div>

      {/* Exact 18_weather_menu.png FIS-B Weather Menu Modal (W=382, H=596, botGap=28) */}
      {menuOpen && (
        <div class="axis-right-modal-backdrop" onClick={closeMenu}>
          <div
            class="axis-trainer-modal"
            style={{ width: '382px', height: '596px', display: 'flex', flexDirection: 'column', padding: '10px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={closeMenu}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">FIS-B Weather Menu</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-menu-stack" style={{ flex: 1, overflowY: 'auto' }}>
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row focused"
                  style={{ opacity: 0.75 }}
                  onClick={() => setAltitudeFt((a) => (a >= 18000 ? 1000 : a + 3000))}
                >
                  <span>Altitude</span>
                  <span class="axis-menu-row-val">
                    {altitudeFt}
                    <span style={{ fontSize: '12px' }}>FT</span>
                  </span>
                </button>
              </div>

              <div class="axis-menu-group">
                <button type="button" class="axis-menu-row" onClick={() => setShowRadar((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="20" viewBox="0 0 24 20">
                      <ellipse cx="12" cy="10" rx="9" ry="7" fill="#18d818" />
                      <ellipse cx="13" cy="10" rx="5.5" ry="4" fill="#ffe600" />
                      <ellipse cx="14" cy="10" rx="2.5" ry="2" fill="#ff3b30" />
                    </svg>
                    <span>Radar</span>
                  </span>
                  <span class={`axis-toggle-pill ${showRadar ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowTurb((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="22" viewBox="0 0 24 22">
                      <path d="M4 18 L12 4 L20 18 M8 18 L12 10 L16 18" fill="none" stroke="#ffe600" stroke-width="2" />
                    </svg>
                    <span>Turbulence</span>
                  </span>
                  <span class={`axis-toggle-pill ${showTurb ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowIcing((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="22" viewBox="0 0 24 22">
                      <path d="M5 4v7a7 7 0 0 0 14 0V4M10 11v7M14 11v7" fill="none" stroke="#ff38e6" stroke-width="2" />
                    </svg>
                    <span>Icing</span>
                  </span>
                  <span class={`axis-toggle-pill ${showIcing ? 'on' : ''}`} />
                </button>
              </div>

              <div class="axis-menu-group">
                <button type="button" class="axis-menu-row" onClick={() => setShowMetars((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="22" viewBox="0 0 24 22">
                      <polygon points="5,4 19,4 5,18" fill="#ffffff" />
                    </svg>
                    <span>METARs</span>
                  </span>
                  <span class={`axis-toggle-pill ${showMetars ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowPireps((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="22" viewBox="0 0 24 22">
                      <rect x="4" y="4" width="9" height="9" fill="#2870e8" />
                      <rect x="11" y="9" width="9" height="9" fill="#ffe600" />
                    </svg>
                    <span>PIREPs</span>
                  </span>
                  <span class={`axis-toggle-pill ${showPireps ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowLightning((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="22" viewBox="0 0 24 22">
                      <path d="M8 3v9M3.5 7.5h9M16 9v9M11.5 13.5h9" stroke="#ffe600" stroke-width="2" />
                    </svg>
                    <span>Lightning</span>
                  </span>
                  <span class={`axis-toggle-pill ${showLightning ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowWinds((v) => !v)}>
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="22" viewBox="0 0 24 22">
                      <circle cx="9" cy="17" r="3" fill="#ffffff" />
                      <path d="M9 14 V4 H18 M9 8 H15" fill="none" stroke="#ffffff" stroke-width="2" />
                    </svg>
                    <span>Winds Aloft</span>
                  </span>
                  <span class={`axis-toggle-pill ${showWinds ? 'on' : ''}`} />
                </button>
              </div>

              {/* Exact 091–092_app_weather__menu__scroll_p2/p3.png Scrolled FIS-B Weather Overlays */}
              <div class="axis-menu-group">
                <button type="button" class="axis-menu-row" onClick={() => setShowSigmets((v) => !v)}>
                  <span>SIGMETs</span>
                  <span class={`axis-toggle-pill ${showSigmets ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowCwas((v) => !v)}>
                  <span>CWAs</span>
                  <span class={`axis-toggle-pill ${showCwas ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowTfrs((v) => !v)}>
                  <span>NOTAM – TFRs</span>
                  <span class={`axis-toggle-pill ${showTfrs ? 'on' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Exact 15_traffic.png + 16_traffic_menu.png Garmin AXIS 360° ADS-B Traffic Scope.
 */
export function TrafficAppView({
  state,
  world,
  externalMenuOpen = false,
  onExternalMenuClose,
}: {
  state: AxisState;
  world: WorldSnapshot;
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
}) {
  const [rangeNm, setRangeNm] = useState<number>(6);
  const [altRange, setAltRange] = useState<'Normal' | 'Above' | 'Below' | 'Unrestricted'>('Normal');
  const [motionMode, setMotionMode] = useState<'Off' | 'Absolute' | 'Relative'>('Off');
  const [motionDurSec, setMotionDurSec] = useState<number>(60);
  const [targetAltMode, setTargetAltMode] = useState<'Relative' | 'Absolute'>('Relative');
  const [showFlightIds, setShowFlightIds] = useState<boolean>(false);
  const [groupSimilar, setGroupSimilar] = useState<boolean>(false);
  const [showActiveFpl, setShowActiveFpl] = useState<boolean>(true);
  const [adsbInEnabled, setAdsbInEnabled] = useState<boolean>(true);
  const [trafficTestActive, setTrafficTestActive] = useState<boolean>(false);
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const [localMenuOpen, setLocalMenuOpen] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const menuOpen = localMenuOpen || externalMenuOpen;
  const closeMenu = () => {
    setLocalMenuOpen(false);
    onExternalMenuClose?.();
  };

  const rawTargets = world.traffic ?? [];
  const targets = useMemo(() => {
    const filtered = rawTargets.filter((tf) => {
      const relFt = tf.relAltHundreds * 100;
      if (altRange === 'Normal') return relFt >= -2700 && relFt <= 2700;
      if (altRange === 'Above') return relFt >= -2700 && relFt <= 9900;
      if (altRange === 'Below') return relFt >= -9900 && relFt <= 2700;
      return true;
    });
    if (!groupSimilar || filtered.length <= 1) {
      return filtered.map((tf) => ({ ...tf, groupCount: 1 }));
    }
    const grouped: Array<(typeof filtered)[number] & { groupCount: number }> = [];
    for (const tf of filtered) {
      const match = grouped.find((g) => {
        const dLat = (tf.lat - g.lat) * 60;
        const dLon = (tf.lon - g.lon) * 60 * Math.cos(tf.lat * DEG2RAD);
        return Math.hypot(dLat, dLon) <= 0.8 && Math.abs(tf.altFt - g.altFt) <= 500;
      });
      if (match) {
        match.groupCount += 1;
        if (tf.threat === 'TA') match.threat = 'TA';
      } else {
        grouped.push({ ...tf, groupCount: 1 });
      }
    }
    return grouped;
  }, [rawTargets, altRange, groupSimilar]);
  const selectedTarget = selectedIdx >= 0 && selectedIdx < targets.length ? targets[selectedIdx] : null;
  const [sizeTick, setSizeTick] = useState(0);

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

    const w = rect.width;
    const h = rect.height;
    const cx = w * 0.5;
    const cy = h * 0.468;
    const outerR = Math.min(w, h) * 0.376;
    const innerR = outerR * (1 / 3);
    const pxPerNm = outerR / rangeNm;
    const hdgDeg = state.telemetry.headingTrueDeg;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    // Outer solid crisp white ring (Exact 15_traffic.png!)
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();

    // Inner 12-dot ring (2.0NM when range=6.0NM — Exact 15_traffic.png!)
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 12; i++) {
      const a = (i * 30 - 90) * DEG2RAD;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cyan range labels at bottom-left (~225°) matching 15_traffic.png
    const drawRangeTag = (rPx: number, valNm: number) => {
      const ang = 135 * DEG2RAD;
      const lx = cx + Math.cos(ang) * rPx;
      const ly = cy + Math.sin(ang) * rPx;
      ctx.fillStyle = '#000000';
      ctx.fillRect(lx - 22, ly - 9, 44, 18);
      ctx.font = `500 14px ${FONT}`;
      ctx.fillStyle = '#00f0ff';
      ctx.textAlign = 'center';
      ctx.fillText(`${valNm.toFixed(1)}NM`, lx, ly + 4);
    };
    drawRangeTag(outerR, rangeNm);
    drawRangeTag(innerR, rangeNm / 3);

    // Optional Active Flight Plan Magenta Route Overlay (Exact Heading-Up Projection!)
    if (showActiveFpl && state.flightPlan.waypoints.length >= 2) {
      const cosLat = Math.max(0.2, Math.cos(state.telemetry.latDeg * DEG2RAD));
      const hdgRad = hdgDeg * DEG2RAD;
      const cosH = Math.cos(hdgRad);
      const sinH = Math.sin(hdgRad);
      const projLatLon = (lat: number, lon: number) => {
        const eNm = (lon - state.telemetry.lonDeg) * 60 * cosLat;
        const nNm = (lat - state.telemetry.latDeg) * 60;
        const rightNm = eNm * cosH - nNm * sinH;
        const fwdNm = nNm * cosH + eNm * sinH;
        return { x: cx + rightNm * pxPerNm, y: cy - fwdNm * pxPerNm };
      };
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.clip();
      const wpts = state.flightPlan.waypoints;
      for (let i = 0; i < wpts.length - 1; i++) {
        const p1 = projLatLon(wpts[i].lat, wpts[i].lon);
        const p2 = projLatLon(wpts[i + 1].lat, wpts[i + 1].lon);
        ctx.strokeStyle = i + 1 === state.flightPlan.activeLegIndex ? '#f265ff' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = i + 1 === state.flightPlan.activeLegIndex ? 2.4 : 1.6;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw ADS-B traffic targets (Exact 15_traffic.png & ADS_B_System_Overview__GUID-9E3496C7!)
    const ownGsKt = state.telemetry.groundSpeedKt;
    const ownTrkRad = (ownGsKt >= 3 ? state.telemetry.trackTrueDeg : hdgDeg) * DEG2RAD;
    const ownVe = ownGsKt * Math.sin(ownTrkRad);
    const ownVn = ownGsKt * Math.cos(ownTrkRad);

    targets.forEach((tf, idx) => {
      if (tf.distNm > rangeNm * 1.15) return;
      const relBrgRad = (tf.brgDeg - hdgDeg) * DEG2RAD;
      const tx = cx + Math.sin(relBrgRad) * tf.distNm * pxPerNm;
      const ty = cy - Math.cos(relBrgRad) * tf.distNm * pxPerNm;
      const isTa = tf.threat === 'TA';
      const isSel = idx === selectedIdx;
      const col = isTa ? '#ffd000' : '#ffffff';

      if (motionMode !== 'Off') {
        const tfTrkRad = tf.trackDeg * DEG2RAD;
        const tfVe = tf.gsKt * Math.sin(tfTrkRad);
        const tfVn = tf.gsKt * Math.cos(tfTrkRad);
        const vecE = motionMode === 'Relative' ? tfVe - ownVe : tfVe;
        const vecN = motionMode === 'Relative' ? tfVn - ownVn : tfVn;
        const spdKt = Math.hypot(vecE, vecN);
        if (spdKt >= 5) {
          const vecBearingDeg = ((Math.atan2(vecE, vecN) * 180) / Math.PI + 360) % 360;
          const vecLen = Math.min(54, Math.max(10, ((spdKt / 3600) * motionDurSec) * pxPerNm));
          const relVecRad = (vecBearingDeg - hdgDeg) * DEG2RAD;
          ctx.strokeStyle = isTa ? '#ffd000' : motionMode === 'Relative' ? '#24e05a' : '#00e5ff';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx + Math.sin(relVecRad) * vecLen, ty - Math.cos(relVecRad) * vecLen);
          ctx.stroke();
        }
      }

      // Authentic Garmin AXIS Selected Target Cyan Halo Glow (ADS_B_System_Overview__GUID-9E3496C7!)
      if (isSel) {
        const halo = ctx.createRadialGradient(tx, ty, 3, tx, ty, 15);
        halo.addColorStop(0, 'rgba(0, 255, 255, 0.55)');
        halo.addColorStop(0.75, 'rgba(0, 210, 255, 0.28)');
        halo.addColorStop(1, 'rgba(0, 210, 255, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(tx, ty, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(tx, ty, 14, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(tx, ty);
      if (isTa) {
        ctx.fillStyle = '#ffd000';
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const relTrkRad = (tf.trackDeg - hdgDeg) * DEG2RAD;
        ctx.rotate(relTrkRad);
        ctx.fillStyle = tf.threat === 'PROXIMITY' ? '#ffffff' : '#000000';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(7, 7);
        ctx.lineTo(0, 3.5);
        ctx.lineTo(-7, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      const sign = tf.relAltHundreds >= 0 ? '+' : '-';
      const absH = String(Math.abs(tf.relAltHundreds)).padStart(2, '0');
      const arrow = tf.vsFpm > 250 ? '↑' : tf.vsFpm < -250 ? '↓' : '';
      const altText =
        targetAltMode === 'Absolute'
          ? `${String(Math.round(tf.altFt / 100)).padStart(3, '0')}${arrow}`
          : `${sign}${absH}${arrow}`;
      ctx.font = `500 17px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = col;
      ctx.fillText(altText, tx, ty - 14);
      if (showFlightIds) {
        ctx.font = `500 11px ${FONT}`;
        ctx.fillStyle = '#cfd4dc';
        ctx.fillText(tf.callsign, tx, ty + 20);
      }
      if (tf.groupCount > 1) {
        ctx.font = `700 10.5px ${FONT}`;
        ctx.fillStyle = '#00ffff';
        ctx.fillText(`×${tf.groupCount}`, tx + 16, ty + 4);
      }
    });

    // Crisp White Ownship Silhouette (Exact 15_traffic.png!)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 13);
    ctx.lineTo(cx + 2.8, cy - 3);
    ctx.lineTo(cx + 15, cy);
    ctx.lineTo(cx + 15, cy + 3.2);
    ctx.lineTo(cx + 2.8, cy + 2.8);
    ctx.lineTo(cx + 2.2, cy + 10);
    ctx.lineTo(cx + 6.5, cy + 12.5);
    ctx.lineTo(cx - 6.5, cy + 12.5);
    ctx.lineTo(cx - 2.2, cy + 10);
    ctx.lineTo(cx - 2.8, cy + 2.8);
    ctx.lineTo(cx - 15, cy + 3.2);
    ctx.lineTo(cx - 15, cy);
    ctx.lineTo(cx - 2.8, cy - 3);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }, [
    state.telemetry.headingTrueDeg,
    state.telemetry.groundSpeedKt,
    state.telemetry.trackTrueDeg,
    state.telemetry.latDeg,
    state.telemetry.lonDeg,
    state.flightPlan.waypoints,
    state.flightPlan.activeLegIndex,
    targets,
    rangeNm,
    motionMode,
    motionDurSec,
    targetAltMode,
    showFlightIds,
    showActiveFpl,
    selectedIdx,
    sizeTick,
  ]);

  // Compute live Closure Rate (KT) for Selected Target Bottom Strip (ADS_B_System_Overview__GUID-9E3496C7!)
  const selectedClosureKt = useMemo(() => {
    if (!selectedTarget) return 0;
    const ownGs = state.telemetry.groundSpeedKt;
    const ownTrk = (ownGs >= 3 ? state.telemetry.trackTrueDeg : state.telemetry.headingTrueDeg) * DEG2RAD;
    const tfTrk = selectedTarget.trackDeg * DEG2RAD;
    const vrE = selectedTarget.gsKt * Math.sin(tfTrk) - ownGs * Math.sin(ownTrk);
    const vrN = selectedTarget.gsKt * Math.cos(tfTrk) - ownGs * Math.cos(ownTrk);
    const brgRad = selectedTarget.brgDeg * DEG2RAD;
    return Math.round(vrE * -Math.sin(brgRad) + vrN * -Math.cos(brgRad));
  }, [selectedTarget, state.telemetry.groundSpeedKt, state.telemetry.trackTrueDeg, state.telemetry.headingTrueDeg]);

  const handleScopeTap = (ev: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || targets.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ev.clientX - rect.left;
    const clickY = ev.clientY - rect.top;
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.495;
    const outerR = Math.min(rect.width, rect.height) * 0.405;
    const pxPerNm = outerR / rangeNm;
    const hdgDeg = state.telemetry.headingTrueDeg;
    let bestIdx = -1;
    let bestDist = 28;
    targets.forEach((tf, idx) => {
      if (tf.distNm > rangeNm * 1.15) return;
      const relBrgRad = (tf.brgDeg - hdgDeg) * DEG2RAD;
      const tx = cx + Math.sin(relBrgRad) * tf.distNm * pxPerNm;
      const ty = cy - Math.cos(relBrgRad) * tf.distNm * pxPerNm;
      const d = Math.hypot(clickX - tx, clickY - ty);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    setSelectedIdx(bestIdx);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: '#000000' }}>
      {/* Exact 15_traffic.png Top Status Strip (Motion | Altitude Range | ADS-B | Cyan Next Target Key) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px 4px 12px',
          gap: '10px',
          flexShrink: 0,
        }}
      >
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flex: 1, maxWidth: '390px', paddingRight: '18px', cursor: 'pointer' }}
          onClick={() => setLocalMenuOpen(true)}
        >
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontSize: '14px', color: '#aeb5c0' }}>Motion</div>
            <div style={{ fontSize: '20px', color: '#ffffff', fontWeight: 500 }}>{motionMode}</div>
          </div>
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontSize: '14px', color: '#aeb5c0' }}>Altitude Range</div>
            <div style={{ fontSize: '20px', color: '#ffffff', fontWeight: 500 }}>{altRange}</div>
          </div>
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontSize: '14px', color: '#aeb5c0', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span>ADS-B</span>
              <svg width="16" height="14" viewBox="0 0 18 16">
                <circle cx="9" cy="11" r="1.8" fill="#aeb5c0" />
                <path d="M5.5 7.5 A5 5 0 0 1 12.5 7.5 M3 5 A8.5 8.5 0 0 1 15 5" fill="none" stroke="#aeb5c0" stroke-width="1.4" stroke-linecap="round" />
              </svg>
            </div>
            <div style={{ fontSize: '20px', color: '#ffffff', fontWeight: 500 }}>On</div>
          </div>
        </div>

        <button
          type="button"
          class="axis-pill-btn cyan-outline"
          style={{
            width: '100px',
            height: '54px',
            flexDirection: 'column',
            gap: '2px',
            padding: '4px',
            color: '#ffffff',
            background: 'linear-gradient(180deg, #272b31 0%, #16181c 100%)',
          }}
          onClick={() => {
            if (targets.length > 0) setSelectedIdx((i) => (i + 1) % targets.length);
          }}
        >
          <svg width="24" height="20" viewBox="0 0 24 20">
            <polygon points="3,5 17,9 9,17 8,10" fill="none" stroke="#ffffff" stroke-width="1.6" />
            <path d="M16 17V9M13.5 11.5L16 9l2.5 2.5" fill="none" stroke="#00ff88" stroke-width="2" />
          </svg>
          <span style={{ fontSize: '14px', fontWeight: 500 }}>Next Target</span>
        </button>
      </div>

      {/* Pure Black 360° Traffic Scope */}
      <div
        style={{ flex: 1, minHeight: 0, position: 'relative' }}
        onClick={(e) => handleScopeTap(e as unknown as MouseEvent)}
        onWheel={(e) => {
          e.preventDefault();
          const steps = [2, 6, 12, 24];
          const cur = steps.indexOf(rangeNm);
          const next = Math.max(0, Math.min(steps.length - 1, (cur < 0 ? 1 : cur) + (e.deltaY > 0 ? 1 : -1)));
          setRangeNm(steps[next]);
        }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block', cursor: 'pointer' }} />

        {/* Subtle Touch Range + Menu Controls (bottom-right, iPad friendly!) */}
        <div
          style={{ position: 'absolute', right: '8px', bottom: '8px', display: 'flex', gap: '4px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            class="axis-pill-btn"
            style={{ width: '28px', height: '26px', padding: 0, fontSize: '15px', background: 'rgba(20,22,26,0.82)' }}
            onClick={() => {
              const steps = [2, 6, 12, 24];
              const idx = steps.indexOf(rangeNm);
              if (idx > 0) setRangeNm(steps[idx - 1]);
            }}
            title="Zoom In"
          >
            +
          </button>
          <button
            type="button"
            class="axis-pill-btn"
            style={{ width: '28px', height: '26px', padding: 0, fontSize: '15px', background: 'rgba(20,22,26,0.82)' }}
            onClick={() => {
              const steps = [2, 6, 12, 24];
              const idx = steps.indexOf(rangeNm);
              if (idx >= 0 && idx < steps.length - 1) setRangeNm(steps[idx + 1]);
            }}
            title="Zoom Out"
          >
            −
          </button>
          <button
            type="button"
            class="axis-pill-btn"
            style={{ width: '28px', height: '26px', padding: 0, fontSize: '14px', background: 'rgba(20,22,26,0.82)' }}
            onClick={() => setLocalMenuOpen(true)}
            title="Traffic Menu"
          >
            ≡
          </button>
        </div>
      </div>

      {/* Exact ADS_B_System_Overview__GUID-9E3496C7 5-Column Selected Target Telemetry Bar */}
      {selectedTarget && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '0.85fr 1.15fr 1.15fr 0.75fr 1fr',
            gap: '6px',
            padding: '6px 12px 8px',
            background: '#050608',
            borderTop: '1px solid #1e222a',
            flexShrink: 0,
            alignItems: 'end',
          }}
        >
          <div style={{ lineHeight: 1.1 }}>
            <div style={{ fontSize: '12px', color: '#aeb5c0' }}>Range</div>
            <div style={{ fontSize: '18px', color: '#ffffff', fontWeight: 500 }}>
              {selectedTarget.distNm.toFixed(1)}
              <span style={{ fontSize: '11px', marginLeft: '1px' }}>NM</span>
            </div>
          </div>
          <div style={{ lineHeight: 1.1 }}>
            <div style={{ fontSize: '12px', color: '#aeb5c0' }}>Ground Speed</div>
            <div style={{ fontSize: '18px', color: '#ffffff', fontWeight: 500 }}>
              {Math.round(selectedTarget.gsKt)}
              <span style={{ fontSize: '11px', marginLeft: '1px' }}>KT</span>
            </div>
          </div>
          <div style={{ lineHeight: 1.1 }}>
            <div style={{ fontSize: '12px', color: '#aeb5c0' }}>Closure Rate</div>
            <div style={{ fontSize: '18px', color: selectedClosureKt > 80 ? '#ffd000' : '#ffffff', fontWeight: 500 }}>
              {selectedClosureKt >= 0 ? selectedClosureKt : `${selectedClosureKt}`}
              <span style={{ fontSize: '11px', marginLeft: '1px' }}>KT</span>
            </div>
          </div>
          <div style={{ lineHeight: 1.1 }}>
            <div style={{ fontSize: '12px', color: '#aeb5c0' }}>Track</div>
            <div style={{ fontSize: '18px', color: '#ffffff', fontWeight: 500 }}>
              {String(Math.round(selectedTarget.trackDeg) % 360).padStart(3, '0')}°
            </div>
          </div>
          <div style={{ lineHeight: 1.1, textAlign: 'right' }}>
            <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 600 }}>
              {selectedTarget.gsKt > 210 ? 'Large' : 'Light'}
            </div>
            <div style={{ fontSize: '13.5px', color: '#00ffff', fontWeight: 600, letterSpacing: '0.02em' }}>
              {selectedTarget.callsign || selectedTarget.id}
            </div>
          </div>
        </div>
      )}

      {/* Exact 16_traffic_menu.png Traffic Menu Modal (W=382, H=596, botGap=28) */}
      {menuOpen && (
        <div class="axis-right-modal-backdrop" onClick={closeMenu}>
          <div
            class="axis-trainer-modal"
            style={{ width: '382px', height: '596px', display: 'flex', flexDirection: 'column', padding: '10px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={closeMenu}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Traffic Menu</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-menu-stack" style={{ gap: '8px', flex: 1, overflowY: 'auto' }}>
              <div style={{ fontSize: '12.5px', color: '#cfd4dc', paddingLeft: '6px', marginBottom: '-4px' }}>Targets</div>
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row focused"
                  onClick={() => {
                    const order = ['Normal', 'Above', 'Below', 'Unrestricted'] as const;
                    setAltRange(order[(order.indexOf(altRange) + 1) % order.length]);
                  }}
                >
                  <span>Altitude Range</span>
                  <span class="axis-menu-row-val">{altRange}</span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    const order = ['Off', 'Absolute', 'Relative'] as const;
                    setMotionMode(order[(order.indexOf(motionMode) + 1) % order.length]);
                  }}
                >
                  <span>Motion Vector</span>
                  <span class="axis-menu-row-val">{motionMode}</span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => setMotionDurSec((d) => (d === 30 ? 60 : d === 60 ? 120 : 30))}
                >
                  <span>Motion Vector Duration</span>
                  <span class="axis-menu-row-val">
                    {motionDurSec}
                    <span style={{ fontSize: '12px' }}>SEC</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => setTargetAltMode((m) => (m === 'Relative' ? 'Absolute' : 'Relative'))}
                >
                  <span>Target Altitude</span>
                  <span class="axis-menu-row-val">{targetAltMode}</span>
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowFlightIds((v) => !v)}>
                  <span>Flight IDs</span>
                  <span class={`axis-toggle-pill ${showFlightIds ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setGroupSimilar((v) => !v)}>
                  <span>Group Similar Targets</span>
                  <span class={`axis-toggle-pill ${groupSimilar ? 'on' : ''}`} />
                </button>
              </div>

              <div style={{ fontSize: '12.5px', color: '#cfd4dc', paddingLeft: '6px', marginBottom: '-4px' }}>Map</div>
              <div class="axis-menu-group">
                <button type="button" class="axis-menu-row" onClick={() => setShowActiveFpl((v) => !v)}>
                  <span>Active Flight Plan</span>
                  <span class={`axis-toggle-pill ${showActiveFpl ? 'on' : ''}`} />
                </button>
              </div>

              {/* Exact 086_app_traffic__menu__scroll_p2.png System Group (ADS-B In | ADS-B Status | Test) */}
              <div style={{ fontSize: '12.5px', color: '#cfd4dc', paddingLeft: '6px', marginBottom: '-4px' }}>System</div>
              <div class="axis-menu-group">
                <button type="button" class="axis-menu-row" onClick={() => setAdsbInEnabled((v) => !v)}>
                  <span>ADS-B In</span>
                  <span class={`axis-toggle-pill ${adsbInEnabled ? 'on' : ''}`} />
                </button>
                <div class="axis-menu-row" style={{ cursor: 'default' }}>
                  <span>ADS-B Status</span>
                  <span class="axis-menu-row-val" style={{ color: adsbInEnabled ? '#3fe64a' : '#ffd000' }}>
                    {adsbInEnabled ? `OK (${targets.length} TFC)` : 'OFF'}
                  </span>
                </div>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => setTrafficTestActive((v) => !v)}
                >
                  <span>Test</span>
                  <span class="axis-menu-row-val">{trafficTestActive ? 'RUNNING' : 'READY'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Exact 24_emer_screen.png Garmin AXIS Emergency & Smart Glide™ Right-Pane Modal.
 */
export function EmerSmartGlideView({
  state,
  world,
  onCommand,
  onClose,
}: {
  state: AxisState;
  world: WorldSnapshot;
  onCommand: (cmd: DisplayCommand) => void;
  onClose?: () => void;
}) {
  const [candIdx, setCandIdx] = useState<number>(0);
  const [emerMenuOpen, setEmerMenuOpen] = useState<boolean>(false);
  const [smartGlideEnabled, setSmartGlideEnabled] = useState<boolean>(true);
  const [showApFuncs, setShowApFuncs] = useState<boolean>(true);
  const [circlingDir, setCirclingDir] = useState<'Left' | 'Right'>('Left');
  const t = state.telemetry;
  const vg = state.airframe.vSpeeds.vg;
  const sg = state.smartGlide;

  // Evaluate nearby airports by wind-adjusted glide range
  const candidates = useMemo(() => {
    const glideRatio = 9.0;
    const list: Array<{
      apt: WorldAirport;
      distNm: number;
      brgDeg: number;
      marginFt: number;
      reachable: boolean;
      score: number;
    }> = [];
    for (const apt of world.navdata.airports) {
      if (apt.type === 'heliport') continue;
      const dLat = (apt.lat - t.latDeg) * 60;
      const dLon = (apt.lon - t.lonDeg) * 60 * Math.cos(((apt.lat + t.latDeg) * 0.5) * DEG2RAD);
      const distNm = Math.hypot(dLat, dLon);
      const brgDeg = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
      const headwind = t.windSpeedKt * Math.cos((t.windDirTrueDeg - brgDeg) * DEG2RAD);
      const effGs = Math.max(25, vg - headwind);
      const effRatio = glideRatio * (effGs / vg);
      const altAbove = t.indicatedAltFt - (apt.elevFt || 0);
      const marginFt = Math.round(altAbove - (distNm * NM_TO_FT) / effRatio);
      const reachable = marginFt >= 300;
      const score =
        (reachable ? 5000 : 0) +
        marginFt * 0.5 +
        Math.min(400, (apt.longestRunwayFt || 2000) / 15) -
        distNm * 60;
      list.push({
        apt,
        distNm: Number(distNm.toFixed(1)),
        brgDeg: Math.round(brgDeg),
        marginFt,
        reachable,
        score,
      });
    }
    list.sort((a, b) => b.score - a.score);
    return list.slice(0, 8);
  }, [world.navdata.airports, t.latDeg, t.lonDeg, t.indicatedAltFt, t.windDirTrueDeg, t.windSpeedKt, vg]);

  const bestCandidate = candidates[candIdx % Math.max(1, candidates.length)] ?? null;
  const targetFreq = bestCandidate ? (bestCandidate.apt.towerMhz ?? bestCandidate.apt.ctafMhz) : null;
  const aglFt = Math.max(0, Math.round(t.radarAltFt));
  const brgRad = ((bestCandidate?.brgDeg ?? 30) - 90) * DEG2RAD;
  const lineX2 = 135 + Math.cos(brgRad) * 150;
  const lineY2 = 112 + Math.sin(brgRad) * 150;

  return (
    <div class="axis-right-modal-backdrop top-aligned" onClick={() => onClose?.()}>
      <div
        class="axis-trainer-modal"
        style={{ position: 'relative', width: '499px', height: '581px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
          <button type="button" class="axis-modal-back-btn" onClick={() => onClose?.()}>
            <svg width="24" height="20" viewBox="0 0 24 20">
              <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
            </svg>
          </button>
          <span class="axis-modal-title">Emergency</span>
          <button
            type="button"
            class="axis-modal-back-btn"
            style={{ padding: '0 2px', color: emerMenuOpen ? '#00ffff' : '#dfe4ec' }}
            onClick={() => setEmerMenuOpen((v) => !v)}
            title="Emergency Menu"
          >
            <svg width="26" height="20" viewBox="0 0 24 18" style={{ color: 'currentColor' }}>
              <line x1="2" y1="3" x2="22" y2="3" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              <line x1="2" y1="9" x2="22" y2="9" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              <line x1="2" y1="15" x2="22" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
          </button>
        </div>

        {/* Exact 021_top_emer__menu.png Emergency Menu Overlay */}
        {emerMenuOpen && (
          <div
            style={{
              position: 'absolute',
              inset: '54px 14px 14px 14px',
              zIndex: 20,
              background: '#16191f',
              border: '1.5px solid #48505c',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setEmerMenuOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Emergency Menu</span>
              <span style={{ width: '26px' }} />
            </div>
            <div class="axis-menu-stack">
              <div class="axis-menu-group">
                <button type="button" class="axis-menu-row focused" onClick={() => setSmartGlideEnabled((v) => !v)}>
                  <span>Smart Glide Enabled</span>
                  <span class={`axis-toggle-pill ${smartGlideEnabled ? 'on' : ''}`} />
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setShowApFuncs((v) => !v)}>
                  <span>Show Autopilot Functions</span>
                  <span class={`axis-toggle-pill ${showApFuncs ? 'on' : ''}`} />
                </button>
              </div>
              <div style={{ fontSize: '12.5px', color: '#cfd4dc', marginTop: '4px' }}>Smart Glide Circling Direction</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px', background: '#3a404a', borderRadius: '8px', overflow: 'hidden', border: '1px solid #484f58' }}>
                {(['Left', 'Right'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    style={{
                      height: '46px',
                      border: 'none',
                      fontSize: '16px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      color: '#ffffff',
                      background: circlingDir === dir ? 'linear-gradient(180deg, #2768d8 0%, #154090 100%)' : '#23262c',
                    }}
                    onClick={() => setCirclingDir(dir)}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Main 2-Column Body: Left 3 Action Keys | Right Nearest Airport + Glide Map + Position/AGL */}
        <div style={{ display: 'grid', gridTemplateColumns: '132px 1fr', gap: '12px', flex: 1, minHeight: 0 }}>
          {/* Left Column: Smart Glide / Activate 180° Turn / Level Mode */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <button
              type="button"
              class={`axis-pill-btn ${sg.active ? 'selected' : 'cyan-outline'}`}
              style={{
                height: '76px',
                flexDirection: 'column',
                gap: '4px',
                padding: '6px',
                background: sg.active
                  ? 'linear-gradient(180deg, #b81a7a 0%, #6d0d49 100%)'
                  : 'linear-gradient(180deg, #272b31 0%, #16181c 100%)',
                color: '#ffffff',
              }}
              onClick={() => {
                if (sg.active) {
                  onCommand({ type: 'SMART_GLIDE_DEACTIVATE' });
                } else if (bestCandidate) {
                  onCommand({
                    type: 'SMART_GLIDE_ACTIVATE',
                    airport: {
                      ident: bestCandidate.apt.ident,
                      name: bestCandidate.apt.name,
                      lat: bestCandidate.apt.lat,
                      lon: bestCandidate.apt.lon,
                      elevFt: bestCandidate.apt.elevFt,
                      ctafMhz: targetFreq,
                      distNm: bestCandidate.distNm,
                      brgDeg: bestCandidate.brgDeg,
                      marginFt: bestCandidate.marginFt,
                    },
                  });
                }
              }}
            >
              <svg width="32" height="22" viewBox="0 0 32 20">
                <path d="M5 10 L18 7 L28 11 L16 12 Z" fill="#9ea5b0" />
                <path d="M4 15 Q16 17 28 14" fill="none" stroke="#62b4ff" stroke-width="1.6" />
              </svg>
              <span style={{ fontSize: '15px', fontWeight: 500, color: sg.active ? '#ffffff' : '#9ea5b0' }}>
                {sg.active ? 'Glide Active' : 'Smart Glide'}
              </span>
            </button>

            <button
              type="button"
              class="axis-pill-btn"
              style={{
                height: '76px',
                flexDirection: 'column',
                gap: '0px',
                padding: '6px',
                fontSize: '18px',
                fontWeight: 500,
                lineHeight: 1.15,
              }}
              onClick={() => {
                const recip = Math.round((t.headingMagDeg + 180) % 360) || 360;
                onCommand({ type: 'BUG_SET_HDG', headingDeg: recip });
                onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'HDG' });
              }}
            >
              <span>Activate</span>
              <span>180° Turn</span>
            </button>

            <button
              type="button"
              class="axis-pill-btn"
              style={{ height: '76px', fontSize: '18px', fontWeight: 500 }}
              onClick={() => onCommand({ type: 'AFCS_PRESS_LVL' })}
            >
              Level Mode
            </button>
          </div>

          {/* Right Column: Nearest Airport + Olive-Green Glide Map + Current Position / AGL */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div style={{ lineHeight: 1.15 }}>
                <div style={{ fontSize: '12px', color: '#cfd4dc' }}>Nearest Airport</div>
                <div style={{ fontSize: '19px', fontWeight: 500, color: '#ffffff' }}>
                  {bestCandidate?.apt.ident ?? '----'}
                </div>
              </div>
              <span
                style={{
                  width: '16px',
                  height: '16px',
                  borderRadius: '50%',
                  background: bestCandidate?.apt.towered ? '#2986ff' : '#c8429e',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginLeft: 'auto',
                }}
              >
                <span style={{ width: '9px', height: '2px', background: '#ffffff' }} />
              </span>
              <button
                type="button"
                class="axis-pill-btn"
                style={{
                  width: '104px',
                  height: '52px',
                  flexDirection: 'column',
                  gap: '0px',
                  fontSize: '15px',
                  fontWeight: 500,
                  color: '#9ea5b0',
                  lineHeight: 1.12,
                }}
                onClick={() => setCandIdx((i) => i + 1)}
              >
                <span>Change</span>
                <span>Airport</span>
              </button>
            </div>

            {/* Olive-Green Garmin Smart Glide Mini-Map (Exact 24_emer_screen.png!) */}
            <div
              style={{
                position: 'relative',
                flex: 1,
                minHeight: '260px',
                borderRadius: '8px',
                overflow: 'hidden',
                background: '#486b24',
                border: '1px solid #2e401a',
              }}
            >
              <svg width="100%" height="100%" viewBox="0 0 270 224" preserveAspectRatio="xMidYMid slice">
                {/* Dashed bearing line to nearest airport */}
                <line
                  x1="135"
                  y1="112"
                  x2={lineX2}
                  y2={lineY2}
                  stroke="#ffffff"
                  stroke-width="2.2"
                  stroke-dasharray="7 5"
                />
                {/* Glide range circle */}
                <circle cx="135" cy="112" r="58" fill="none" stroke="#ffffff" stroke-width="2" />
                <circle cx="135" cy="112" r="59.5" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="1.2" />

                {/* Ownship silhouette */}
                <g transform="translate(135, 112)">
                  <path
                    d="M0,-12 L2.5,-3 L14,0 L14,3 L2.5,2.5 L2,9 L6,11.5 L-6,11.5 L-2,9 L-2.5,2.5 L-14,3 L-14,0 L-2.5,-3 Z"
                    fill="#ffffff"
                    stroke="#000000"
                    stroke-width="1.2"
                  />
                </g>

                {/* Auto 250FT range pill */}
                <rect x="70" y="132" width="48" height="32" rx="4" fill="rgba(16, 18, 22, 0.88)" />
                <text x="94" y="145" text-anchor="middle" fill="#cfd4dc" font-size="11.5" font-weight="500">
                  Auto
                </text>
                <text x="94" y="159" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="600">
                  {Math.max(250, Math.round(aglFt / 50) * 50)}FT
                </text>
              </svg>

              {/* Top-Left North Arrow (absolute overlay so aspect slicing NEVER clips it!) */}
              <svg
                width="24"
                height="28"
                viewBox="0 0 26 30"
                style={{ position: 'absolute', top: '8px', left: '10px', pointerEvents: 'none' }}
              >
                <polygon points="13,2 24,27 13,21 2,27" fill="#ffffff" stroke="#000000" stroke-width="2" />
                <text x="13" y="19" text-anchor="middle" fill="#000000" font-size="11" font-weight="800">
                  N
                </text>
              </svg>

              {/* Bottom-left dark cursor button */}
              <div
                style={{
                  position: 'absolute',
                  left: '8px',
                  bottom: '8px',
                  width: '34px',
                  height: '34px',
                  borderRadius: '7px',
                  background: 'rgba(18, 20, 24, 0.84)',
                  border: '1px solid #3c424b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 20 20">
                  <polygon points="3,10 17,3 11,17 9,11" fill="none" stroke="#cfd4dc" stroke-width="1.7" />
                </svg>
              </div>
            </div>

            {/* Current Position + AGL Row (Exact 24_emer_screen.png: "6.4NM S of W16"!) */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', lineHeight: 1.18 }}>
              <div>
                <div style={{ fontSize: '12px', color: '#cfd4dc' }}>Current Position</div>
                <div style={{ fontSize: '16px', color: '#ffffff', fontWeight: 500 }}>
                  {bestCandidate ? `${bestCandidate.distNm.toFixed(1)}` : '--.-'}
                  <span style={{ fontSize: '11px', color: '#cfd4dc' }}>NM</span>{' '}
                  {bestCandidate
                    ? `${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((bestCandidate.brgDeg + 180) % 360) / 45) % 8]} of ${bestCandidate.apt.ident}`
                    : 'from ----'}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '12px', color: '#cfd4dc' }}>AGL</div>
                <div style={{ fontSize: '16px', color: '#ffffff', fontWeight: 500 }}>
                  {aglFt}
                  <span style={{ fontSize: '11px', color: '#cfd4dc' }}>FT</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Divider + 3 Quick Emergency Buttons (EMER COM 121.500 | CTAF | Transponder 7700) */}
        <div
          style={{
            borderTop: '1px solid #30343c',
            marginTop: '12px',
            paddingTop: '10px',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            gap: '10px',
          }}
        >
          <button
            type="button"
            class="axis-pill-btn"
            style={{ height: '58px', flexDirection: 'column', gap: '1px', padding: '4px' }}
            onClick={() => {
              onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: 121500 });
              onCommand({ type: 'COM_SWAP', radio: 1 });
            }}
          >
            <span style={{ fontSize: '12.5px', color: '#cfd4dc', fontWeight: 500 }}>EMER COM</span>
            <span style={{ fontSize: '18px', fontWeight: 500 }}>121.500</span>
          </button>

          <button
            type="button"
            class="axis-pill-btn"
            style={{ height: '58px', flexDirection: 'column', gap: '1px', padding: '4px' }}
            onClick={() => {
              if (targetFreq) {
                onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: Math.round(targetFreq * 1000) });
              }
            }}
          >
            <span style={{ fontSize: '12.5px', color: '#cfd4dc', fontWeight: 500 }}>
              {bestCandidate?.apt.ident ?? 'APT'} {bestCandidate?.apt.towerMhz ? 'TWR' : 'CTAF'}
            </span>
            <span style={{ fontSize: '18px', fontWeight: 500 }}>
              {targetFreq ? targetFreq.toFixed(3) : '122.900'}
            </span>
          </button>

          <button
            type="button"
            class="axis-pill-btn"
            style={{ height: '58px', flexDirection: 'column', gap: '1px', padding: '4px' }}
            onClick={() => {
              onCommand({ type: 'XPDR_SET_CODE', code: 7700 });
              onCommand({ type: 'XPDR_SET_MODE', mode: 'ALT' });
            }}
          >
            <span style={{ fontSize: '12.5px', color: '#cfd4dc', fontWeight: 500 }}>Transponder</span>
            <span style={{ fontSize: '18px', fontWeight: 500 }}>7700</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 4-Place Garmin AXIS Audio Panel Modal (COM1/2 MIC & MON, NAV1/2, Split COM, MKR, ICS Isolate,
 * plus authentic Cockpit Aural Alerts, Voice Callouts, Alert Volume & Test Callout).
 */
export function AudioPanelModal({
  state,
  onClose,
  onCommand,
  audioSettings,
  onUpdateAudioSettings,
  onTestCallout,
}: {
  state: AxisState;
  onClose: () => void;
  onCommand: (cmd: DisplayCommand) => void;
  audioSettings?: AxisAudioSettings;
  onUpdateAudioSettings?: (patch: Partial<AxisAudioSettings>) => void;
  onTestCallout?: () => void;
}) {
  const au = state.audio;
  const [audio3d, setAudio3d] = useState<boolean>(true);
  const [testFlash, setTestFlash] = useState<boolean>(false);
  return (
    <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
      <div
        class="axis-trainer-modal"
        style={{ width: '448px', maxWidth: '94vw', maxHeight: '90vh', overflowY: 'auto', padding: '12px 14px 14px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="axis-modal-topbar">
          <button type="button" class="axis-modal-back-btn" onClick={onClose}>
            <svg width="24" height="20" viewBox="0 0 24 20">
              <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
            </svg>
          </button>
          <span class="axis-modal-title">Audio Panel (4-Place ICS)</span>
          <span style={{ width: '24px' }} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
          <button
            type="button"
            class={`axis-pill-btn ${au.com1Mic ? 'selected' : ''}`}
            style={{ height: '46px', fontSize: '15px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com1Mic: true } })}
          >
            COM 1 MIC {au.com1Mic ? '● TX' : ''}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.com2Mic ? 'selected' : ''}`}
            style={{ height: '46px', fontSize: '15px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com2Mic: true } })}
          >
            COM 2 MIC {au.com2Mic ? '● TX' : ''}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.com1Mon ? 'cyan-outline' : ''}`}
            style={{ height: '44px', fontSize: '14.5px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com1Mon: !au.com1Mon } })}
          >
            COM 1 MON {au.com1Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.com2Mon ? 'cyan-outline' : ''}`}
            style={{ height: '44px', fontSize: '14.5px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com2Mon: !au.com2Mon } })}
          >
            COM 2 MON {au.com2Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.nav1Mon ? 'cyan-outline' : ''}`}
            style={{ height: '44px', fontSize: '14.5px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { nav1Mon: !au.nav1Mon } })}
          >
            NAV 1 AUDIO {au.nav1Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.nav2Mon ? 'cyan-outline' : ''}`}
            style={{ height: '44px', fontSize: '14.5px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { nav2Mon: !au.nav2Mon } })}
          >
            NAV 2 AUDIO {au.nav2Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.splitCom ? 'selected' : ''}`}
            style={{ height: '44px', fontSize: '14.5px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { splitCom: !au.splitCom } })}
          >
            SPLIT COM {au.splitCom ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.mkrMute ? 'selected' : ''}`}
            style={{ height: '44px', fontSize: '14.5px' }}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { mkrMute: !au.mkrMute } })}
          >
            MKR {au.mkrMute ? 'MUTED' : 'ACTIVE'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${audio3d ? 'cyan-outline' : ''}`}
            style={{ height: '42px', fontSize: '14px', gridColumn: '1 / -1' }}
            onClick={() => setAudio3d((v) => !v)}
          >
            3D AUDIO SPATIAL {audio3d ? 'ON' : 'OFF'}
          </button>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--axis-muted)', fontWeight: 700, marginBottom: '6px' }}>
          INTERCOM ISOLATION
        </div>
        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
          {(['ALL', 'PILOT', 'CREW'] as const).map((iso) => (
            <button
              key={iso}
              type="button"
              class={`axis-pill-btn ${au.icsIsolate === iso ? 'selected' : ''}`}
              style={{ flex: 1, height: '42px', fontSize: '14.5px' }}
              onClick={() => onCommand({ type: 'AUDIO_SET', patch: { icsIsolate: iso } })}
            >
              {iso}
            </button>
          ))}
        </div>

        {audioSettings && onUpdateAudioSettings && (
          <div
            style={{
              borderTop: '1px solid #30343c',
              paddingTop: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', color: 'var(--axis-muted)', fontWeight: 700 }}>
                COCKPIT AURAL ALERTS &amp; VOICE CALLOUTS
              </span>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: audioSettings.enabled ? '#3fe64a' : '#ffbe00',
                }}
              >
                {audioSettings.enabled ? 'ACTIVE' : 'MUTED'}
              </span>
            </div>

            <AxisSlider
              label="Alert Volume"
              value={audioSettings.volumePct}
              min={0}
              max={100}
              step={5}
              onChange={(v) => onUpdateAudioSettings({ volumePct: v })}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '7px' }}>
              <button
                type="button"
                class={`axis-pill-btn ${audioSettings.enabled ? 'cyan-outline' : ''}`}
                style={{ height: '42px', fontSize: '13.5px', fontWeight: 600 }}
                onClick={() => onUpdateAudioSettings({ enabled: !audioSettings.enabled })}
              >
                Alerts {audioSettings.enabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                class={`axis-pill-btn ${audioSettings.voiceCallouts ? 'cyan-outline' : ''}`}
                style={{ height: '42px', fontSize: '13.5px', fontWeight: 600 }}
                onClick={() => onUpdateAudioSettings({ voiceCallouts: !audioSettings.voiceCallouts })}
              >
                Voice {audioSettings.voiceCallouts ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                class={`axis-pill-btn ${testFlash ? 'selected' : ''}`}
                style={{ height: '42px', fontSize: '13.5px', fontWeight: 600 }}
                onClick={() => {
                  onTestCallout?.();
                  setTestFlash(true);
                  window.setTimeout(() => setTestFlash(false), 900);
                }}
              >
                {testFlash ? 'Playing…' : 'Test Callout'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
