import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, DisplayId, MfwAppId } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { MovingMap } from './MovingMap.js';

export interface MfwPaneProps {
  state: AxisState;
  displayId: DisplayId;
  world: WorldSnapshot;
  svtEnabled: boolean;
  onToggleSvt: () => void;
  onMapRangeChange: (rangeNm: number) => void;
  onCommand: (cmd: DisplayCommand) => void;
}

function DockIcon({ app }: { app: MfwAppId }) {
  switch (app) {
    case 'MAP':
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" fill="#1b4d8a" stroke="#7ec8ff" stroke-width="1.5" />
          <path d="M5 10c3 1 5-2 7 0s3 4 7 2M8 17c2-2 5-1 7-4" fill="none" stroke="#62e362" stroke-width="2" />
          <polygon points="12,5 14,12 12,10.5 10,12" fill="#ffffff" />
        </svg>
      );
    case 'FPL':
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <path d="M4 19 L11 12 L19 5" stroke="#f265ff" stroke-width="2" stroke-dasharray="2 2" fill="none" />
          <path d="M12 4 L14 10 L20 12 L14 14 L12 20 L10 14 L4 12 L10 10 Z" fill="#ffffff" />
        </svg>
      );
    case 'ENGINE':
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <rect x="4" y="7" width="16" height="10" rx="2" fill="none" stroke="#d8dee9" stroke-width="1.8" />
          <rect x="7" y="4" width="3" height="16" rx="1" fill="#82cfff" />
          <rect x="14" y="4" width="3" height="16" rx="1" fill="#82cfff" />
        </svg>
      );
    case 'NEAREST':
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <path d="M5 19 L14 10" stroke="#ffffff" stroke-width="2" />
          <polygon points="18,4 19,12 15,9 12,10" fill="#4aa8ff" />
          <circle cx="8" cy="16" r="2.5" fill="#ffffff" />
        </svg>
      );
    case 'AFCS':
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8.5" fill="none" stroke="#cfd6e0" stroke-width="1.7" />
          <path d="M7 14 L12 8 L17 14" fill="none" stroke="#00ff00" stroke-width="2.2" />
        </svg>
      );
    case 'SYSTEM':
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="4" fill="none" stroke="#cfd6e0" stroke-width="2" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" stroke="#cfd6e0" stroke-width="2" stroke-linecap="round" />
        </svg>
      );
    default:
      return (
        <svg width="22" height="22" viewBox="0 0 24 24">
          <polygon points="12,3 22,20 2,20" fill="#ff3b30" />
          <rect x="11" y="9" width="2" height="6" fill="#ffffff" />
          <circle cx="12" cy="17.5" r="1.2" fill="#ffffff" />
        </svg>
      );
  }
}

const DOCK_APPS: Array<{ id: MfwAppId; label: string }> = [
  { id: 'MAP', label: 'Map' },
  { id: 'FPL', label: 'FPL' },
  { id: 'NEAREST', label: 'Nearest' },
  { id: 'ENGINE', label: 'Engine' },
  { id: 'AFCS', label: 'AFCS' },
  { id: 'SYSTEM', label: 'System' },
];

export function MfwPane({
  state,
  displayId,
  world,
  svtEnabled,
  onToggleSvt,
  onMapRangeChange,
  onCommand,
}: MfwPaneProps) {
  const [leanMode, setLeanMode] = useState<boolean>(false);
  const [appsGridOpen, setAppsGridOpen] = useState<boolean>(false);
  const [showGlideRange, setShowGlideRange] = useState<boolean>(false);
  const [selectedNearestIdent, setSelectedNearestIdent] = useState<string | null>(null);

  const disp = state.displays[displayId];
  const t = state.telemetry;
  const e = t.engine;
  const a = state.airframe;

  const hottestCht = e.chtF.length ? Math.max(...e.chtF) : 0;
  const hottestChtIdx = e.chtF.indexOf(hottestCht);
  const hottestEgt = e.egtF.length ? Math.max(...e.egtF) : 0;
  const hottestEgtIdx = e.egtF.indexOf(hottestEgt);

  return (
    <section class="axis-mfw-pane" aria-label="Multi-Function Window">
      <div class="axis-mfw-content">
        {/* MAP APP — Real Interactive Canvas 2D Shaded Topo Moving Map + Radial Menu */}
        {disp.activeMfwApp === 'MAP' && (
          <MovingMap
            state={state}
            world={world}
            onCommand={onCommand}
            onRangeChange={onMapRangeChange}
            initialRangeNm={8.0}
            showGlideRange={showGlideRange}
          />
        )}

        {/* ENGINE / LEAN ASSIST APP (Exact Garmin AXIS Layout) */}
        {disp.activeMfwApp === 'ENGINE' && (
          <>
            <div class="axis-subtabs">
              <button type="button" class="axis-subtab active">
                Main
              </button>
              <button
                type="button"
                class="axis-subtab"
                onClick={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'SYSTEM' })}
              >
                Airframe ({a.cylinders} Cyl)
              </button>
            </div>

            <div class="axis-eng-chart">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                  gap: '8px',
                }}
              >
                <button
                  type="button"
                  class={`axis-pill-btn ${leanMode ? 'cyan-outline' : ''}`}
                  style={{ flexDirection: 'column', gap: '1px', minWidth: '88px' }}
                  onClick={() => setLeanMode((v) => !v)}
                >
                  <span style={{ fontSize: '10px', color: 'var(--axis-muted)' }}>Mode</span>
                  <span style={{ fontSize: '14px', color: 'var(--axis-cyan)' }}>
                    {leanMode ? 'Lean' : 'Normal'}
                  </span>
                </button>

                <div style={{ fontSize: '13px', lineHeight: 1.4 }}>
                  <div>
                    <span style={{ color: 'var(--axis-muted)' }}>CHT°F ({hottestChtIdx + 1}) </span>
                    <strong style={{ color: '#25c200' }}>{Math.round(hottestCht)}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--axis-muted)' }}>EGT°F ({hottestEgtIdx + 1}) </span>
                    <strong style={{ color: '#4ae3ff' }}>{Math.round(hottestEgt)}</strong>
                  </div>
                </div>

                <button
                  type="button"
                  class="axis-pill-btn cyan-outline"
                  onClick={() => setLeanMode(false)}
                >
                  Reset
                </button>
              </div>

              {/* Per-cylinder CHT readout row */}
              <div style={{ display: 'flex', justifyContent: 'space-around', marginBottom: '4px', fontSize: '12px', fontWeight: 700 }}>
                {e.chtF.map((val, i) => (
                  <span
                    key={i}
                    style={{
                      color: i === hottestChtIdx ? '#000000' : '#25c200',
                      background: i === hottestChtIdx ? '#25c200' : 'transparent',
                      padding: '1px 5px',
                      borderRadius: '3px',
                    }}
                  >
                    {Math.round(val)}
                  </span>
                ))}
              </div>

              {/* Paired Green CHT + Blue/Cyan EGT Cylinder Bars */}
              <div class="axis-eng-cyl-grid">
                {e.chtF.map((cht, i) => {
                  const egt = e.egtF[i] ?? 0;
                  const chtPct = Math.max(8, Math.min(100, ((cht - 100) / 400) * 100));
                  const egtPct = Math.max(8, Math.min(100, ((egt - 900) / 800) * 100));
                  return (
                    <div class="axis-eng-cyl" key={i}>
                      <div class="axis-eng-pair">
                        <div class="axis-cht-bar" style={{ height: `${chtPct}%` }} />
                        <div class="axis-egt-bar" style={{ height: `${egtPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Cylinder Indices / Lean ΔEGT row */}
              <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: '5px', fontSize: '12px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                {e.egtF.map((val, i) => (
                  <span key={i}>
                    {leanMode ? `${Math.round(val - hottestEgt)}` : `CYL ${i + 1}`}
                  </span>
                ))}
              </div>
            </div>
          </>
        )}

        {/* AFCS PAGE */}
        {disp.activeMfwApp === 'AFCS' && (
          <div class="axis-card">
            <div class="axis-card-header">
              <span>GFC 500 AFCS CONTROLLER</span>
              <span style={{ color: 'var(--axis-cyan)' }}>{state.config.afcsMode}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
              <button
                type="button"
                class={`axis-pill-btn ${state.afcs.apEngaged ? 'selected' : ''}`}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_AP' })}
              >
                AP {state.afcs.apEngaged ? 'ENGAGED' : 'OFF'}
              </button>
              <button
                type="button"
                class={`axis-pill-btn ${state.afcs.fdActive ? 'cyan-outline' : ''}`}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_FD' })}
              >
                FD {state.afcs.fdActive ? 'ON' : 'OFF'}
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              {(['ROL', 'HDG', 'GPS'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  class={`axis-pill-btn ${state.afcs.lateralActive === m ? 'selected' : ''}`}
                  onClick={() => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: m })}
                >
                  {m}
                </button>
              ))}
              {(['PIT', 'VS', 'IAS', 'ALT'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  class={`axis-pill-btn ${state.afcs.verticalActive === m ? 'selected' : ''}`}
                  onClick={() => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: m })}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FPL / NEAREST / EMER / SYSTEM */}
        {disp.activeMfwApp === 'FPL' && (
          <div class="axis-card active">
            <div class="axis-card-header">
              <span>ACTIVE FLIGHT PLAN</span>
              <span style={{ color: 'var(--axis-cyan)' }}>{state.cdiSource}</span>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                onClick={() => onCommand({ type: 'CDI_CYCLE_SOURCE' })}
              >
                CDI Source: {state.cdiSource}
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_HSI_MODE', displayId })}
              >
                HSI Mode: {disp.hsiMode}
              </button>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>
              Full ARINC 424 Flight Plan &amp; Navigraph procedures land in Milestones 3–4.
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'NEAREST' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 }}>
            <MovingMap
              state={state}
              world={world}
              onCommand={onCommand}
              onRangeChange={onMapRangeChange}
              initialRangeNm={15}
              compact
              showGlideRange={showGlideRange}
            />

            {/* Type: Airport + Glide Range toggle (exact 08_nearest.png!) */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <div
                class="axis-card"
                style={{ flex: 1, padding: '5px 10px', textAlign: 'center', lineHeight: 1.15 }}
              >
                <div style={{ fontSize: '10px', color: 'var(--axis-muted)' }}>Type</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>Airport</div>
              </div>
              <button
                type="button"
                class={`axis-pill-btn ${showGlideRange ? 'cyan-outline' : ''}`}
                style={{ width: '116px', flexDirection: 'column', gap: '2px' }}
                onClick={() => setShowGlideRange((v) => !v)}
              >
                <span>Glide Range</span>
                <span
                  style={{
                    width: '28px',
                    height: '3px',
                    borderRadius: '2px',
                    background: showGlideRange ? '#00ff00' : '#3a3f46',
                  }}
                />
              </button>
            </div>

            {/* Real Nearest Airports List with Live 1-Tap CTAF/TWR Tuning! */}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {world.navdata.airports
                .filter((apt) => apt.type !== 'heliport')
                .slice(0, 12)
                .map((apt, idx) => {
                  const isSel = selectedNearestIdent ? selectedNearestIdent === apt.ident : idx === 0;
                  const freq = apt.towerMhz ?? apt.ctafMhz;
                  return (
                    <div
                      key={apt.ident}
                      class={`axis-card ${isSel ? 'active' : ''}`}
                      style={{
                        padding: '7px 10px',
                        display: 'grid',
                        gridTemplateColumns: '1fr 78px 82px',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                      }}
                      onClick={() => setSelectedNearestIdent(apt.ident)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
                          <span style={{ fontSize: '15px', fontWeight: 700, color: '#ffffff' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                width: '9px',
                                height: '9px',
                                borderRadius: '50%',
                                background: apt.towered ? '#2986ff' : '#d633a8',
                                marginRight: '6px',
                              }}
                            />
                            {apt.ident}
                          </span>
                          <span style={{ fontSize: '11px', color: '#cfd4dc', fontWeight: 600 }}>
                            {apt.longestRunwayFt > 0 ? `RWY ${apt.longestRunwayFt}FT` : ''}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--axis-muted)' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {apt.name}
                          </span>
                          <span style={{ color: '#e4e8ee', fontWeight: 600 }}>
                            {apt.towered ? 'TWR' : 'VFR'}
                          </span>
                        </div>
                      </div>

                      <div style={{ textAlign: 'center', lineHeight: 1.15, fontSize: '11px' }}>
                        <div style={{ color: 'var(--axis-muted)', fontSize: '9.5px' }}>BRG / DIS</div>
                        <div style={{ fontWeight: 700 }}>{String(apt.bearingDeg ?? 0).padStart(3, '0')}°</div>
                        <div style={{ color: '#cfd4dc' }}>{(apt.distanceNm ?? 0).toFixed(1)}NM</div>
                      </div>

                      <button
                        type="button"
                        class="axis-pill-btn"
                        disabled={!freq}
                        style={{
                          padding: '5px 4px',
                          flexDirection: 'column',
                          gap: '1px',
                          opacity: freq ? 1 : 0.45,
                        }}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          if (freq) {
                            onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: Math.round(freq * 1000) });
                          }
                        }}
                        title={freq ? `Load ${freq.toFixed(3)} into COM1 Standby` : 'No frequency'}
                      >
                        <span style={{ fontSize: '9px', color: 'var(--axis-muted)' }}>
                          {apt.towerMhz ? 'TWR' : 'CTAF'}
                        </span>
                        <span style={{ fontSize: '12px', fontWeight: 700 }}>
                          {freq ? freq.toFixed(3) : '----'}
                        </span>
                      </button>
                    </div>
                  );
                })}
              {!world.navdata.ready && (
                <div class="axis-card" style={{ fontSize: '12px', color: 'var(--axis-cyan)', textAlign: 'center' }}>
                  Loading worldwide airports &amp; runways database…
                </div>
              )}
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'EMER' && (
          <div class="axis-card" style={{ borderColor: 'var(--axis-red)' }}>
            <div class="axis-card-header">
              <span style={{ color: '#ff6b6b' }}>EMERGENCY / SMART GLIDE™</span>
              <span style={{ color: 'var(--axis-cyan)' }}>Vg {a.vSpeeds.vg} KT</span>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                class="axis-pill-btn danger"
                onClick={() => onCommand({ type: 'XPDR_SET_CODE', code: 7700 })}
              >
                Squawk 7700
              </button>
              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                onClick={() => onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: 121500 })}
              >
                Load 121.500 STBY
              </button>
            </div>
          </div>
        )}

        {disp.activeMfwApp === 'SYSTEM' && (
          <div class="axis-card">
            <div class="axis-card-header">
              <span>AXIS SYSTEM SETUP ({displayId})</span>
              <span style={{ color: 'var(--axis-muted)' }}>SEQ #{state.seq}</span>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <div style={{ fontSize: '11px', color: 'var(--axis-muted)', marginBottom: '6px' }}>
                Airframe Profile
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class={`axis-pill-btn ${state.config.airframeId === 'c172_g1000' ? 'selected' : ''}`}
                  onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', airframeId: 'c172_g1000' })}
                >
                  Asobo C172 G1000 (4-Cyl)
                </button>
                <button
                  type="button"
                  class={`axis-pill-btn ${state.config.airframeId === 'c182t_g1000' ? 'selected' : ''}`}
                  onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', airframeId: 'c182t_g1000' })}
                >
                  Carenado CT182T (6-Cyl + MAP)
                </button>
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--axis-muted)', marginBottom: '6px' }}>
                Display Topology
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class={`axis-pill-btn ${state.config.topology === 'single_116nc' ? 'selected' : ''}`}
                  onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', topology: 'single_116nc' })}
                >
                  Single 11.6&quot; Split (GDU 116NC)
                </button>
                <button
                  type="button"
                  class={`axis-pill-btn ${state.config.topology === 'dual_pfd_mfd' ? 'selected' : ''}`}
                  onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', topology: 'dual_pfd_mfd' })}
                >
                  Dual 11.6&quot; (PFD1 + MFD1)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CAS System Alert Window (SAW) */}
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
            <div style={{ fontSize: '13px', fontWeight: 700 }}>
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
              class="axis-pill-btn"
              onClick={() => onCommand({ type: 'ALERT_ACK_ALL' })}
            >
              ACK
            </button>
          </div>
        )}
      </div>

      {/* Authentic Garmin AXIS Tabbed Apps Window Modal (Exact 03_apps.png!) */}
      {appsGridOpen && (
        <div class="axis-modal-backdrop" style={{ background: 'rgba(0,0,0,0.55)' }} onClick={() => setAppsGridOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '92%', maxWidth: '410px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setAppsGridOpen(false)}>
                <svg width="22" height="18" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Apps</span>
              <span style={{ width: '24px' }} />
            </div>

            <div style={{ display: 'flex', gap: '0px', minHeight: '280px' }}>
              {/* Royal-blue bordered inner Primary Apps Grid */}
              <div
                style={{
                  flex: 1,
                  background: '#050608',
                  border: '2px solid #2361c7',
                  borderRadius: '8px 0 8px 8px',
                  padding: '12px',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '10px',
                  alignContent: 'start',
                }}
              >
                {[
                  { id: 'MAP' as MfwAppId, label: 'Map' },
                  { id: 'FPL' as MfwAppId, label: 'Flight Plan' },
                  { id: 'NEAREST' as MfwAppId, label: 'Nearest' },
                  { id: 'ENGINE' as MfwAppId, label: 'Engine' },
                  { id: 'AFCS' as MfwAppId, label: 'AFCS' },
                  { id: 'SYSTEM' as MfwAppId, label: 'System' },
                  { id: 'EMER' as MfwAppId, label: 'Emergency' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    class={`axis-dock-btn ${disp.activeMfwApp === item.id ? 'active' : ''}`}
                    style={{ height: '66px', padding: '6px 4px', gap: '4px' }}
                    onClick={() => {
                      onCommand({ type: 'DISPLAY_SET_APP', displayId, app: item.id });
                      setAppsGridOpen(false);
                    }}
                  >
                    <DockIcon app={item.id} />
                    <span style={{ fontSize: '11px' }}>{item.label}</span>
                  </button>
                ))}
              </div>

              {/* Right-side vertical Category Tabs (Primary / Quick Actions / Settings & Tools) */}
              <div style={{ width: '82px', display: 'flex', flexDirection: 'column', gap: '4px', marginLeft: '-2px' }}>
                <button
                  type="button"
                  class="axis-pill-btn selected"
                  style={{ borderRadius: '0 8px 8px 0', height: '52px', fontSize: '11px', padding: '4px' }}
                >
                  Primary
                </button>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ borderRadius: '0 8px 8px 0', height: '52px', fontSize: '11px', padding: '4px' }}
                  onClick={() => {
                    onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'AFCS' });
                    setAppsGridOpen(false);
                  }}
                >
                  Quick Actions
                </button>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ borderRadius: '0 8px 8px 0', height: '52px', fontSize: '11px', padding: '4px' }}
                  onClick={() => {
                    onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'SYSTEM' });
                    setAppsGridOpen(false);
                  }}
                >
                  Settings &amp; Tools
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Authentic Garmin AXIS PFW Menu Overlay (Exact 10_menu.png, toggled by MENU bezel key!) */}
      {disp.menuOpen && (
        <div
          class="axis-modal-backdrop"
          style={{ background: 'rgba(0,0,0,0.45)' }}
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' })}
        >
          <div
            class="axis-trainer-modal"
            style={{ width: '86%', maxWidth: '340px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button
                type="button"
                class="axis-modal-back-btn"
                onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' })}
              >
                <svg width="22" height="18" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">PFW Menu</span>
              <span style={{ width: '24px' }} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                class="axis-card active"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={() => onCommand({ type: 'CDI_CYCLE_SOURCE' })}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>CDI</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-magenta)' }}>
                  {state.cdiSource === 'GPS' ? 'FMS' : state.cdiSource}
                </span>
              </button>

              <button
                type="button"
                class="axis-card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={() => onCommand({ type: 'DISPLAY_TOGGLE_HSI_MODE', displayId })}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>HSI Format</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>{disp.hsiMode}°</span>
              </button>

              <button
                type="button"
                class="axis-card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={() => onCommand({ type: 'BUG_TOGGLE_STD_BARO' })}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Baro Mode</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                  {state.bugs.baroStd ? 'STD' : `${state.bugs.baroInHg.toFixed(2)} IN`}
                </span>
              </button>

              <button
                type="button"
                class="axis-card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={onToggleSvt}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Synthetic Vision</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                  {svtEnabled ? 'Auto' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                class="axis-card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'SYSTEM' })}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>PFW Settings</span>
                <span style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>▸</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Garmin AXIS Bottom Icon App Dock + 3x3 Apps Grid Icon */}
      <nav class="axis-app-dock" aria-label="MFW App Dock">
        {DOCK_APPS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            class={`axis-dock-btn ${disp.activeMfwApp === tab.id && !appsGridOpen ? 'active' : ''}`}
            onClick={() => {
              setAppsGridOpen(false);
              onCommand({ type: 'DISPLAY_SET_APP', displayId, app: tab.id });
            }}
          >
            <DockIcon app={tab.id} />
            <span>{tab.label}</span>
          </button>
        ))}

        <div class="axis-dock-divider" />

        <button
          type="button"
          class={`axis-dock-btn axis-dock-grid-btn ${appsGridOpen ? 'active' : ''}`}
          onClick={() => setAppsGridOpen((v) => !v)}
          title="Apps Window"
        >
          <svg width="24" height="24" viewBox="0 0 24 24">
            {[4, 10, 16].map((y) =>
              [4, 10, 16].map((x) => (
                <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4" rx="0.8" fill="#ffffff" />
              ))
            )}
          </svg>
        </button>
      </nav>
    </section>
  );
}
