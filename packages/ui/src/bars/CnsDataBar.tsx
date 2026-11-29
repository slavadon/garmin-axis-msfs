import type { AxisState, DisplayCommand, DisplayId } from '@axis/protocol';
import type { ConnectionStatus } from '../transport/wsClient.js';

export interface CnsDataBarProps {
  state: AxisState;
  displayId: DisplayId;
  connectionStatus: ConnectionStatus;
  latencyMs: number | null;
  onCommand: (cmd: DisplayCommand) => void;
}

function formatFreqMhz(khz: number): string {
  return (khz / 1000).toFixed(3);
}

function formatUtc(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}Z`;
}

export function CnsDataBar({
  state,
  displayId,
  connectionStatus,
  latencyMs,
  onCommand,
}: CnsDataBarProps) {
  const r = state.telemetry.radios;
  const disp = state.displays[displayId];
  const simSource = state.telemetry.simSource;

  let statusClass = 'offline';
  let statusText = 'BRIDGE OFFLINE';
  if (connectionStatus === 'connected') {
    if (simSource === 'msfs') {
      statusClass = 'live';
      statusText = latencyMs !== null ? `MSFS ${latencyMs}ms` : 'MSFS LIVE';
    } else if (simSource === 'mock') {
      statusClass = 'mock';
      statusText = latencyMs !== null ? `MOCK ${latencyMs}ms` : 'MOCK SIM';
    } else {
      statusClass = 'offline';
      statusText = 'SIM DISCONNECTED';
    }
  } else if (connectionStatus === 'connecting') {
    statusClass = 'offline';
    statusText = 'CONNECTING…';
  }

  return (
    <div class="axis-cns-bar">
      <button
        type="button"
        class="axis-btn axis-btn-emer"
        onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'EMER' })}
        title="Emergency / Smart Glide"
      >
        EMER
      </button>

      <div
        class="axis-radio-pill"
        role="button"
        onClick={() => onCommand({ type: 'COM_SWAP', radio: 1 })}
        title="Tap to swap COM1 Active / Standby"
      >
        <div class="axis-radio-label">
          <span>COM1</span>
          <span>{r.com1Tx ? 'TX' : 'RX'}</span>
        </div>
        <div class="axis-radio-freqs">
          <span class="axis-freq-active">{formatFreqMhz(r.com1ActiveKhz)}</span>
          <span class="axis-freq-stby">{formatFreqMhz(r.com1StandbyKhz)}</span>
        </div>
      </div>

      <div
        class="axis-radio-pill"
        role="button"
        onClick={() => onCommand({ type: 'COM_SWAP', radio: 2 })}
        title="Tap to swap COM2 Active / Standby"
      >
        <div class="axis-radio-label">
          <span>COM2</span>
          <span>{r.com2Tx ? 'TX' : 'MON'}</span>
        </div>
        <div class="axis-radio-freqs">
          <span class="axis-freq-active">{formatFreqMhz(r.com2ActiveKhz)}</span>
          <span class="axis-freq-stby">{formatFreqMhz(r.com2StandbyKhz)}</span>
        </div>
      </div>

      <div
        class="axis-radio-pill"
        role="button"
        onClick={() => onCommand({ type: 'NAV_SWAP', radio: 1 })}
        title="Tap to swap NAV1 Active / Standby"
      >
        <div class="axis-radio-label">
          <span>NAV1</span>
          <span>{r.nav1Ident || '---'}</span>
        </div>
        <div class="axis-radio-freqs">
          <span class="axis-freq-active nav">{formatFreqMhz(r.nav1ActiveKhz)}</span>
          <span class="axis-freq-stby">{formatFreqMhz(r.nav1StandbyKhz)}</span>
        </div>
      </div>

      <div
        class="axis-xpdr-pill"
        role="button"
        onClick={() => onCommand({ type: 'XPDR_IDENT' })}
        title="Transponder (tap for IDENT)"
      >
        <div class="axis-radio-label">
          <span>XPDR</span>
          <span>{r.xpdrIdent ? 'IDNT' : r.xpdrMode}</span>
        </div>
        <div class="axis-xpdr-code">{String(r.xpdrCode).padStart(4, '0')}</div>
      </div>

      <div class="axis-databox-strip">
        <div class="axis-data-field">
          <span class="axis-data-lbl">GS</span>
          <span class="axis-data-val">{Math.round(state.telemetry.groundSpeedKt)}KT</span>
        </div>
        <div class="axis-data-field">
          <span class="axis-data-lbl">ALT</span>
          <span class="axis-data-val white">{Math.round(state.telemetry.indicatedAltFt)}FT</span>
        </div>
        <div class="axis-data-field">
          <span class="axis-data-lbl">UTC</span>
          <span class="axis-data-val white">{formatUtc(state.serverTimeMs)}</span>
        </div>

        <button
          type="button"
          class="axis-btn"
          onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_SPLIT', displayId })}
          title="Toggle Split / Full Screen"
        >
          {disp.splitScreen ? 'FULL' : 'SPLIT'}
        </button>

        <span class={`axis-status-pill ${statusClass}`}>{statusText}</span>
      </div>
    </div>
  );
}
