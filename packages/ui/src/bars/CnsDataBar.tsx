import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, DisplayId, TransponderMode } from '@axis/protocol';
import type { ConnectionStatus } from '../transport/wsClient.js';
import type { WorldSnapshot } from '../world/worldDataStore.js';

export interface CnsDataBarProps {
  state: AxisState;
  displayId: DisplayId;
  connectionStatus: ConnectionStatus;
  latencyMs: number | null;
  onCommand: (cmd: DisplayCommand) => void;
  world?: WorldSnapshot;
  auditScreen?: string | null;
}

function lookupComStation(khz: number, world?: WorldSnapshot, ownLat?: number, ownLon?: number): string | null {
  if (khz === 121500) return 'GUARD EMER';
  if (khz === 122800 || khz === 122950) return 'UNICOM';
  const mhz = khz / 1000;
  const airports = world?.navdata?.airports;
  if (airports && airports.length > 0) {
    const hasPos = typeof ownLat === 'number' && typeof ownLon === 'number' && Number.isFinite(ownLat) && Number.isFinite(ownLon);
    const cosLat = hasPos ? Math.max(0.2, Math.cos((ownLat * Math.PI) / 180)) : 1;
    let bestLabel: string | null = null;
    let bestDistNm = 80; // Only match VHF stations within ~80 NM VHF line-of-sight of ownship
    for (const apt of airports) {
      let label: string | null = null;
      if (apt.atisMhz !== null && Math.abs(apt.atisMhz - mhz) < 0.004) label = `${apt.ident} ATIS`;
      else if (apt.towerMhz !== null && Math.abs(apt.towerMhz - mhz) < 0.004) label = `${apt.ident} TWR`;
      else if (apt.ctafMhz !== null && Math.abs(apt.ctafMhz - mhz) < 0.004) label = `${apt.ident} CTAF`;
      if (!label) continue;
      if (!hasPos) return label;
      const dLat = (apt.lat - ownLat) * 60;
      const dLon = (apt.lon - ownLon) * 60 * cosLat;
      const distNm = Math.hypot(dLat, dLon);
      if (distNm < bestDistNm) {
        bestDistNm = distNm;
        bestLabel = label;
      }
    }
    return bestLabel;
  }
  return null;
}

type TuneModal =
  | null
  | { kind: 'COM'; radio: 1 | 2 }
  | { kind: 'NAV'; radio: 1 | 2 }
  | { kind: 'XPDR' };

function formatComMhz(khz: number): string {
  return (khz / 1000).toFixed(3);
}

function formatNavMhz(khz: number): string {
  return (khz / 1000).toFixed(2);
}

function padDeg(deg: number): string {
  const n = ((Math.round(deg) % 360) + 360) % 360;
  return String(n === 0 ? 360 : n).padStart(3, '0');
}

export function CnsDataBar({
  state,
  displayId,
  connectionStatus,
  latencyMs,
  onCommand,
  world,
  auditScreen = null,
}: CnsDataBarProps) {
  const [modal, setModal] = useState<TuneModal>(() =>
    auditScreen === 'com_tune'
      ? { kind: 'COM', radio: 1 }
      : auditScreen === 'nav_tune'
        ? { kind: 'NAV', radio: 1 }
        : auditScreen === 'xpdr_tune'
          ? { kind: 'XPDR' }
          : null
  );
  const [digits, setDigits] = useState<string>('');
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [findTab, setFindTab] = useState<'NEAREST' | 'FPL' | 'PRESETS'>('NEAREST');
  const [flightIdOpen, setFlightIdOpen] = useState<boolean>(false);
  const [radioMenuOpen, setRadioMenuOpen] = useState<boolean>(false);
  const [comSpacing833, setComSpacing833] = useState<boolean>(false);
  const [flightId, setFlightId] = useState<string>(() => {
    try {
      return window.localStorage.getItem('axis_flight_id') ?? '';
    } catch {
      return '';
    }
  });
  const [flightIdDraft, setFlightIdDraft] = useState<string>('');
  const [com1Vol, setCom1Vol] = useState<number>(80);
  const [com2Vol, setCom2Vol] = useState<number>(80);
  const [nav1Vol, setNav1Vol] = useState<number>(50);
  const [nav2Vol, setNav2Vol] = useState<number>(50);
  const [com1Squelch, setCom1Squelch] = useState<boolean>(true);
  const [com2Squelch, setCom2Squelch] = useState<boolean>(true);
  const [leftFieldIdx, setLeftFieldIdx] = useState<number>(0);
  const [rightFieldIdx, setRightFieldIdx] = useState<number>(0);

  const r = state.telemetry.radios;
  const disp = state.displays[displayId];

  const openModal = (next: TuneModal) => {
    setDigits('');
    setFindOpen(false);
    setFlightIdOpen(false);
    setRadioMenuOpen(false);
    setModal(next);
  };

  const saveFlightId = (val: string) => {
    const clean = val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    setFlightId(clean);
    try {
      window.localStorage.setItem('axis_flight_id', clean);
    } catch {
      /* ignore storage errors in restricted contexts */
    }
    setFlightIdOpen(false);
  };

  const pushDigit = (d: string) => {
    setDigits((prev) => {
      if (!modal) return prev;
      if (modal.kind === 'XPDR') {
        if (d < '0' || d > '7' || prev.length >= 4) return prev;
        return prev + d;
      }
      if (prev.length >= 6) return prev;
      return prev + d;
    });
  };

  const commitModal = (andSwap = false) => {
    if (!modal) return;
    if (modal.kind === 'XPDR') {
      if (digits.length === 4) {
        onCommand({ type: 'XPDR_SET_CODE', code: parseInt(digits, 10) });
      }
      setModal(null);
      return;
    }

    const padded = digits.padEnd(6, '0');
    const rawKhz = parseInt(padded, 10);
    const maxComKhz = comSpacing833 ? 136990 : 136975;
    const khz =
      modal.kind === 'COM'
        ? comSpacing833
          ? Math.round(rawKhz / 5) * 5
          : Math.round(rawKhz / 25) * 25
        : rawKhz;
    if (modal.kind === 'COM' && khz >= 118000 && khz <= maxComKhz) {
      onCommand({ type: 'COM_SET_STANDBY', radio: modal.radio, freqKhz: khz });
      if (andSwap) onCommand({ type: 'COM_SWAP', radio: modal.radio });
    } else if (modal.kind === 'NAV' && khz >= 108000 && khz <= 117950) {
      onCommand({ type: 'NAV_SET_STANDBY', radio: modal.radio, freqKhz: khz });
      if (andSwap) onCommand({ type: 'NAV_SWAP', radio: modal.radio });
    }
    setModal(null);
  };

  const cycleXpdrMode = () => {
    const order: TransponderMode[] = ['STBY', 'ON', 'ALT', 'GND'];
    const idx = order.indexOf(r.xpdrMode);
    onCommand({ type: 'XPDR_SET_MODE', mode: order[(idx + 1) % order.length] });
  };

  const simTag =
    connectionStatus !== 'connected'
      ? 'OFFLINE'
      : state.telemetry.simSource === 'msfs'
        ? latencyMs !== null
          ? `MSFS ${latencyMs}ms`
          : 'MSFS'
        : state.telemetry.simSource === 'mock'
          ? 'MOCK'
          : 'WAIT';

  const com1Open = modal?.kind === 'COM' && modal.radio === 1;
  const com2Open = modal?.kind === 'COM' && modal.radio === 2;
  const nav1Open = modal?.kind === 'NAV' && modal.radio === 1;
  const xpdrOpen = modal?.kind === 'XPDR';

  const currentModalDisplay = (() => {
    if (!modal) return '';
    if (modal.kind === 'XPDR') {
      return digits.length > 0 ? digits.padEnd(4, '_') : String(r.xpdrCode).padStart(4, '0');
    }
    if (digits.length === 0) {
      if (modal.kind === 'COM') {
        return formatComMhz(modal.radio === 1 ? r.com1StandbyKhz : r.com2StandbyKhz);
      }
      return formatNavMhz(modal.radio === 1 ? r.nav1StandbyKhz : r.nav2StandbyKhz);
    }
    return digits.length <= 3
      ? `${digits.padEnd(3, '_')}.___`
      : `${digits.slice(0, 3)}.${digits.slice(3).padEnd(3, '_')}`;
  })();

  return (
    <>
      <header class="axis-cns-bar" aria-label="Garmin AXIS CNS & Data Bar">
        {/* 1. EMER Button (Blue Triangle with white !) */}
        <button
          type="button"
          class="axis-top-key axis-emer-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'EMER' })}
          title="Emergency / Smart Glide"
        >
          <svg width="30" height="27" viewBox="0 0 28 24">
            <defs>
              <linearGradient id="axisEmerGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#38d4ff" />
                <stop offset="100%" stop-color="#0b5fd6" />
              </linearGradient>
            </defs>
            <polygon points="14,1 27,23 1,23" fill="url(#axisEmerGrad)" />
            <rect x="12.6" y="7" width="2.8" height="8.5" rx="1" fill="#ffffff" />
            <circle cx="14" cy="19" r="1.7" fill="#ffffff" />
          </svg>
          <span>EMER</span>
        </button>

        {/* 2. COM 1 Active | Standby Joined Pill */}
        <div class="axis-com1-pair">
          <button
            type="button"
            class="axis-com1-half"
            onClick={() => onCommand({ type: 'COM_SWAP', radio: 1 })}
            title="Tap to swap COM 1 Active / Standby"
          >
            <div class="axis-key-subrow">
              <span>COM 1</span>
              {r.com1Tx && <span style={{ color: '#00ff00', fontWeight: 700 }}>TX</span>}
            </div>
            <div class="axis-freq-big white">{formatComMhz(r.com1ActiveKhz)}</div>
            {lookupComStation(r.com1ActiveKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg) && (
              <div class="axis-key-station">{lookupComStation(r.com1ActiveKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg)}</div>
            )}
          </button>

          <div class="axis-com1-divider" />

          <button
            type="button"
            class={`axis-com1-half ${com1Open ? 'axis-blue-active-pill' : ''}`}
            onClick={() => openModal({ kind: 'COM', radio: 1 })}
            title="Tap to tune COM 1 Standby"
          >
            <div class="axis-key-subrow">
              <span>STANDBY</span>
            </div>
            <div class="axis-freq-big cyan">{formatComMhz(r.com1StandbyKhz)}</div>
            {lookupComStation(r.com1StandbyKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg) && (
              <div class="axis-key-station">{lookupComStation(r.com1StandbyKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg)}</div>
            )}
          </button>
        </div>

        {/* 3. NAV 1 Pill (Highlights cobalt-blue with cyan standby badge when NAV 1 Standby modal is open — exact 28_baro_touch.png!) */}
        <button
          type="button"
          class={`axis-top-key axis-nav-key ${nav1Open ? 'axis-blue-active-pill' : ''}`}
          onClick={() => openModal({ kind: 'NAV', radio: 1 })}
          onContextMenu={(e) => {
            e.preventDefault();
            onCommand({ type: 'NAV_SWAP', radio: 1 });
          }}
          title="Tap to tune NAV 1 (right-click swaps)"
        >
          <div class="axis-key-subrow">
            <span>NAV 1</span>
          </div>
          <div class="axis-freq-big white" style={nav1Open ? { fontSize: '20px', lineHeight: 0.98 } : undefined}>
            {formatNavMhz(r.nav1ActiveKhz)}
          </div>
          {nav1Open && (
            <div
              style={{
                background: '#00ffff',
                color: '#000000',
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '0 6px',
                borderRadius: '2px',
                lineHeight: 1.08,
              }}
            >
              {formatNavMhz(r.nav1StandbyKhz)}
            </div>
          )}
        </button>

        {/* 4. Center Configurable Data Bar (Tap left/right cells to cycle Pilot's Guide Table 2 fields!) */}
        <div class="axis-databar">
          <div
            class="axis-databar-cell"
            style={{ cursor: 'pointer' }}
            onClick={() => setLeftFieldIdx((i) => (i + 1) % 4)}
            title="Tap to cycle Data Bar field (GS / DIS / ETE / FOB)"
          >
            {leftFieldIdx === 0 ? (
              <>
                <span class="axis-databar-lbl">GS</span>
                <span class="axis-databar-val">
                  {Math.round(state.telemetry.groundSpeedKt)}
                  <span class="unit">KT</span>
                </span>
              </>
            ) : leftFieldIdx === 1 ? (
              <>
                <span class="axis-databar-lbl">DIS</span>
                <span class="axis-databar-val">
                  {state.flightPlan.nav.disNm !== null ? state.flightPlan.nav.disNm.toFixed(1) : '--.-'}
                  <span class="unit">NM</span>
                </span>
              </>
            ) : leftFieldIdx === 2 ? (
              <>
                <span class="axis-databar-lbl">ETE</span>
                <span class="axis-databar-val">
                  {state.flightPlan.nav.eteSec !== null
                    ? `${String(Math.floor(state.flightPlan.nav.eteSec / 60)).padStart(2, '0')}:${String(state.flightPlan.nav.eteSec % 60).padStart(2, '0')}`
                    : '--:--'}
                </span>
              </>
            ) : (
              <>
                <span class="axis-databar-lbl">FOB</span>
                <span class="axis-databar-val">
                  {state.eis.fuel.fuelRemainingGal.toFixed(1)}
                  <span class="unit">GAL</span>
                </span>
              </>
            )}
          </div>

          <div class="axis-databar-cell">
            <span class="axis-databar-lbl">DTK to Next</span>
            <span class="axis-databar-val">
              {state.flightPlan.nav.dtkDeg !== null ? `${padDeg(state.flightPlan.nav.dtkDeg)}°` : '---°'}
            </span>
            <span class="axis-databar-sub">
              {state.flightPlan.nav.activeIdent ?? '----'}
            </span>
          </div>

          <div
            class="axis-databar-cell"
            style={{ cursor: 'pointer' }}
            onClick={() => setRightFieldIdx((i) => (i + 1) % 3)}
            title="Tap to cycle Data Bar field (TRK / XTK / ENDUR)"
          >
            {rightFieldIdx === 0 ? (
              <>
                <span class="axis-databar-lbl">TRK</span>
                <span class="axis-databar-val">
                  {padDeg(
                    state.telemetry.groundSpeedKt >= 3
                      ? state.telemetry.trackTrueDeg -
                          (state.telemetry.headingTrueDeg - state.telemetry.headingMagDeg)
                      : state.telemetry.headingMagDeg
                  )}°
                </span>
              </>
            ) : rightFieldIdx === 1 ? (
              <>
                <span class="axis-databar-lbl">XTK</span>
                <span class="axis-databar-val">
                  {Math.abs(state.flightPlan.nav.xtkNm).toFixed(2)}
                  <span class="unit">NM</span>
                </span>
              </>
            ) : (
              <>
                <span class="axis-databar-lbl">ENDUR</span>
                <span class="axis-databar-val">
                  {state.eis.fuel.enduranceSec !== null
                    ? `${String(Math.floor(state.eis.fuel.enduranceSec / 3600)).padStart(2, '0')}:${String(Math.floor((state.eis.fuel.enduranceSec % 3600) / 60)).padStart(2, '0')}`
                    : '--:--'}
                </span>
              </>
            )}
          </div>
        </div>

        {/* 5. Joined Transponder | IDENT Pill (Exact 11_map.png + Transponder_Controls Layout!) */}
        <div class="axis-xpdr-pair">
          <button
            type="button"
            class={`axis-xpdr-main-btn ${xpdrOpen ? 'axis-blue-active-pill' : ''}`}
            onClick={() => openModal({ kind: 'XPDR' })}
            title="Tap to open Transponder Control"
          >
            <div class="axis-xpdr-toprow">
              <span style={{ color: '#c4cad4', fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.02em' }}>
                {flightId}
              </span>
              {(r.xpdrMode === 'ALT' || r.xpdrMode === 'ON') && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '13px',
                    height: '13px',
                    borderRadius: '50%',
                    border: '1.2px solid #28e028',
                    color: '#28e028',
                    fontSize: '9px',
                    fontWeight: 800,
                    lineHeight: 1,
                  }}
                  title="Transponder Active Reply"
                >
                  R
                </span>
              )}
            </div>
            <div class="axis-xpdr-botrow">
              <span
                class="axis-xpdr-code"
                style={{ color: r.xpdrMode === 'ALT' || r.xpdrMode === 'ON' ? '#28e028' : '#ffffff' }}
              >
                {String(r.xpdrCode).padStart(4, '0')}
              </span>
              <span
                class="axis-xpdr-mode"
                style={{ color: r.xpdrMode === 'ALT' || r.xpdrMode === 'ON' ? '#28e028' : '#d0d5dd' }}
              >
                {r.xpdrMode}
              </span>
            </div>
          </button>
          <div class="axis-com1-divider" />
          <button
            type="button"
            class="axis-ident-btn"
            style={{ color: r.xpdrIdent ? '#00ffff' : '#8e949c' }}
            onClick={() => onCommand({ type: 'XPDR_IDENT' })}
            title="Transponder IDENT"
          >
            IDENT
          </button>
        </div>

        {/* 6. COM 2 Active | Standby Joined Pill */}
        <div class="axis-com1-pair">
          <button
            type="button"
            class="axis-com1-half"
            onClick={() => onCommand({ type: 'COM_SWAP', radio: 2 })}
            title="Tap to swap COM 2 Active / Standby"
          >
            <div class="axis-key-subrow">
              <span>COM 2</span>
              {r.com2Tx && <span style={{ color: '#00ff00', fontWeight: 700 }}>TX</span>}
            </div>
            <div class="axis-freq-big white">{formatComMhz(r.com2ActiveKhz)}</div>
            {lookupComStation(r.com2ActiveKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg) && (
              <div class="axis-key-station">{lookupComStation(r.com2ActiveKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg)}</div>
            )}
          </button>

          <div class="axis-com1-divider" />

          <button
            type="button"
            class={`axis-com1-half ${com2Open ? 'axis-blue-active-pill' : ''}`}
            onClick={() => openModal({ kind: 'COM', radio: 2 })}
            title="Tap to tune COM 2 Standby"
          >
            <div class="axis-key-subrow">
              <span>STANDBY</span>
            </div>
            <div class="axis-freq-big cyan">{formatComMhz(r.com2StandbyKhz)}</div>
            {lookupComStation(r.com2StandbyKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg) && (
              <div class="axis-key-station">{lookupComStation(r.com2StandbyKhz, world, state.telemetry.latDeg, state.telemetry.lonDeg)}</div>
            )}
          </button>
        </div>

        {/* 7. Split / Full Toggle Key (Exact 11_map.png & 01_full_pfd.png Icons!) */}
        <button
          type="button"
          class="axis-top-key axis-split-key"
          onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_SPLIT', displayId })}
          title="Toggle Split / Full Screen"
        >
          {disp.splitScreen ? (
            <svg width="26" height="24" viewBox="0 0 24 22">
              <rect x="2" y="1.5" width="20" height="19" rx="2.5" fill="#1b1e23" stroke="#b0b8c4" stroke-width="1.4" />
              <path
                d="M6.5 15.5 L17.5 6.5 M12.2 6.5 H17.5 V11.8 M11.8 15.5 H6.5 V10.2"
                fill="none"
                stroke="#38c8ff"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          ) : (
            <svg width="26" height="24" viewBox="0 0 24 22">
              <rect x="2" y="1.5" width="20" height="19" rx="2.5" fill="#181b20" stroke="#b0b8c4" stroke-width="1.4" />
              <rect x="3.5" y="3" width="8.5" height="16" rx="1.2" fill="#2d8be8" />
              <line x1="12.5" y1="1.5" x2="12.5" y2="20.5" stroke="#d8dde6" stroke-width="1.5" />
            </svg>
          )}
          <span>{disp.splitScreen ? 'Full' : 'Split'}</span>
        </button>
      </header>

      {/* Authentic Garmin AXIS Circular-Keypad Tuning Modal (Matches 05_com_tune.png, 23_nav1_tune.png & 06_xpdr_tune.png!) */}
      {modal && (
        <div class="axis-right-modal-backdrop tune-aligned" onClick={() => setModal(null)}>
          <div
            class="axis-trainer-modal"
            style={{
              width: modal.kind === 'XPDR' ? '491px' : '444px',
              height: modal.kind === 'XPDR' ? '366px' : '536px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '10px 14px 14px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Title Bar with Curved Back Arrow & Hamburger Menu Icon */}
            <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
              <button
                type="button"
                class="axis-modal-back-btn"
                onClick={() => {
                  if (radioMenuOpen) setRadioMenuOpen(false);
                  else if (findOpen) setFindOpen(false);
                  else if (flightIdOpen) setFlightIdOpen(false);
                  else setModal(null);
                }}
                title="Back"
              >
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path
                    d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z"
                    fill="#ffffff"
                  />
                </svg>
              </button>
              <span class="axis-modal-title">
                {radioMenuOpen
                  ? modal.kind === 'XPDR'
                    ? 'Transponder Options'
                    : `${modal.kind} ${modal.radio} Options`
                  : flightIdOpen
                  ? 'Flight ID'
                  : findOpen && modal.kind !== 'XPDR'
                    ? `Find ${modal.kind} ${modal.radio} Frequency`
                    : modal.kind === 'XPDR'
                      ? 'Transponder Control'
                      : `${modal.kind} ${modal.radio} Standby${modal.kind === 'COM' && comSpacing833 ? ' (8.33)' : ''}`}
              </span>
              <button
                type="button"
                class="axis-modal-back-btn"
                style={{ padding: '0 2px', color: radioMenuOpen ? '#00ffff' : '#dfe4ec' }}
                onClick={() => {
                  setFindOpen(false);
                  setFlightIdOpen(false);
                  setRadioMenuOpen((v) => !v);
                }}
                title="Radio / Transponder Options"
              >
                <svg width="22" height="18" viewBox="0 0 24 18" style={{ width: '22px', height: '18px' }}>
                  <line x1="2" y1="3" x2="22" y2="3" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                  <line x1="2" y1="9" x2="22" y2="9" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                  <line x1="2" y1="15" x2="22" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                </svg>
              </button>
            </div>

            {radioMenuOpen ? (
              <div class="axis-menu-stack" style={{ flex: 1, overflowY: 'auto' }}>
                {modal.kind === 'COM' && (
                  <div class="axis-menu-group">
                    <button
                      type="button"
                      class="axis-menu-row focused"
                      onClick={() => setComSpacing833((v) => !v)}
                    >
                      <span>Channel Spacing</span>
                      <span class="axis-menu-row-val">{comSpacing833 ? '8.33 kHz' : '25 kHz'}</span>
                    </button>
                    <button
                      type="button"
                      class="axis-menu-row"
                      onClick={() => {
                        onCommand({ type: 'COM_SET_STANDBY', radio: modal.radio, freqKhz: 121500 });
                        setRadioMenuOpen(false);
                      }}
                    >
                      <span>Load Emergency Guard</span>
                      <span class="axis-menu-row-val">121.500</span>
                    </button>
                    <button
                      type="button"
                      class="axis-menu-row"
                      onClick={() => {
                        onCommand({ type: 'COM_SWAP', radio: modal.radio });
                        setRadioMenuOpen(false);
                      }}
                    >
                      <span>Swap Active / Standby</span>
                      <span class="axis-menu-row-val">XFER</span>
                    </button>
                  </div>
                )}
                {modal.kind === 'NAV' && (
                  <div class="axis-menu-group">
                    <button
                      type="button"
                      class="axis-menu-row focused"
                      onClick={() => {
                        onCommand({
                          type: 'AUDIO_SET',
                          patch:
                            modal.radio === 1
                              ? { nav1Mon: !state.audio.nav1Mon }
                              : { nav2Mon: !state.audio.nav2Mon },
                        });
                      }}
                    >
                      <span>Morse Audio ID</span>
                      <span
                        class={`axis-toggle-pill ${
                          (modal.radio === 1 ? state.audio.nav1Mon : state.audio.nav2Mon) ? 'on' : ''
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      class="axis-menu-row"
                      onClick={() => {
                        setRadioMenuOpen(false);
                        setFindOpen(true);
                      }}
                    >
                      <span>Find Nearest VOR / ILS</span>
                      <span class="axis-menu-row-val">FIND</span>
                    </button>
                  </div>
                )}
                {modal.kind === 'XPDR' && (
                  <div class="axis-menu-group">
                    <button
                      type="button"
                      class="axis-menu-row focused"
                      onClick={() => {
                        onCommand({ type: 'XPDR_SET_CODE', code: 1200 });
                        setRadioMenuOpen(false);
                        setModal(null);
                      }}
                    >
                      <span>VFR (North America)</span>
                      <span class="axis-menu-row-val">1200</span>
                    </button>
                    <button
                      type="button"
                      class="axis-menu-row"
                      onClick={() => {
                        onCommand({ type: 'XPDR_SET_CODE', code: 7000 });
                        setRadioMenuOpen(false);
                        setModal(null);
                      }}
                    >
                      <span>VFR (Europe / ICAO)</span>
                      <span class="axis-menu-row-val">7000</span>
                    </button>
                    <button
                      type="button"
                      class="axis-menu-row"
                      onClick={() => {
                        onCommand({ type: 'XPDR_SET_CODE', code: 7600 });
                        setRadioMenuOpen(false);
                        setModal(null);
                      }}
                    >
                      <span>Lost Communications</span>
                      <span class="axis-menu-row-val" style={{ color: '#ffd400' }}>7600</span>
                    </button>
                    <button
                      type="button"
                      class="axis-menu-row"
                      onClick={() => {
                        onCommand({ type: 'XPDR_SET_CODE', code: 7700 });
                        setRadioMenuOpen(false);
                        setModal(null);
                      }}
                    >
                      <span>Emergency Squawk</span>
                      <span class="axis-menu-row-val" style={{ color: '#ff5252' }}>7700</span>
                    </button>
                  </div>
                )}
              </div>
            ) : modal.kind === 'XPDR' && flightIdOpen ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
                <div class="axis-cyan-readout" style={{ marginTop: '4px', fontSize: '28px', letterSpacing: '0.08em' }}>
                  {flightIdDraft || '--------'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                  {['N172SP', 'N182T', 'N12345', 'VFR172'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      class={`axis-pill-btn ${flightIdDraft === preset ? 'active-cyan' : ''}`}
                      style={{ height: '48px', fontSize: '15px', fontWeight: 600 }}
                      onClick={() => setFlightIdDraft(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={8}
                  value={flightIdDraft}
                  placeholder="Enter Tail / Callsign (e.g. N172SP)"
                  onInput={(ev) =>
                    setFlightIdDraft((ev.currentTarget as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  style={{
                    height: '44px',
                    background: '#0a0c10',
                    border: '1.5px solid #3c4452',
                    borderRadius: '7px',
                    color: '#00ffff',
                    fontSize: '18px',
                    fontWeight: 600,
                    padding: '0 12px',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: 'auto' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '54px', fontSize: '17px' }}
                    onClick={() => saveFlightId('')}
                  >
                    Clear ID
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ height: '54px', fontSize: '17px', fontWeight: 600 }}
                    onClick={() => saveFlightId(flightIdDraft)}
                  >
                    ↵ Save Flight ID
                  </button>
                </div>
              </div>
            ) : modal.kind === 'XPDR' ? (
              /* Exact 06_xpdr_tune.png Octal Layout */
              <div class="axis-tune-body" style={{ gridTemplateColumns: '1fr 148px' }}>
                <div class="axis-tune-left" style={{ justifyContent: 'space-between' }}>
                  <div class="axis-cyan-readout" style={{ marginTop: '6px', marginBottom: '10px' }}>
                    {currentModalDisplay}
                  </div>
                  <div class="axis-octal-grid">
                    {['0', '1', '2', '3', '4', '5', '6', '7'].map((d) => (
                      <button key={d} type="button" class="axis-circle-key" onClick={() => pushDigit(d)}>
                        {d}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '10px', marginTop: '12px', width: '100%' }}>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ flex: 1, height: '64px', flexDirection: 'column', gap: '0px', padding: '4px' }}
                      onClick={() => {
                        onCommand({ type: 'XPDR_SET_CODE', code: 1200 });
                        setModal(null);
                      }}
                    >
                      <span style={{ fontSize: '12px', color: '#cfd4dc', fontWeight: 500 }}>VFR</span>
                      <span style={{ fontSize: '21px', fontWeight: 500, lineHeight: 1.05 }}>1200</span>
                    </button>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{
                        flex: 1,
                        height: '64px',
                        fontSize: '18px',
                        fontWeight: 500,
                        color: r.xpdrIdent ? '#00ffff' : '#cfd4dc',
                      }}
                      onClick={() => {
                        onCommand({ type: 'XPDR_IDENT' });
                        setModal(null);
                      }}
                    >
                      IDENT
                    </button>
                  </div>
                </div>

                <div class="axis-tune-right" style={{ justifyContent: 'space-between' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '62px' }}
                    onClick={() => setDigits((p) => p.slice(0, -1))}
                    title="Backspace"
                  >
                    <svg width="46" height="28" viewBox="0 0 36 24">
                      <path
                        d="M11 3 H32 A2 2 0 0 1 34 5 V19 A2 2 0 0 1 32 21 H11 L2 12 Z"
                        fill="#ffffff"
                      />
                      <path
                        d="M16 8 L25 16 M25 8 L16 16"
                        stroke="#181a1e"
                        stroke-width="2.8"
                        stroke-linecap="round"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '62px', flexDirection: 'column', gap: '0px', padding: '4px', color: flightId ? '#ffffff' : '#8e949c', fontWeight: 500 }}
                    onClick={() => {
                      setFlightIdDraft(flightId);
                      setFlightIdOpen(true);
                    }}
                    title="Edit ADS-B / Transponder Flight ID"
                  >
                    <span style={{ fontSize: flightId ? '12px' : '15px', color: '#cfd4dc' }}>Flight ID</span>
                    {flightId && <span style={{ fontSize: '16px', color: 'var(--axis-cyan)', lineHeight: 1.05 }}>{flightId}</span>}
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '62px', flexDirection: 'column', gap: '0px', padding: '4px' }}
                    onClick={cycleXpdrMode}
                  >
                    <span style={{ fontSize: '12px', color: '#cfd4dc', fontWeight: 500 }}>Mode</span>
                    <span style={{ fontSize: '19px', color: 'var(--axis-cyan)', fontWeight: 500, lineHeight: 1.05 }}>
                      {r.xpdrMode}
                    </span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ height: '62px', color: '#ffffff', padding: '4px 8px' }}
                    onClick={() => commitModal(false)}
                  >
                    <svg width="86" height="28" viewBox="0 0 86 28">
                      <text x="48" y="12" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="500">
                        Enter
                      </text>
                      <path
                        d="M72 10 V19 H22 M31 14 L20 19 L31 24"
                        fill="none"
                        stroke="#ffffff"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            ) : findOpen ? (
              /* Exact 005_top_com1_stby__find.png 3-Tab Vertical Frequency Finder (Nearest | Flight Plan | Presets!) */
              <div class="axis-vtab-wrap" style={{ flex: 1, minHeight: 0 }}>
                <div class="axis-vtab-body" style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px', overflowY: 'auto' }}>
                {modal.kind === 'COM' ? (
                  <>
                    {(() => {
                      const entries: Array<{ ident: string; role: string; khz: number; dist?: number }> = [];
                      if (findTab === 'PRESETS') {
                        entries.push(
                          { ident: 'GUARD', role: 'EMER', khz: 121500 },
                          { ident: 'FLIGHT WATCH', role: 'EFAS', khz: 122000 },
                          { ident: 'FSS', role: 'RADIO', khz: 122200 },
                          { ident: 'AIR-TO-AIR', role: 'COM', khz: 122750 },
                          { ident: 'UNICOM', role: 'CTAF', khz: 122800 },
                          { ident: 'MULTICOM', role: 'CTAF', khz: 122900 },
                          { ident: 'UNICOM 2', role: 'CTAF', khz: 123000 }
                        );
                      } else if (findTab === 'FPL') {
                        const fplIdents = new Set(state.flightPlan.waypoints.map((w) => w.ident));
                        for (const apt of world?.navdata?.airports ?? []) {
                          if (!fplIdents.has(apt.ident)) continue;
                          if (apt.atisMhz) entries.push({ ident: apt.ident, role: 'ATIS', khz: Math.round(apt.atisMhz * 1000), dist: apt.distanceNm });
                          if (apt.towerMhz) entries.push({ ident: apt.ident, role: 'TWR', khz: Math.round(apt.towerMhz * 1000), dist: apt.distanceNm });
                          if (apt.ctafMhz) entries.push({ ident: apt.ident, role: 'CTAF', khz: Math.round(apt.ctafMhz * 1000), dist: apt.distanceNm });
                        }
                        if (entries.length === 0) {
                          entries.push({ ident: 'GUARD', role: 'EMER', khz: 121500 });
                        }
                      } else {
                        for (const apt of (world?.navdata?.airports ?? []).slice(0, 14)) {
                          if (apt.atisMhz) entries.push({ ident: apt.ident, role: 'ATIS', khz: Math.round(apt.atisMhz * 1000), dist: apt.distanceNm });
                          if (apt.towerMhz) entries.push({ ident: apt.ident, role: 'TWR', khz: Math.round(apt.towerMhz * 1000), dist: apt.distanceNm });
                          if (apt.ctafMhz) entries.push({ ident: apt.ident, role: 'CTAF', khz: Math.round(apt.ctafMhz * 1000), dist: apt.distanceNm });
                        }
                        entries.push({ ident: 'GUARD', role: 'EMER', khz: 121500 });
                        entries.push({ ident: 'UNICOM', role: 'CTAF', khz: 122800 });
                      }
                      return entries.slice(0, 18).map((item, idx) => (
                        <div
                          key={`${item.ident}-${item.role}-${idx}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            background: 'linear-gradient(180deg, #27292e 0%, #17191d 100%)',
                            border: '1px solid #353942',
                            borderRadius: '7px',
                            padding: '7px 9px',
                            gap: '6px',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '15px', fontWeight: 600, color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {item.ident} <span style={{ color: '#9ea6b2', fontSize: '12px' }}>{item.role}</span>
                            </div>
                            {item.dist !== undefined && (
                              <div style={{ fontSize: '11px', color: '#8e96a2' }}>{item.dist.toFixed(1)} NM</div>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '5px', alignItems: 'center', flexShrink: 0 }}>
                            <button
                              type="button"
                              class="axis-pill-btn"
                              style={{ height: '36px', padding: '0 9px', fontSize: '15px', color: '#00ffff' }}
                              onClick={() => {
                                onCommand({ type: 'COM_SET_STANDBY', radio: modal.radio, freqKhz: item.khz });
                                setFindOpen(false);
                                setModal(null);
                              }}
                            >
                              {formatComMhz(item.khz)}
                            </button>
                            <button
                              type="button"
                              class="axis-pill-btn cyan-outline"
                              style={{ height: '36px', padding: '0 8px', fontSize: '12px' }}
                              onClick={() => {
                                onCommand({ type: 'COM_SET_STANDBY', radio: modal.radio, freqKhz: item.khz });
                                onCommand({ type: 'COM_SWAP', radio: modal.radio });
                                setFindOpen(false);
                                setModal(null);
                              }}
                            >
                              XFER
                            </button>
                          </div>
                        </div>
                      ));
                    })()}
                  </>
                ) : (
                  <>
                    {(world?.navdata?.navaids ?? [])
                      .filter((n) => n.freqKhz >= 108000 && n.freqKhz <= 117950)
                      .slice(0, 16)
                      .map((nav, idx) => (
                        <div
                          key={`${nav.ident}-${idx}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            background: 'linear-gradient(180deg, #27292e 0%, #17191d 100%)',
                            border: '1px solid #353942',
                            borderRadius: '7px',
                            padding: '7px 9px',
                            gap: '6px',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '15px', fontWeight: 600, color: '#ffffff' }}>
                              {nav.ident} <span style={{ color: '#9ea6b2', fontSize: '12px' }}>{nav.type}</span>
                            </div>
                            <div style={{ fontSize: '11px', color: '#8e96a2', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {nav.name}{nav.distanceNm !== undefined ? ` · ${nav.distanceNm.toFixed(1)} NM` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            class="axis-pill-btn cyan-outline"
                            style={{ height: '36px', padding: '0 10px', fontSize: '15px', color: '#00ffff', flexShrink: 0 }}
                            onClick={() => {
                              onCommand({ type: 'NAV_SET_STANDBY', radio: modal.radio, freqKhz: nav.freqKhz });
                              setFindOpen(false);
                              setModal(null);
                            }}
                          >
                            {formatNavMhz(nav.freqKhz)}
                          </button>
                        </div>
                      ))}
                  </>
                )}
                </div>
                {modal.kind === 'COM' && (
                  <div class="axis-vtab-rail" style={{ width: '84px' }}>
                    {(
                      [
                        ['NEAREST', 'Nearest'],
                        ['FPL', 'Flight Plan'],
                        ['PRESETS', 'Presets'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        class={`axis-vtab ${findTab === k ? 'active' : ''}`}
                        style={{ height: '66px', fontSize: '13px' }}
                        onClick={() => setFindTab(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Exact 05_com_tune.png & 23_nav1_tune.png Decimal Layout + Bottom Split Row */
              <>
                <div class="axis-tune-body" style={{ gridTemplateColumns: '1fr 160px' }}>
                  <div class="axis-tune-left">
                    <div class="axis-cyan-readout" style={{ marginTop: '6px' }}>{currentModalDisplay}</div>
                    <div class="axis-dec-grid">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                        <button key={d} type="button" class="axis-circle-key" onClick={() => pushDigit(d)}>
                          {d}
                        </button>
                      ))}
                      <div />
                      <button type="button" class="axis-circle-key" onClick={() => pushDigit('0')}>
                        0
                      </button>
                      <div />
                    </div>
                  </div>

                  <div class="axis-tune-right">
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '66px' }}
                      onClick={() => setDigits((p) => p.slice(0, -1))}
                      title="Backspace"
                    >
                      <svg width="46" height="28" viewBox="0 0 36 24">
                        <path
                          d="M11 3 H32 A2 2 0 0 1 34 5 V19 A2 2 0 0 1 32 21 H11 L2 12 Z"
                          fill="#ffffff"
                        />
                        <path
                          d="M16 8 L25 16 M25 8 L16 16"
                          stroke="#181a1e"
                          stroke-width="2.8"
                          stroke-linecap="round"
                        />
                      </svg>
                    </button>

                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '66px', flexDirection: 'column', gap: '2px', padding: '4px' }}
                      onClick={() => setFindOpen(true)}
                      title="Find Nearby Airport / VOR Frequencies"
                    >
                      <svg width="26" height="26" viewBox="0 0 24 24">
                        <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="#ffffff" stroke-width="2.2" />
                        <line x1="15.5" y1="15.5" x2="21" y2="21" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" />
                      </svg>
                      <span style={{ fontSize: '16.5px', fontWeight: 500 }}>Find</span>
                    </button>

                    {modal.kind === 'COM' ? (
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '66px', flexDirection: 'column', gap: '4px', padding: '4px' }}
                        onClick={() =>
                          onCommand({
                            type: 'AUDIO_SET',
                            patch:
                              modal.radio === 1
                                ? { com1Mon: !state.audio.com1Mon }
                                : { com2Mon: !state.audio.com2Mon },
                          })
                        }
                      >
                        <span style={{ fontSize: '16px', fontWeight: 500 }}>Monitor</span>
                        <span
                          class={`axis-toggle-pill ${
                            (modal.radio === 1 ? state.audio.com1Mon : state.audio.com2Mon) ? 'on' : ''
                          }`}
                          style={{ width: '34px', height: '5px' }}
                        />
                      </button>
                    ) : (
                      <div style={{ height: '66px' }} />
                    )}

                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '66px', flexDirection: 'column', gap: '1px', padding: '4px' }}
                      onClick={() => {
                        if (digits.length > 0) {
                          commitModal(true);
                        } else if (modal.kind === 'COM') {
                          onCommand({ type: 'COM_SWAP', radio: modal.radio });
                          setModal(null);
                        } else {
                          onCommand({ type: 'NAV_SWAP', radio: modal.radio });
                          setModal(null);
                        }
                      }}
                    >
                      <svg width="28" height="14" viewBox="0 0 28 14">
                        <path
                          d="M3 7 H25 M8 2 L2 7 L8 12 M20 2 L26 7 L20 12"
                          fill="none"
                          stroke="#ffffff"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                      <span style={{ fontSize: '15px', fontWeight: 500 }}>Transfer</span>
                    </button>

                    <button
                      type="button"
                      class="axis-pill-btn cyan-outline"
                      style={{ height: '66px', color: '#ffffff', padding: '4px 8px' }}
                      onClick={() => commitModal(false)}
                    >
                      <svg width="86" height="28" viewBox="0 0 86 28">
                        <text x="48" y="12" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="500">
                          Enter
                        </text>
                        <path
                          d="M72 10 V19 H22 M31 14 L20 19 L31 24"
                          fill="none"
                          stroke="#ffffff"
                          stroke-width="2.2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Bottom Divider + Volume | Squelch (COM) or Volume 0% | ID (NAV) */}
                <div
                  style={{
                    borderTop: '1px solid #30343c',
                    marginTop: '14px',
                    paddingTop: '12px',
                    display: 'grid',
                    gridTemplateColumns: '1.55fr 1fr',
                    gap: '10px',
                  }}
                >
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '68px', flexDirection: 'column', gap: '2px', padding: '4px' }}
                    onClick={() => {
                      const step = (v: number) => (v >= 100 ? 0 : v + 25);
                      if (modal.kind === 'COM') {
                        if (modal.radio === 1) setCom1Vol(step);
                        else setCom2Vol(step);
                      } else {
                        if (modal.radio === 1) setNav1Vol(step);
                        else setNav2Vol(step);
                      }
                    }}
                    title="Tap to step Radio Volume (0% - 100%)"
                  >
                    <span style={{ fontSize: '19px', fontWeight: 500 }}>Volume</span>
                    <span style={{ fontSize: '19px', color: 'var(--axis-cyan)', fontWeight: 500, lineHeight: 1 }}>
                      {modal.kind === 'COM'
                        ? `${modal.radio === 1 ? com1Vol : com2Vol}%`
                        : `${modal.radio === 1 ? nav1Vol : nav2Vol}%`}
                    </span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '68px', flexDirection: 'column', gap: '6px', padding: '4px' }}
                    onClick={() => {
                      if (modal.kind === 'NAV') {
                        onCommand({
                          type: 'AUDIO_SET',
                          patch:
                            modal.radio === 1
                              ? { nav1Mon: !state.audio.nav1Mon }
                              : { nav2Mon: !state.audio.nav2Mon },
                        });
                      } else {
                        if (modal.radio === 1) setCom1Squelch((v) => !v);
                        else setCom2Squelch((v) => !v);
                      }
                    }}
                  >
                    <span style={{ fontSize: '19px', fontWeight: 500 }}>
                      {modal.kind === 'COM' ? 'Squelch' : 'ID'}
                    </span>
                    <span
                      class={`axis-toggle-pill ${
                        modal.kind === 'NAV'
                          ? (modal.radio === 1 ? state.audio.nav1Mon : state.audio.nav2Mon)
                            ? 'on'
                            : ''
                          : (modal.radio === 1 ? com1Squelch : com2Squelch)
                            ? 'on'
                            : ''
                      }`}
                      style={{ width: '36px', height: '5px' }}
                    />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
