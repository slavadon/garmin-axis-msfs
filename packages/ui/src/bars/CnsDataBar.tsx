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

function formatUtc(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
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

  const r = state.telemetry.radios;
  const disp = state.displays[displayId];
  const is182 = state.config.airframeId === 'c182t_g1000';
  const tailNum = is182 ? 'N182TC' : 'N172SP';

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

  const simStatusLabel =
    connectionStatus !== 'connected'
      ? 'OFFLINE'
      : state.telemetry.simSource === 'msfs'
        ? latencyMs !== null
          ? `MSFS ${latencyMs}ms`
          : 'MSFS'
        : state.telemetry.simSource === 'mock'
          ? 'MOCK'
          : 'WAIT SIM';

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
          <svg width="24" height="22" viewBox="0 0 28 24">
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
              <span class="axis-key-flag">{r.com1Tx ? 'TX' : 'RX'}</span>
            </div>
            <div class="axis-freq-big green">{formatComMhz(r.com1ActiveKhz)}</div>
            <div class="axis-key-station">ACTIVE</div>
          </button>

          <div class="axis-com1-divider" />

          <button
            type="button"
            class="axis-com1-half"
            onClick={() => openModal({ kind: 'COM', radio: 1 })}
            title="Tap to tune COM 1 Standby"
          >
            <div class="axis-key-subrow">
              <span>STANDBY</span>
            </div>
            <div class="axis-freq-big cyan">{formatComMhz(r.com1StandbyKhz)}</div>
            <div class="axis-key-station">TUNE</div>
          </button>
        </div>

        {/* 3. NAV 1 Pill */}
        <button
          type="button"
          class="axis-top-key axis-nav-key"
          onClick={() => openModal({ kind: 'NAV', radio: 1 })}
          onContextMenu={(e) => {
            e.preventDefault();
            onCommand({ type: 'NAV_SWAP', radio: 1 });
          }}
          title="Tap to tune NAV 1 (right-click swaps)"
        >
          <div class="axis-key-subrow">
            <span>NAV 1</span>
            <span class="axis-key-flag">ID</span>
          </div>
          <div class="axis-freq-big green">{formatNavMhz(r.nav1ActiveKhz)}</div>
          <div class="axis-key-station">{r.nav1Ident || formatNavMhz(r.nav1StandbyKhz)}</div>
        </button>

        {/* 4. Center Configurable Data Bar (Pure Black, Magenta Values) */}
        <div class="axis-databar">
          <div class="axis-databar-cell">
            <span class="axis-databar-lbl">GS</span>
            <span class="axis-databar-val">
              {Math.round(state.telemetry.groundSpeedKt)}
              <span class="unit">KT</span>
            </span>
            <span class="axis-databar-sub">{state.cdiSource}</span>
          </div>

          <div class="axis-databar-cell">
            <span class="axis-databar-lbl">ALT</span>
            <span class="axis-databar-val">
              {Math.round(state.telemetry.indicatedAltFt)}
              <span class="unit">FT</span>
            </span>
            <span class="axis-databar-sub">{simStatusLabel}</span>
          </div>

          <div class="axis-databar-cell">
            <span class="axis-databar-lbl">UTC</span>
            <span class="axis-databar-val">{formatUtc(state.serverTimeMs)}</span>
            <span class="axis-databar-sub">ZULU</span>
          </div>
        </div>

        {/* 5. Transponder Pill */}
        <button
          type="button"
          class="axis-top-key axis-xpdr-key"
          onClick={() => openModal({ kind: 'XPDR' })}
          title="Tap to open Transponder Keypad & Modes"
        >
          <div class="axis-key-subrow">
            <span>{tailNum}</span>
            <span class="axis-xpdr-reply">{r.xpdrIdent ? 'I' : 'R'}</span>
          </div>
          <div class="axis-xpdr-main">
            <span class="axis-xpdr-code">{String(r.xpdrCode).padStart(4, '0')}</span>
            <span class="axis-xpdr-mode">{r.xpdrMode}</span>
          </div>
        </button>

        {/* 6. Audio Key */}
        <button
          type="button"
          class="axis-top-key axis-audio-key"
          onClick={() => onCommand({ type: 'COM_SWAP', radio: 2 })}
          title="Audio Panel"
        >
          <svg width="20" height="20" viewBox="0 0 24 24">
            <path
              d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"
              fill="#ffffff"
            />
            <path
              d="M15 5a5 5 0 0 1 4 4M15 8a2 2 0 0 1 1.5 1.5"
              fill="none"
              stroke="#3aa6ff"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          <span>Audio</span>
        </button>

        {/* 7. NAV 2 Pill */}
        <button
          type="button"
          class="axis-top-key axis-nav-key"
          onClick={() => openModal({ kind: 'NAV', radio: 2 })}
          title="Tap to tune NAV 2"
        >
          <div class="axis-key-subrow">
            <span>NAV 2</span>
            <span class="axis-key-flag">ID</span>
          </div>
          <div class="axis-freq-big white">{formatNavMhz(r.nav2ActiveKhz)}</div>
          <div class="axis-key-station">{r.nav2Ident || formatNavMhz(r.nav2StandbyKhz)}</div>
        </button>

        {/* 8. COM 2 Pill */}
        <button
          type="button"
          class="axis-top-key axis-nav-key"
          onClick={() => openModal({ kind: 'COM', radio: 2 })}
          title="Tap to tune COM 2"
        >
          <div class="axis-key-subrow">
            <span>COM 2</span>
            <span class="axis-key-flag">{r.com2Tx ? 'TX' : 'RX'}</span>
          </div>
          <div class="axis-freq-big white">{formatComMhz(r.com2ActiveKhz)}</div>
          <div class="axis-key-station">{formatComMhz(r.com2StandbyKhz)}</div>
        </button>

        {/* 9. Full / Split Toggle Key */}
        <button
          type="button"
          class="axis-top-key axis-split-key"
          onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_SPLIT', displayId })}
          title="Toggle Split / Full Screen"
        >
          <svg width="20" height="18" viewBox="0 0 24 22">
            <rect x="2" y="2" width="20" height="18" rx="2" fill="none" stroke="#ffffff" stroke-width="1.8" />
            <path
              d="M7 15 L17 7 M12 7 H17 V12 M12 15 H7 V10"
              fill="none"
              stroke="#00d8ff"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{disp.splitScreen ? 'Full' : 'Split'}</span>
        </button>
      </header>

      {/* Interactive COM / NAV / XPDR Keypad Modal */}
      {modal && (
        <div class="axis-modal-backdrop" onClick={() => setModal(null)}>
          <div class="axis-modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div class="axis-card-header" style={{ marginBottom: '6px' }}>
              <span style={{ color: 'var(--axis-cyan)', fontSize: '14px' }}>
                {modal.kind === 'XPDR'
                  ? 'TRANSPONDER'
                  : `${modal.kind} ${modal.radio} TUNING`}
              </span>
              <button type="button" class="axis-pill-btn" onClick={() => setModal(null)}>
                Cancel
              </button>
            </div>

            <div
              style={{
                background: '#000000',
                border: '1px solid #3c3c3c',
                borderRadius: '8px',
                padding: '10px',
                textAlign: 'center',
                fontSize: '24px',
                fontWeight: 700,
                color: modal.kind === 'XPDR' ? 'var(--axis-green)' : 'var(--axis-cyan)',
                letterSpacing: '0.06em',
              }}
            >
              {modal.kind === 'XPDR'
                ? digits.padEnd(4, '_')
                : digits.length <= 3
                  ? `${digits.padEnd(3, '_')}.___`
                  : `${digits.slice(0, 3)}.${digits.slice(3).padEnd(3, '_')}`}
            </div>

            {modal.kind === 'XPDR' && (
              <div style={{ display: 'flex', gap: '5px', marginTop: '8px' }}>
                {(['STBY', 'ON', 'ALT', 'GND'] as TransponderMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    class={`axis-pill-btn ${r.xpdrMode === m ? 'selected' : ''}`}
                    style={{ flex: 1, padding: '6px 4px' }}
                    onClick={() => onCommand({ type: 'XPDR_SET_MODE', mode: m })}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            <div class="axis-keypad-grid">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  class="axis-keypad-btn"
                  disabled={modal.kind === 'XPDR' && (d === '8' || d === '9')}
                  style={{ opacity: modal.kind === 'XPDR' && (d === '8' || d === '9') ? 0.3 : 1 }}
                  onClick={() => pushDigit(d)}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                class="axis-keypad-btn"
                style={{ fontSize: '13px', color: '#ff8a80' }}
                onClick={() => setDigits((p) => p.slice(0, -1))}
              >
                BKSP
              </button>
              <button type="button" class="axis-keypad-btn" onClick={() => pushDigit('0')}>
                0
              </button>
              <button
                type="button"
                class="axis-keypad-btn"
                style={{ fontSize: '13px', color: 'var(--axis-cyan)' }}
                onClick={() => {
                  if (modal.kind === 'XPDR') {
                    onCommand({ type: 'XPDR_SET_CODE', code: 1200 });
                    setModal(null);
                  } else if (modal.kind === 'COM') {
                    onCommand({ type: 'COM_SWAP', radio: modal.radio });
                    setModal(null);
                  } else {
                    onCommand({ type: 'NAV_SWAP', radio: modal.radio });
                    setModal(null);
                  }
                }}
              >
                {modal.kind === 'XPDR' ? 'VFR' : 'SWAP'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
              {modal.kind === 'XPDR' ? (
                <>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ flex: 1 }}
                    onClick={() => {
                      onCommand({ type: 'XPDR_IDENT' });
                      setModal(null);
                    }}
                  >
                    IDENT
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn selected"
                    style={{ flex: 1 }}
                    onClick={() => commitModal(false)}
                  >
                    Enter
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ flex: 1 }}
                    onClick={() => commitModal(false)}
                  >
                    Enter STBY
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn selected"
                    style={{ flex: 1 }}
                    onClick={() => commitModal(true)}
                  >
                    XFER Active
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
