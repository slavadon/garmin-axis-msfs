import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, MetarReport, WorldAirport } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';

const DEG2RAD = Math.PI / 180;
const NM_TO_FT = 6076.115;
const FONT = 'Roboto, "Segoe UI", Arial, sans-serif';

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
 * Live NOAA METAR & TAF Weather App for nearby ICAO stations.
 */
export function WeatherAppView({ world }: { state: AxisState; world: WorldSnapshot }) {
  const [selectedIcao, setSelectedIcao] = useState<string | null>(null);
  const reports = world.weather ?? [];
  const active = reports.find((r) => r.icao === selectedIcao) ?? reports[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
      <div class="axis-card" style={{ padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '12px', fontWeight: 700, color: '#ffffff' }}>LIVE METAR / TAF (NOAA AWC)</span>
        <span style={{ fontSize: '11px', color: 'var(--axis-cyan)', fontWeight: 700 }}>
          {reports.length} STATIONS
        </span>
      </div>

      {/* Station Selector Pills */}
      {reports.length > 0 && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {reports.map((r) => {
            const isSel = active?.icao === r.icao;
            const c = catColor(r.flightCategory);
            return (
              <button
                key={r.icao}
                type="button"
                class={`axis-pill-btn ${isSel ? 'selected' : ''}`}
                style={{ padding: '5px 9px', fontSize: '11.5px', gap: '5px' }}
                onClick={() => setSelectedIcao(r.icao)}
              >
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: c }} />
                <span>{r.icao}</span>
              </button>
            );
          })}
        </div>
      )}

      {active ? (
        <>
          <div class="axis-card active" style={{ padding: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#ffffff' }}>{active.icao}</div>
              <span
                style={{
                  background: catColor(active.flightCategory),
                  color: active.flightCategory === 'VFR' ? '#000000' : '#ffffff',
                  padding: '2px 10px',
                  borderRadius: '4px',
                  fontSize: '12px',
                  fontWeight: 900,
                }}
              >
                {active.flightCategory}
              </span>
            </div>

            {/* Decoded Weather Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '8px' }}>
              <div style={{ background: '#0a0c10', padding: '6px', borderRadius: '6px' }}>
                <div style={{ fontSize: '9.5px', color: 'var(--axis-muted)' }}>WIND</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>
                  {active.windSpdKt === 0
                    ? 'CALM'
                    : `${active.windDirDeg !== null ? String(active.windDirDeg).padStart(3, '0') : 'VRB'}°/${active.windSpdKt ?? '--'}KT`}
                </div>
              </div>
              <div style={{ background: '#0a0c10', padding: '6px', borderRadius: '6px' }}>
                <div style={{ fontSize: '9.5px', color: 'var(--axis-muted)' }}>VISIB</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>
                  {active.visibSm ? `${active.visibSm} SM` : '--'}
                </div>
              </div>
              <div style={{ background: '#0a0c10', padding: '6px', borderRadius: '6px' }}>
                <div style={{ fontSize: '9.5px', color: 'var(--axis-muted)' }}>ALTIM</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#00ffff' }}>
                  {active.altimInHg ? `${active.altimInHg.toFixed(2)} IN` : '--'}
                </div>
              </div>
              <div style={{ background: '#0a0c10', padding: '6px', borderRadius: '6px' }}>
                <div style={{ fontSize: '9.5px', color: 'var(--axis-muted)' }}>TEMP / DEW</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>
                  {active.tempC !== null ? `${Math.round(active.tempC)}°` : '--'} /{' '}
                  {active.dewpC !== null ? `${Math.round(active.dewpC)}°` : '--'}
                </div>
              </div>
            </div>

            <div
              style={{
                background: '#05070a',
                border: '1px solid #2b313a',
                borderRadius: '6px',
                padding: '7px 9px',
                fontFamily: 'monospace',
                fontSize: '11.5px',
                color: '#d8e4f2',
                lineHeight: 1.4,
              }}
            >
              {active.rawOb}
            </div>
          </div>

          {active.tafRaw && (
            <div class="axis-card" style={{ padding: '9px 10px' }}>
              <div class="axis-card-header">
                <span>TERMINAL AERODROME FORECAST (TAF)</span>
              </div>
              <div
                style={{
                  background: '#05070a',
                  border: '1px solid #2b313a',
                  borderRadius: '6px',
                  padding: '7px 9px',
                  fontFamily: 'monospace',
                  fontSize: '11px',
                  color: '#c0d4ec',
                  lineHeight: 1.4,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {active.tafRaw}
              </div>
            </div>
          )}
        </>
      ) : (
        <div class="axis-card" style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>
          Fetching live NOAA METAR / TAF observations for nearby ICAO airports...
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated Garmin AXIS 360° ADS-B Traffic Scope with TargetTrend Velocity Vectors.
 */
export function TrafficAppView({ state, world }: { state: AxisState; world: WorldSnapshot }) {
  const [rangeNm, setRangeNm] = useState<number>(12);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targets = world.traffic ?? [];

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
    const cy = h * 0.52;
    const outerR = Math.min(w, h) * 0.42;
    const pxPerNm = outerR / rangeNm;
    const hdgDeg = state.telemetry.headingTrueDeg;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#04070d';
    ctx.fillRect(0, 0, w, h);

    // Inner & outer dashed Garmin traffic range rings
    for (const frac of [0.5, 1.0]) {
      ctx.strokeStyle = frac === 1 ? '#5e738c' : '#314054';
      ctx.lineWidth = frac === 1 ? 1.5 : 1;
      ctx.setLineDash(frac === 1 ? [] : [4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 12 clock-position tick marks around outer ring
    for (let i = 0; i < 12; i++) {
      const a = (i * 30 - 90) * DEG2RAD;
      ctx.strokeStyle = '#758aa6';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (outerR - 6), cy + Math.sin(a) * (outerR - 6));
      ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
      ctx.stroke();
    }

    // Range labels
    ctx.font = `700 10.5px ${FONT}`;
    ctx.fillStyle = '#00ffff';
    ctx.textAlign = 'left';
    ctx.fillText(`${rangeNm}NM`, cx - outerR + 6, cy - outerR + 14);
    ctx.fillStyle = '#8fa3bc';
    ctx.fillText(`${(rangeNm / 2).toFixed(rangeNm < 4 ? 1 : 0)}NM`, cx + 4, cy - outerR * 0.5 + 12);

    // Draw ADS-B traffic targets relative to ownship heading (Heading-Up scope!)
    for (const tf of targets) {
      if (tf.distNm > rangeNm * 1.15) continue;
      const relBrgRad = (tf.brgDeg - hdgDeg) * DEG2RAD;
      const tx = cx + Math.sin(relBrgRad) * tf.distNm * pxPerNm;
      const ty = cy - Math.cos(relBrgRad) * tf.distNm * pxPerNm;
      const isTa = tf.threat === 'TA';
      const col = isTa ? '#ffd000' : '#00e5ff';

      // TargetTrend 60s velocity vector
      const vecLen = Math.min(44, Math.max(12, (tf.gsKt / 60) * pxPerNm));
      const relTrkRad = (tf.trackDeg - hdgDeg) * DEG2RAD;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + Math.sin(relTrkRad) * vecLen, ty - Math.cos(relTrkRad) * vecLen);
      ctx.stroke();

      ctx.save();
      ctx.translate(tx, ty);
      if (isTa) {
        ctx.fillStyle = '#ffd000';
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.rotate(relTrkRad);
        ctx.fillStyle = tf.threat === 'PROXIMITY' ? '#00e5ff' : '#041a2b';
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(6, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-6, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      const sign = tf.relAltHundreds >= 0 ? '+' : '-';
      const absH = String(Math.abs(tf.relAltHundreds)).padStart(2, '0');
      const arrow = tf.vsFpm > 250 ? '↑' : tf.vsFpm < -250 ? '↓' : '';
      ctx.font = `700 10.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = col;
      ctx.fillText(`${sign}${absH}${arrow}`, tx, ty - 11);
      ctx.font = `600 9px ${FONT}`;
      ctx.fillStyle = '#c8d6e8';
      ctx.fillText(tf.callsign, tx, ty + 16);
    }

    // Ownship symbol at center
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 11);
    ctx.lineTo(cx + 2.5, cy - 3);
    ctx.lineTo(cx + 11, cy);
    ctx.lineTo(cx + 11, cy + 2.5);
    ctx.lineTo(cx + 2.5, cy + 2.5);
    ctx.lineTo(cx + 2, cy + 9);
    ctx.lineTo(cx + 5, cy + 11);
    ctx.lineTo(cx - 5, cy + 11);
    ctx.lineTo(cx - 2, cy + 9);
    ctx.lineTo(cx - 2.5, cy + 2.5);
    ctx.lineTo(cx - 11, cy + 2.5);
    ctx.lineTo(cx - 11, cy);
    ctx.lineTo(cx - 2.5, cy - 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [state, targets, rangeNm]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
        <span style={{ fontSize: '12px', fontWeight: 700, color: '#ffffff' }}>
          ADS-B TRAFFIC ({targets.length} TARGETS)
        </span>
        <div style={{ display: 'flex', gap: '5px' }}>
          {[2, 6, 12, 24].map((r) => (
            <button
              key={r}
              type="button"
              class={`axis-pill-btn ${rangeNm === r ? 'selected' : ''}`}
              style={{ padding: '4px 8px', fontSize: '11px' }}
              onClick={() => setRangeNm(r)}
            >
              {r}NM
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: '210px',
          borderRadius: '8px',
          overflow: 'hidden',
          border: '1px solid #2b3442',
          background: '#04070d',
        }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      </div>

      <div style={{ maxHeight: '110px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {targets.slice(0, 5).map((tf) => (
          <div
            key={tf.id}
            class="axis-card"
            style={{
              padding: '5px 9px',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '11.5px',
              borderColor: tf.threat === 'TA' ? '#ffd000' : undefined,
            }}
          >
            <strong style={{ color: tf.threat === 'TA' ? '#ffd000' : '#00e5ff' }}>{tf.callsign}</strong>
            <span>{tf.distNm.toFixed(1)} NM · {String(tf.brgDeg).padStart(3, '0')}°</span>
            <span>{tf.altFt} FT ({tf.relAltHundreds >= 0 ? '+' : ''}{tf.relAltHundreds * 100})</span>
            <span>{tf.gsKt} KT</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Garmin AXIS Emergency & Smart Glide™ App.
 */
export function EmerSmartGlideView({
  state,
  world,
  onCommand,
}: {
  state: AxisState;
  world: WorldSnapshot;
  onCommand: (cmd: DisplayCommand) => void;
}) {
  const t = state.telemetry;
  const vg = state.airframe.vSpeeds.vg;
  const sg = state.smartGlide;

  // Evaluate nearby airports by wind-adjusted glide range
  const bestCandidate = useMemo(() => {
    const glideRatio = 9.0;
    let best: { apt: WorldAirport; distNm: number; brgDeg: number; marginFt: number; reachable: boolean; score: number } | null = null;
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
      const score = (reachable ? 5000 : 0) + marginFt * 0.5 + Math.min(400, (apt.longestRunwayFt || 2000) / 15) - distNm * 60;
      if (!best || score > best.score) {
        best = { apt, distNm: Number(distNm.toFixed(1)), brgDeg: Math.round(brgDeg), marginFt, reachable, score };
      }
    }
    return best;
  }, [world.navdata.airports, t.latDeg, t.lonDeg, t.indicatedAltFt, t.windDirTrueDeg, t.windSpeedKt, vg]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
      <div
        class="axis-card"
        style={{
          borderColor: sg.active ? '#ff2df7' : '#ff3b30',
          background: sg.active ? 'rgba(54, 10, 56, 0.85)' : 'rgba(42, 10, 12, 0.85)',
          padding: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '15px', fontWeight: 900, color: '#ffffff' }}>
            {sg.active ? 'SMART GLIDE™ ACTIVE' : 'GARMIN SMART GLIDE™'}
          </span>
          <span style={{ fontSize: '12px', fontWeight: 800, color: '#00ffff' }}>Vg {vg} KT</span>
        </div>

        {sg.active ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '18px', fontWeight: 900, color: '#ff8cff' }}>
              D→ {sg.targetIdent} · {sg.targetName}
            </div>
            <div style={{ fontSize: '12px', color: '#e4e8ee' }}>
              AFCS coupled to <strong>GPS + IAS {sg.bestGlideKt} KT</strong> · CTAF{' '}
              <strong>{sg.ctafMhz ? sg.ctafMhz.toFixed(3) : '---'}</strong> loaded to COM1 STBY
            </div>
            <button
              type="button"
              class="axis-pill-btn danger"
              style={{ padding: '10px', fontWeight: 800 }}
              onClick={() => onCommand({ type: 'SMART_GLIDE_DEACTIVATE' })}
            >
              Deactivate Smart Glide
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {bestCandidate ? (
              <div style={{ fontSize: '12.5px', color: '#e4e8ee' }}>
                Optimal Airport: <strong style={{ color: '#00ffff' }}>{bestCandidate.apt.ident}</strong> (
                {bestCandidate.apt.name}) · {bestCandidate.distNm} NM · BRG{' '}
                {String(bestCandidate.brgDeg).padStart(3, '0')}° · Est Margin{' '}
                <strong style={{ color: bestCandidate.reachable ? '#27db27' : '#ffd000' }}>
                  {bestCandidate.marginFt >= 0 ? '+' : ''}
                  {bestCandidate.marginFt} FT
                </strong>
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>Loading nearby airport database...</div>
            )}

            <button
              type="button"
              class="axis-pill-btn selected"
              style={{
                padding: '12px',
                fontSize: '15px',
                fontWeight: 900,
                background: 'linear-gradient(180deg, #d91e88 0%, #8c0f56 100%)',
                borderColor: '#ff7aff',
              }}
              disabled={!bestCandidate}
              onClick={() => {
                if (!bestCandidate) return;
                onCommand({
                  type: 'SMART_GLIDE_ACTIVATE',
                  airport: {
                    ident: bestCandidate.apt.ident,
                    name: bestCandidate.apt.name,
                    lat: bestCandidate.apt.lat,
                    lon: bestCandidate.apt.lon,
                    elevFt: bestCandidate.apt.elevFt,
                    ctafMhz: bestCandidate.apt.towerMhz ?? bestCandidate.apt.ctafMhz,
                    distNm: bestCandidate.distNm,
                    brgDeg: bestCandidate.brgDeg,
                    marginFt: bestCandidate.marginFt,
                  },
                });
              }}
            >
              ACTIVATE SMART GLIDE™ → {bestCandidate?.apt.ident ?? '---'}
            </button>
          </div>
        )}
      </div>

      {/* 1-Tap Emergency Radio, Squawk & Level Actions */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <button
          type="button"
          class="axis-pill-btn danger"
          style={{ padding: '12px', fontSize: '13.5px', fontWeight: 800 }}
          onClick={() => {
            onCommand({ type: 'XPDR_SET_CODE', code: 7700 });
            onCommand({ type: 'XPDR_SET_MODE', mode: 'ALT' });
          }}
        >
          SQUAWK 7700 (EMER)
        </button>

        <button
          type="button"
          class="axis-pill-btn danger"
          style={{ padding: '12px', fontSize: '13.5px', fontWeight: 800 }}
          onClick={() => {
            onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: 121500 });
            onCommand({ type: 'COM_SWAP', radio: 1 });
          }}
        >
          TUNE 121.500 GUARD
        </button>

        <button
          type="button"
          class="axis-pill-btn selected"
          style={{ padding: '12px', fontSize: '13.5px', fontWeight: 800, gridColumn: 'span 2' }}
          onClick={() => onCommand({ type: 'AFCS_PRESS_LVL' })}
        >
          BLUE LVL — WINGS LEVEL &amp; 0 FPM RECOVERY
        </button>
      </div>
    </div>
  );
}

/**
 * 4-Place Garmin AXIS Audio Panel Modal (COM1/2 MIC & MON, NAV1/2, Split COM, MKR, ICS Isolate).
 */
export function AudioPanelModal({
  state,
  onClose,
  onCommand,
}: {
  state: AxisState;
  onClose: () => void;
  onCommand: (cmd: DisplayCommand) => void;
}) {
  const au = state.audio;
  return (
    <div class="axis-modal-backdrop" onClick={onClose}>
      <div class="axis-trainer-modal" style={{ width: '92%', maxWidth: '410px' }} onClick={(e) => e.stopPropagation()}>
        <div class="axis-modal-topbar">
          <button type="button" class="axis-modal-back-btn" onClick={onClose}>
            <svg width="22" height="18" viewBox="0 0 24 20">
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
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com1Mic: true } })}
          >
            COM 1 MIC {au.com1Mic ? '● TX' : ''}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.com2Mic ? 'selected' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com2Mic: true } })}
          >
            COM 2 MIC {au.com2Mic ? '● TX' : ''}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.com1Mon ? 'cyan-outline' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com1Mon: !au.com1Mon } })}
          >
            COM 1 MON {au.com1Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.com2Mon ? 'cyan-outline' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { com2Mon: !au.com2Mon } })}
          >
            COM 2 MON {au.com2Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.nav1Mon ? 'cyan-outline' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { nav1Mon: !au.nav1Mon } })}
          >
            NAV 1 AUDIO {au.nav1Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.nav2Mon ? 'cyan-outline' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { nav2Mon: !au.nav2Mon } })}
          >
            NAV 2 AUDIO {au.nav2Mon ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.splitCom ? 'selected' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { splitCom: !au.splitCom } })}
          >
            SPLIT COM {au.splitCom ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${au.mkrMute ? 'selected' : ''}`}
            onClick={() => onCommand({ type: 'AUDIO_SET', patch: { mkrMute: !au.mkrMute } })}
          >
            MKR {au.mkrMute ? 'MUTED' : 'ACTIVE'}
          </button>
        </div>

        <div style={{ fontSize: '11px', color: 'var(--axis-muted)', fontWeight: 700, marginBottom: '6px' }}>
          INTERCOM ISOLATION
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          {(['ALL', 'PILOT', 'CREW'] as const).map((iso) => (
            <button
              key={iso}
              type="button"
              class={`axis-pill-btn ${au.icsIsolate === iso ? 'selected' : ''}`}
              style={{ flex: 1 }}
              onClick={() => onCommand({ type: 'AUDIO_SET', patch: { icsIsolate: iso } })}
            >
              {iso}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
