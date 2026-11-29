import type { AxisState, DisplayCommand, DisplayId, MfwAppId } from '@axis/protocol';

export interface MfwPaneProps {
  state: AxisState;
  displayId: DisplayId;
  onCommand: (cmd: DisplayCommand) => void;
}

const APP_TABS: Array<{ id: MfwAppId; label: string }> = [
  { id: 'MAP', label: 'MAP' },
  { id: 'ENGINE', label: 'ENGINE' },
  { id: 'AFCS', label: 'AFCS' },
  { id: 'FPL', label: 'FPL' },
  { id: 'EMER', label: 'EMER' },
  { id: 'SYSTEM', label: 'SYS' },
];

export function MfwPane({ state, displayId, onCommand }: MfwPaneProps) {
  const disp = state.displays[displayId];
  const t = state.telemetry;
  const e = t.engine;
  const a = state.airframe;

  return (
    <section class="axis-mfw-pane" aria-label="Multi-Function Window">
      <div class="axis-mfw-content">
        {disp.activeMfwApp === 'MAP' && (
          <div class="axis-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div class="axis-card-title">
              MOVING MAP · LIVE POSITION ({a.displayName})
            </div>
            <div
              style={{
                flex: 1,
                minHeight: '180px',
                background:
                  'radial-gradient(circle at center, #0e2036 0%, #07101c 65%, #050910 100%)',
                border: '1px solid #1e324a',
                borderRadius: '6px',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {/* Range Rings SVG (zero WebGL) */}
              <svg
                viewBox="0 0 300 300"
                style={{ width: '100%', height: '100%', maxWidth: '300px', maxHeight: '300px' }}
              >
                <circle cx="150" cy="150" r="120" fill="none" stroke="#1e3550" stroke-dasharray="4 4" />
                <circle cx="150" cy="150" r="70" fill="none" stroke="#1e3550" stroke-dasharray="4 4" />
                <line x1="150" y1="20" x2="150" y2="280" stroke="#15263a" />
                <line x1="20" y1="150" x2="280" y2="150" stroke="#15263a" />
                <g transform={`translate(150,150) rotate(${t.headingTrueDeg})`}>
                  <path
                    d="M0,-14 L3,-4 L14,2 L14,5 L3,2 L2,10 L6,13 L6,15 L0,13 L-6,15 L-6,13 L-2,10 L-3,2 L-14,5 L-14,2 L-3,-4 Z"
                    fill="#ffffff"
                    stroke="#00d4ff"
                    stroke-width="1"
                  />
                </g>
              </svg>
              <div
                style={{
                  position: 'absolute',
                  top: '8px',
                  left: '10px',
                  fontFamily: 'var(--axis-font-mono)',
                  fontSize: '11px',
                  color: '#8fa3bc',
                }}
              >
                <div>LAT {t.latDeg.toFixed(4)}°</div>
                <div>LON {t.lonDeg.toFixed(4)}°</div>
              </div>
              <div
                style={{
                  position: 'absolute',
                  bottom: '8px',
                  right: '10px',
                  fontFamily: 'var(--axis-font-mono)',
                  fontSize: '11px',
                  color: '#00d4ff',
                }}
              >
                HDG {Math.round(t.headingMagDeg)}° · GS {Math.round(t.groundSpeedKt)}KT
              </div>
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'ENGINE' && (
          <>
            <div class="axis-card">
              <div class="axis-card-title">
                ENGINE · {a.displayName} ({a.cylinders} CYL)
              </div>
              <div style={{ fontSize: '11px', color: 'var(--axis-muted)', marginBottom: '6px' }}>
                EGT (°F) — Per-Cylinder Live Readout
              </div>
              <div class="axis-cyl-grid">
                {e.egtF.map((val, idx) => {
                  const hPct = Math.max(8, Math.min(100, ((val - 900) / 750) * 100));
                  return (
                    <div class="axis-cyl-col" key={idx}>
                      <span style={{ fontSize: '10px', fontFamily: 'var(--axis-font-mono)' }}>
                        {Math.round(val)}
                      </span>
                      <div class="axis-cyl-bar-wrap">
                        <div class="axis-cyl-bar" style={{ height: `${hPct}%` }} />
                      </div>
                      <span style={{ fontSize: '10px', color: 'var(--axis-cyan)' }}>#{idx + 1}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div class="axis-card">
              <div class="axis-card-title">CHT (°F)</div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: 'var(--axis-font-mono)',
                  fontSize: '12px',
                }}
              >
                {e.chtF.map((val, idx) => (
                  <div key={idx}>
                    <span style={{ color: 'var(--axis-muted)' }}>C{idx + 1}: </span>
                    <strong>{Math.round(val)}°</strong>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {disp.activeMfwApp === 'AFCS' && (
          <div class="axis-card">
            <div class="axis-card-title">GFC 500 AFCS MODE CONTROLLER ({state.config.afcsMode})</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              <button
                type="button"
                class="axis-btn"
                style={{
                  borderColor: state.afcs.apEngaged ? 'var(--axis-green)' : undefined,
                  color: state.afcs.apEngaged ? 'var(--axis-green)' : undefined,
                }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_AP' })}
              >
                AP {state.afcs.apEngaged ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                class="axis-btn"
                style={{
                  borderColor: state.afcs.fdActive ? 'var(--axis-magenta)' : undefined,
                  color: state.afcs.fdActive ? 'var(--axis-magenta)' : undefined,
                }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_FD' })}
              >
                FD {state.afcs.fdActive ? 'ON' : 'OFF'}
              </button>
              {(['ROL', 'HDG', 'GPS'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  class="axis-btn"
                  style={{
                    borderColor: state.afcs.lateralActive === m ? 'var(--axis-cyan)' : undefined,
                  }}
                  onClick={() => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: m })}
                >
                  {m}
                </button>
              ))}
              {(['PIT', 'VS', 'IAS', 'ALT'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  class="axis-btn"
                  style={{
                    borderColor: state.afcs.verticalActive === m ? 'var(--axis-cyan)' : undefined,
                  }}
                  onClick={() => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: m })}
                >
                  {m}
                </button>
              ))}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--axis-muted)', fontFamily: 'var(--axis-font-mono)' }}>
              HDG BUG: {state.bugs.selectedHeadingDeg}° · ALT BUG: {state.bugs.selectedAltitudeFt} FT ·
              CDI: {state.cdiSource}
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'FPL' && (
          <div class="axis-card">
            <div class="axis-card-title">FLIGHT PLAN & CDI SOURCE</div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <button
                type="button"
                class="axis-btn"
                onClick={() => onCommand({ type: 'CDI_CYCLE_SOURCE' })}
              >
                CDI SOURCE: {state.cdiSource}
              </button>
              <button
                type="button"
                class="axis-btn"
                onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_HSI_MODE', displayId })}
              >
                HSI: {disp.hsiMode}
              </button>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>
              Full ARINC 424 IFR Flight Plan &amp; Navigraph procedures arrive in Milestone 3–4.
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'EMER' && (
          <div class="axis-card" style={{ borderColor: '#c62828' }}>
            <div class="axis-card-title" style={{ color: '#ff6b6b' }}>
              EMERGENCY / SMART GLIDE™ ({a.displayName})
            </div>
            <div style={{ fontFamily: 'var(--axis-font-mono)', fontSize: '13px', marginBottom: '10px' }}>
              BEST GLIDE TARGET (Vg): <strong style={{ color: '#00d4ff' }}>{a.vSpeeds.vg} KT</strong>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                class="axis-btn axis-btn-emer"
                onClick={() => onCommand({ type: 'XPDR_SET_CODE', code: 7700 })}
              >
                SQUAWK 7700
              </button>
              <button
                type="button"
                class="axis-btn"
                onClick={() => onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: 121500 })}
              >
                LOAD 121.500 STBY
              </button>
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'SYSTEM' && (
          <div class="axis-card">
            <div class="axis-card-title">AXIS SYSTEM CONFIGURATION ({displayId})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div>
                <div style={{ fontSize: '11px', color: 'var(--axis-muted)', marginBottom: '4px' }}>
                  Airframe Profile
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    class="axis-btn"
                    style={{
                      borderColor:
                        state.config.airframeId === 'c172_g1000' ? 'var(--axis-cyan)' : undefined,
                    }}
                    onClick={() =>
                      onCommand({ type: 'SYSTEM_SET_CONFIG', airframeId: 'c172_g1000' })
                    }
                  >
                    Asobo C172 G1000 (4-Cyl)
                  </button>
                  <button
                    type="button"
                    class="axis-btn"
                    style={{
                      borderColor:
                        state.config.airframeId === 'c182t_g1000' ? 'var(--axis-cyan)' : undefined,
                    }}
                    onClick={() =>
                      onCommand({ type: 'SYSTEM_SET_CONFIG', airframeId: 'c182t_g1000' })
                    }
                  >
                    Carenado CT182T G1000 (6-Cyl)
                  </button>
                </div>
              </div>

              <div>
                <div style={{ fontSize: '11px', color: 'var(--axis-muted)', marginBottom: '4px' }}>
                  Display Topology
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    class="axis-btn"
                    style={{
                      borderColor:
                        state.config.topology === 'single_116nc' ? 'var(--axis-cyan)' : undefined,
                    }}
                    onClick={() =>
                      onCommand({ type: 'SYSTEM_SET_CONFIG', topology: 'single_116nc' })
                    }
                  >
                    Single 11.6&quot; Split (GDU 116NC)
                  </button>
                  <button
                    type="button"
                    class="axis-btn"
                    style={{
                      borderColor:
                        state.config.topology === 'dual_pfd_mfd' ? 'var(--axis-cyan)' : undefined,
                    }}
                    onClick={() =>
                      onCommand({ type: 'SYSTEM_SET_CONFIG', topology: 'dual_pfd_mfd' })
                    }
                  >
                    Dual 11.6&quot; (PFD1 + MFD1)
                  </button>
                </div>
              </div>

              <div
                style={{
                  fontSize: '11px',
                  fontFamily: 'var(--axis-font-mono)',
                  color: 'var(--axis-muted)',
                }}
              >
                GDU1 clients: {state.displays.GDU1.connectedClients} · GDU2 clients:{' '}
                {state.displays.GDU2.connectedClients} · SEQ #{state.seq}
              </div>
            </div>
          </div>
        )}

        {state.alerts.length > 0 && (
          <div
            class="axis-card"
            style={{
              borderColor: state.alerts.some((al) => al.severity === 'WARNING')
                ? 'var(--axis-red)'
                : 'var(--axis-amber)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div style={{ fontFamily: 'var(--axis-font-mono)', fontSize: '12px', fontWeight: 700 }}>
              {state.alerts.map((al) => (
                <span
                  key={al.id}
                  style={{
                    color: al.severity === 'WARNING' ? 'var(--axis-red)' : 'var(--axis-amber)',
                    marginRight: '10px',
                  }}
                >
                  {al.message}
                </span>
              ))}
            </div>
            <button
              type="button"
              class="axis-btn"
              onClick={() => onCommand({ type: 'ALERT_ACK_ALL' })}
            >
              ACK
            </button>
          </div>
        )}
      </div>

      <nav class="axis-mfw-appbar" aria-label="MFW App Bar">
        {APP_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            class={`axis-app-tab ${disp.activeMfwApp === tab.id ? 'active' : ''}`}
            onClick={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: tab.id })}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </section>
  );
}
