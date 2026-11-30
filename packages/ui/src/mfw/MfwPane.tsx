import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, DisplayId, MfwAppId } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { AfcsPanelView } from './AfcsPanelView.js';
import { EngineAppView } from './EngineAppView.js';
import { FplAppView, WptInfoView } from './FplAndWptViews.js';
import { MovingMap } from './MovingMap.js';
import { EmerSmartGlideView, TrafficAppView, WeatherAppView } from './WeatherTrafficEmerViews.js';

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
        <svg width="29" height="29" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9.5" fill="#185199" stroke="#8ad4ff" stroke-width="1.5" />
          <path d="M4.5 10.5c3 1 5-2 7 0s3 4 7.5 1.8M7.5 17.5c2-2 5-1 7.5-4" fill="none" stroke="#5ae65a" stroke-width="2.2" />
          <polygon points="12,4.5 14.5,12.5 12,10.8 9.5,12.5" fill="#ffffff" />
        </svg>
      );
    case 'WPT':
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="6.5" fill="none" stroke="#ffffff" stroke-width="2.1" />
          <path d="M11 1.5v3.5M11 17v3.5M1.5 11h3.5M17 11h3.5" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" />
          <circle cx="17" cy="17" r="5" fill="#1e88e5" />
          <text x="17" y="19.8" text-anchor="middle" fill="#ffffff" font-size="8.5" font-weight="800">
            i
          </text>
        </svg>
      );
    case 'FPL':
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <path d="M4 20 L20 4" stroke="#f265ff" stroke-width="2" fill="none" />
          <circle cx="4.5" cy="19.5" r="2.2" fill="#f265ff" />
          <circle cx="19.5" cy="4.5" r="2.2" fill="#f265ff" />
          <g transform="translate(12,12) rotate(45)">
            <path d="M0,-7 L1.8,-1.5 L7,0.5 L7,2.2 L1.8,1.2 L1.4,5 L3.6,6.4 L3.6,7.6 L0,6.6 L-3.6,7.6 L-3.6,6.4 L-1.4,5 L-1.8,1.2 L-7,2.2 L-7,0.5 L-1.8,-1.5 Z" fill="#ffffff" />
          </g>
        </svg>
      );
    case 'ENGINE':
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <rect x="9.5" y="4" width="5" height="16" rx="1.2" fill="#d8dee9" />
          <rect x="3" y="6" width="5.5" height="3.2" rx="0.8" fill="#ffffff" />
          <rect x="3" y="10.4" width="5.5" height="3.2" rx="0.8" fill="#ffffff" />
          <rect x="3" y="14.8" width="5.5" height="3.2" rx="0.8" fill="#ffffff" />
          <rect x="15.5" y="6" width="5.5" height="3.2" rx="0.8" fill="#ffffff" />
          <rect x="15.5" y="10.4" width="5.5" height="3.2" rx="0.8" fill="#ffffff" />
          <rect x="15.5" y="14.8" width="5.5" height="3.2" rx="0.8" fill="#ffffff" />
        </svg>
      );
    case 'NEAREST':
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <path d="M5 19 L17 7" stroke="#3aa0ff" stroke-width="2.2" />
          <polygon points="20.5,3.5 18.5,11 16,8 13,5.5" fill="#3aa0ff" />
          <g transform="translate(9.5,14.5) rotate(45)">
            <path d="M0,-6 L1.5,-1 L6,0.6 L6,2 L1.5,1 L1.2,4.5 L3,5.6 L3,6.6 L0,5.8 L-3,6.6 L-3,5.6 L-1.2,4.5 L-1.5,1 L-6,2 L-6,0.6 L-1.5,-1 Z" fill="#ffffff" />
          </g>
        </svg>
      );
    case 'AFCS':
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" fill="none" stroke="#cfd6e0" stroke-width="1.9" />
          <path d="M6.5 14.5 L12 8 L17.5 14.5" fill="none" stroke="#00ff00" stroke-width="2.4" stroke-linejoin="round" />
        </svg>
      );
    case 'SYSTEM':
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="4.5" fill="none" stroke="#cfd6e0" stroke-width="2.1" />
          <path d="M12 2.5v3.2M12 18.3v3.2M2.5 12h3.2M18.3 12h3.2M5.3 5.3l2.2 2.2M16.5 16.5l2.2 2.2M18.7 5.3l-2.2 2.2M7.5 16.5l-2.2 2.2" stroke="#cfd6e0" stroke-width="2.1" stroke-linecap="round" />
        </svg>
      );
    default:
      return (
        <svg width="29" height="29" viewBox="0 0 24 24">
          <polygon points="12,3 22,20 2,20" fill="#ff3b30" />
          <rect x="11" y="9" width="2" height="6" fill="#ffffff" />
          <circle cx="12" cy="17.5" r="1.2" fill="#ffffff" />
        </svg>
      );
  }
}

const DOCK_APPS: Array<{ id: MfwAppId; label: string }> = [
  { id: 'MAP', label: 'Map' },
  { id: 'WPT', label: 'Waypoint' },
  { id: 'FPL', label: 'FPL' },
  { id: 'NEAREST', label: 'Nearest' },
  { id: 'ENGINE', label: 'Engine' },
  { id: 'AFCS', label: 'AFCS' },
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
  const [appsGridOpen, setAppsGridOpen] = useState<boolean>(false);
  const [showGlideRange, setShowGlideRange] = useState<boolean>(false);
  const [selectedNearestIdent, setSelectedNearestIdent] = useState<string | null>(null);

  const disp = state.displays[displayId];
  const t = state.telemetry;
  const a = state.airframe;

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

        {/* ENGINE / LEAN ASSIST / FUEL COMPUTER APP (Exact 04_eis.png Match!) */}
        {disp.activeMfwApp === 'ENGINE' && (
          <EngineAppView state={state} onCommand={onCommand} />
        )}

        {/* GFC 500 / GMC 507 AFCS CONTROLLER */}
        {disp.activeMfwApp === 'AFCS' && (
          <AfcsPanelView state={state} onCommand={onCommand} />
        )}

        {/* WAYPOINT INFO APP */}
        {disp.activeMfwApp === 'WPT' && (
          <WptInfoView state={state} world={world} onCommand={onCommand} />
        )}

        {/* FLIGHT PLAN & PROCEDURES APP (Exact 07_fpl.png + 09_procedures.png!) */}
        {disp.activeMfwApp === 'FPL' && (
          <FplAppView
            state={state}
            world={world}
            onMapRangeChange={onMapRangeChange}
            onCommand={onCommand}
          />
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

        {disp.activeMfwApp === 'WEATHER' && <WeatherAppView state={state} world={world} />}

        {disp.activeMfwApp === 'TRAFFIC' && <TrafficAppView state={state} world={world} />}

        {disp.activeMfwApp === 'EMER' && (
          <EmerSmartGlideView state={state} world={world} onCommand={onCommand} />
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
                onClick={() => onCommand({ type: 'FPL_TOGGLE_OBS' })}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>OBS</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: state.flightPlan.obsActive ? '#f265ff' : 'var(--axis-muted)' }}>
                  {state.flightPlan.obsActive ? 'ACTIVE' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                class="axis-card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={() => onCommand({ type: 'TIMER_ACTION', action: 'START_STOP' })}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Timer</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                  {state.pfwOptions?.timerRunning ? 'Running' : 'Start'}
                </span>
              </button>

              <button
                type="button"
                class="axis-card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer' }}
                onClick={() => {
                  const cur = state.bugs.minimumsFt;
                  const next = cur === null ? Math.max(400, Math.round((t.indicatedAltFt + 200) / 100) * 100) : cur + 200 <= 5000 ? cur + 200 : null;
                  onCommand({ type: 'BUG_SET_MINIMUMS', minimumsFt: next });
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Minimums (BARO)</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                  {state.bugs.minimumsFt !== null ? `${state.bugs.minimumsFt} FT` : 'OFF'}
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
                onClick={() =>
                  onCommand({
                    type: 'PFW_SET_OPTIONS',
                    patch: { hsiMapInset: !(state.pfwOptions?.hsiMapInset ?? true) },
                  })
                }
              >
                <span style={{ fontSize: '14px', fontWeight: 600 }}>HSI Map Inset</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                  {state.pfwOptions?.hsiMapInset ? 'ON (2.5NM)' : 'OFF'}
                </span>
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <button
                  type="button"
                  class="axis-card"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer', padding: '7px 10px' }}
                  onClick={() => {
                    const order = ['OFF', 'GPS', 'NAV1', 'NAV2'] as const;
                    const cur = state.pfwOptions?.bearing1Source ?? 'OFF';
                    const next = order[(order.indexOf(cur) + 1) % order.length];
                    onCommand({ type: 'PFW_SET_OPTIONS', patch: { bearing1Source: next } });
                  }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 600 }}>BRG 1</span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                    {state.pfwOptions?.bearing1Source ?? 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-card"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#ffffff', cursor: 'pointer', padding: '7px 10px' }}
                  onClick={() => {
                    const order = ['OFF', 'GPS', 'NAV1', 'NAV2'] as const;
                    const cur = state.pfwOptions?.bearing2Source ?? 'OFF';
                    const next = order[(order.indexOf(cur) + 1) % order.length];
                    onCommand({ type: 'PFW_SET_OPTIONS', patch: { bearing2Source: next } });
                  }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 600 }}>BRG 2</span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                    {state.pfwOptions?.bearing2Source ?? 'OFF'}
                  </span>
                </button>
              </div>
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
          <svg width="32" height="32" viewBox="0 0 26 26">
            {[2, 10, 18].map((y, yi) =>
              [2, 10, 18].map((x, xi) => (
                <rect
                  key={`${x}-${y}`}
                  x={x}
                  y={y}
                  width="6"
                  height="6"
                  rx="1"
                  fill={xi === 1 && yi === 1 ? '#2986ff' : '#ffffff'}
                />
              ))
            )}
          </svg>
        </button>
      </nav>
    </section>
  );
}
