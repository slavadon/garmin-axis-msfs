import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, DisplayId, TransponderMode } from '@axis/protocol';
import type { ConnectionStatus } from '../transport/wsClient.js';

export interface CnsDataBarProps {
  state: AxisState;
  displayId: DisplayId;
  connectionStatus: ConnectionStatus;
  latencyMs: number | null;
  onCommand: (cmd: DisplayCommand) => void;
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
}: CnsDataBarProps) {
  const [modal, setModal] = useState<TuneModal>(null);
  const [digits, setDigits] = useState<string>('');
  const [leftFieldIdx, setLeftFieldIdx] = useState<number>(0);
  const [rightFieldIdx, setRightFieldIdx] = useState<number>(0);

  const r = state.telemetry.radios;
  const disp = state.displays[displayId];

  const openModal = (next: TuneModal) => {
    setDigits('');
    setModal(next);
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
    const khz = parseInt(padded, 10);
    if (modal.kind === 'COM' && khz >= 118000 && khz <= 136975) {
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
          </button>
        </div>

        {/* 3. NAV 1 Pill */}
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
          <div class="axis-freq-big white">{formatNavMhz(r.nav1ActiveKhz)}</div>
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
              {state.flightPlan.nav.activeIdent ?? simTag}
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
                <span class="axis-databar-val">{padDeg(state.telemetry.trackTrueDeg)}°</span>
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

        {/* 5. Joined Transponder | IDENT Pill (Exact 01_full_pfd.png Layout!) */}
        <div class="axis-xpdr-pair">
          <button
            type="button"
            class={`axis-xpdr-main-btn ${xpdrOpen ? 'axis-blue-active-pill' : ''}`}
            onClick={() => openModal({ kind: 'XPDR' })}
            title="Tap to open Transponder Control"
          >
            <span
              class="axis-xpdr-code"
              style={{ color: r.xpdrMode === 'ALT' || r.xpdrMode === 'ON' ? '#00ff00' : '#ffffff' }}
            >
              {String(r.xpdrCode).padStart(4, '0')}
            </span>
            <span
              class="axis-xpdr-mode"
              style={{ color: r.xpdrMode === 'ALT' || r.xpdrMode === 'ON' ? '#00ff00' : '#d0d5dd' }}
            >
              {r.xpdrMode}
            </span>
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
        <div class="axis-com1-pair" style={{ minWidth: '216px' }}>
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
          </button>
        </div>

        {/* 7. Split / Full Toggle Key (Exact Split-Pane vs Expand Icons!) */}
        <button
          type="button"
          class="axis-top-key axis-split-key"
          onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_SPLIT', displayId })}
          title="Toggle Split / Full Screen"
        >
          {disp.splitScreen ? (
            <svg width="30" height="27" viewBox="0 0 24 22">
              <rect x="1.5" y="1.5" width="21" height="19" rx="2" fill="none" stroke="#ffffff" stroke-width="1.9" />
              <path
                d="M6.5 15.5 L17.5 6.5 M12 6.5 H17.5 V12 M12 15.5 H6.5 V10"
                fill="none"
                stroke="#00d8ff"
                stroke-width="2.1"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          ) : (
            <svg width="30" height="27" viewBox="0 0 24 22">
              <rect x="1.5" y="1.5" width="21" height="19" rx="2" fill="none" stroke="#ffffff" stroke-width="1.9" />
              <rect x="3.5" y="3.5" width="8.5" height="15" rx="1" fill="#1b6ec2" />
              <line x1="12" y1="1.5" x2="12" y2="20.5" stroke="#ffffff" stroke-width="1.6" />
            </svg>
          )}
          <span>{disp.splitScreen ? 'Full' : 'Split'}</span>
        </button>
      </header>

      {/* Authentic Garmin AXIS Circular-Keypad Tuning Modal (Matches 05_com_tune.png & 06_xpdr_tune.png!) */}
      {modal && (
        <div class="axis-modal-backdrop" onClick={() => setModal(null)}>
          <div class="axis-trainer-modal" onClick={(e) => e.stopPropagation()}>
            {/* Modal Title Bar with Curved Back Arrow */}
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setModal(null)} title="Back">
                <svg width="22" height="18" viewBox="0 0 24 20">
                  <path
                    d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z"
                    fill="#ffffff"
                  />
                </svg>
              </button>
              <span class="axis-modal-title">
                {modal.kind === 'XPDR'
                  ? 'Transponder Control'
                  : `${modal.kind} ${modal.radio} Standby`}
              </span>
              <span style={{ width: '24px', textAlign: 'right', color: '#cfd4dc', fontSize: '18px' }}>≡</span>
            </div>

            {modal.kind === 'XPDR' ? (
              /* Exact 06_xpdr_tune.png Octal Layout */
              <div class="axis-tune-body">
                <div class="axis-tune-left">
                  <div class="axis-cyan-readout">{currentModalDisplay}</div>
                  <div class="axis-octal-grid">
                    {['0', '1', '2', '3', '4', '5', '6', '7'].map((d) => (
                      <button key={d} type="button" class="axis-circle-key" onClick={() => pushDigit(d)}>
                        {d}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ flex: 1, flexDirection: 'column', gap: '1px', padding: '6px' }}
                      onClick={() => {
                        onCommand({ type: 'XPDR_SET_CODE', code: 1200 });
                        setModal(null);
                      }}
                    >
                      <span style={{ fontSize: '10px', color: 'var(--axis-muted)' }}>VFR</span>
                      <span style={{ fontSize: '14px', fontWeight: 700 }}>1200</span>
                    </button>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ flex: 1, fontSize: '14px' }}
                      onClick={() => {
                        onCommand({ type: 'XPDR_IDENT' });
                        setModal(null);
                      }}
                    >
                      IDENT
                    </button>
                  </div>
                </div>

                <div class="axis-tune-right">
                  <button
                    type="button"
                    class="axis-pill-btn axis-bksp-btn"
                    onClick={() => setDigits((p) => p.slice(0, -1))}
                    title="Backspace"
                  >
                    ⌫
                  </button>
                  <button type="button" class="axis-pill-btn" style={{ height: '42px', color: '#8e949c' }}>
                    Flight ID
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '46px', flexDirection: 'column', gap: '1px' }}
                    onClick={cycleXpdrMode}
                  >
                    <span style={{ fontSize: '10px', color: 'var(--axis-muted)' }}>Mode</span>
                    <span style={{ fontSize: '14px', color: 'var(--axis-cyan)' }}>{r.xpdrMode}</span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ height: '48px', fontSize: '13px', color: '#ffffff' }}
                    onClick={() => commitModal(false)}
                  >
                    ↵ Enter
                  </button>
                </div>
              </div>
            ) : (
              /* Exact 05_com_tune.png Decimal Layout */
              <div class="axis-tune-body">
                <div class="axis-tune-left">
                  <div class="axis-cyan-readout">{currentModalDisplay}</div>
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
                    class="axis-pill-btn axis-bksp-btn"
                    onClick={() => setDigits((p) => p.slice(0, -1))}
                    title="Backspace"
                  >
                    ⌫
                  </button>
                  <button type="button" class="axis-pill-btn" style={{ height: '40px' }}>
                    Find
                  </button>
                  <button type="button" class="axis-pill-btn" style={{ height: '40px' }}>
                    Monitor
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '42px' }}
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
                    ⇄ Transfer
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ height: '46px', color: '#ffffff' }}
                    onClick={() => commitModal(false)}
                  >
                    ↵ Enter
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
