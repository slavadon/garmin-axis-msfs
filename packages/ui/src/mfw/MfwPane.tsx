import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, DisplayId, MfwAppId } from '@axis/protocol';
import type { AxisAudioSettings } from '../audio/axisAudioEngine.js';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { AfcsPanelView } from './AfcsPanelView.js';
import { ChartsAppView } from './ChartsAppView.js';
import { EngineAppView } from './EngineAppView.js';
import { FplAppView, WptInfoView } from './FplAndWptViews.js';
import { MovingMap } from './MovingMap.js';
import { SettingsToolsModal, type SettingsModalId } from './SettingsToolsModals.js';
import { EmerSmartGlideView, TrafficAppView, WeatherAppView } from './WeatherTrafficEmerViews.js';
import { resetGMeterPeaks, type PfwDisplayPrefs } from '../pfw/PfwCanvas.js';
import { AxisTouchKeyboard } from '../components/AxisTouchKeyboard.js';

export interface MfwPaneProps {
  state: AxisState;
  displayId: DisplayId;
  world: WorldSnapshot;
  svtEnabled: boolean;
  onToggleSvt: () => void;
  pfwPrefs?: PfwDisplayPrefs;
  onUpdatePfwPrefs?: (patch: Partial<PfwDisplayPrefs>) => void;
  audioSettings?: AxisAudioSettings;
  onUpdateAudioSettings?: (patch: Partial<AxisAudioSettings>) => void;
  onTestAudioCallout?: () => void;
  onMapRangeChange: (rangeNm: number) => void;
  onCommand: (cmd: DisplayCommand) => void;
  auditScreen?: string | null;
  mfwMenuOpen?: boolean;
  onMfwMenuClose?: () => void;
  onOpenDirectTo?: () => void;
  onOpenAudio?: () => void;
  onOpenScreenClean?: () => void;
  onOpenBrightness?: () => void;
}

/** Exact even-odd ray-casting point-in-polygon check for airspace rings ([lon, lat][]). */
function pointInAirspaceRing(lat: number, lon: number, ring: Array<[number, number]>): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function DockIcon({ app, size = 26 }: { app: MfwAppId; size?: number }) {
  switch (app) {
    case 'MAP':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9.5" fill="#185199" stroke="#8ad4ff" stroke-width="1.5" />
          <path d="M4.5 10.5c3 1 5-2 7 0s3 4 7.5 1.8M7.5 17.5c2-2 5-1 7.5-4" fill="none" stroke="#5ae65a" stroke-width="2.2" />
          <polygon points="12,4.5 14.5,12.5 12,10.8 9.5,12.5" fill="#ffffff" />
        </svg>
      );
    case 'WPT':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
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
        <svg width={size} height={size} viewBox="0 0 24 24">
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
        <svg width={size} height={size} viewBox="0 0 24 24">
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
        <svg width={size} height={size} viewBox="0 0 24 24">
          <path d="M5 19 L17 7" stroke="#3aa0ff" stroke-width="2.2" />
          <polygon points="20.5,3.5 18.5,11 16,8 13,5.5" fill="#3aa0ff" />
          <g transform="translate(9.5,14.5) rotate(45)">
            <path d="M0,-6 L1.5,-1 L6,0.6 L6,2 L1.5,1 L1.2,4.5 L3,5.6 L3,6.6 L0,5.8 L-3,6.6 L-3,5.6 L-1.2,4.5 L-1.5,1 L-6,2 L-6,0.6 L-1.5,-1 Z" fill="#ffffff" />
          </g>
        </svg>
      );
    case 'TRAFFIC':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
          <polygon points="3,6 18,10 10,19 9,12" fill="none" stroke="#ffffff" stroke-width="1.8" />
          <path d="M17 20 V11 M14 14 L17 11 L20 14" fill="none" stroke="#00e5ff" stroke-width="2.1" stroke-linecap="round" />
        </svg>
      );
    case 'WEATHER':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
          <circle cx="15.5" cy="7.5" r="4" fill="#ffd43b" />
          <path d="M4.5 16.5h12a3.5 3.5 0 0 0 0-7 4.5 4.5 0 0 0-8.5-1A3.5 3.5 0 0 0 4.5 16.5z" fill="#e6eaf0" />
          <path d="M8 19l-1 2.5M12 19l-1 2.5M16 19l-1 2.5" stroke="#62b4ff" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      );
    case 'AFCS':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" fill="none" stroke="#cfd6e0" stroke-width="1.9" />
          <path d="M6.5 14.5 L12 8 L17.5 14.5" fill="none" stroke="#00ff00" stroke-width="2.4" stroke-linejoin="round" />
        </svg>
      );
    case 'CHARTS':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
          <rect x="4" y="2.5" width="16" height="19" rx="2" fill="#172438" stroke="#cfd6e0" stroke-width="1.6" />
          <line x1="7" y1="6.5" x2="17" y2="6.5" stroke="#00e5ff" stroke-width="1.7" />
          <path d="M7.5 16.5 L12 10 L16.5 15" fill="none" stroke="#f265ff" stroke-width="1.9" stroke-linejoin="round" />
          <circle cx="12" cy="10" r="1.7" fill="#ffffff" />
          <line x1="7" y1="18.5" x2="17" y2="18.5" stroke="#8aa0bc" stroke-width="1.2" />
        </svg>
      );
    case 'SYSTEM':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="4.5" fill="none" stroke="#cfd6e0" stroke-width="2.1" />
          <path d="M12 2.5v3.2M12 18.3v3.2M2.5 12h3.2M18.3 12h3.2M5.3 5.3l2.2 2.2M16.5 16.5l2.2 2.2M18.7 5.3l-2.2 2.2M7.5 16.5l-2.2 2.2" stroke="#cfd6e0" stroke-width="2.1" stroke-linecap="round" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24">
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
  { id: 'TRAFFIC', label: 'Traffic' },
  { id: 'WEATHER', label: 'Weather' },
  { id: 'CHARTS', label: 'Charts' },
  { id: 'NEAREST', label: 'Nearest' },
  { id: 'ENGINE', label: 'Engine' },
];

export function MfwPane({
  state,
  displayId,
  world,
  svtEnabled,
  onToggleSvt,
  pfwPrefs,
  onUpdatePfwPrefs,
  audioSettings,
  onUpdateAudioSettings,
  onTestAudioCallout,
  onMapRangeChange,
  onCommand,
  auditScreen = null,
  mfwMenuOpen = false,
  onMfwMenuClose,
  onOpenDirectTo,
  onOpenAudio,
  onOpenScreenClean,
  onOpenBrightness,
}: MfwPaneProps) {
  const [appsGridOpen, setAppsGridOpen] = useState<boolean>(
    auditScreen === 'apps_primary' || auditScreen === 'apps_quick' || auditScreen === 'apps_settings'
  );
  const [appsTab, setAppsTab] = useState<'PRIMARY' | 'QUICK' | 'SETTINGS'>(() =>
    auditScreen === 'apps_quick'
      ? 'QUICK'
      : auditScreen === 'apps_settings'
        ? 'SETTINGS'
        : 'PRIMARY'
  );
  const [msgTab, setMsgTab] = useState<'ALERTS' | 'SYSTEM' | 'MAINT' | 'CONNEXT' | 'TIMERS'>(
    auditScreen === 'maint' ? 'MAINT' : 'SYSTEM'
  );
  const [dockPage, setDockPage] = useState<0 | 1>(0);
  const [pfwSubPage, setPfwSubPage] = useState<'MAIN' | 'SETTINGS' | 'MINIMUMS'>('MAIN');
  const [showGlideRange, setShowGlideRange] = useState<boolean>(false);
  const [selectedNearestIdent, setSelectedNearestIdent] = useState<string | null>(null);
  const [nearestType, setNearestType] = useState<'Airport' | 'VOR' | 'Intersection' | 'Airspace' | 'User WPT'>('Airport');
  const [nearestSurface, setNearestSurface] = useState<'Hard/Soft' | 'Hard Only' | 'Soft Only'>('Hard/Soft');
  const [nearestMinRwyFt, setNearestMinRwyFt] = useState<number>(2000);
  const [nearestMenuLocalOpen, setNearestMenuLocalOpen] = useState<boolean>(false);
  const [fplProcRequested, setFplProcRequested] = useState<boolean>(false);
  const [inhibitsModalOpen, setInhibitsModalOpen] = useState<boolean>(auditScreen === 'inhibits');
  const [selectedAirspaceName, setSelectedAirspaceName] = useState<string | null>(null);
  const [activeSettingsModal, setActiveSettingsModal] = useState<SettingsModalId | null>(() => {
    if (auditScreen === 'settings_databases') return 'DATABASES';
    if (auditScreen === 'settings_lru') return 'LRU';
    if (auditScreen === 'settings_sensors') return 'SENSORS';
    if (auditScreen === 'settings_display') return 'DISPLAY';
    if (auditScreen === 'settings_units') return 'UNITS';
    if (auditScreen === 'settings_alerts') return 'ALERTS';
    if (auditScreen === 'settings_connectivity') return 'CONNECTIVITY';
    if (auditScreen === 'quick_radios') return 'RADIOS_HUB';
    return null;
  });
  const [userWptsOpen, setUserWptsOpen] = useState<boolean>(false);
  const [userWptIdent, setUserWptIdent] = useState<string>('');
  const [userWptBrg, setUserWptBrg] = useState<string>('360');
  const [userWptDist, setUserWptDist] = useState<string>('5.0');
  const [userWpts, setUserWpts] = useState<
    Array<{ id: string; ident: string; name: string; lat: number; lon: number; elevFt: number }>
  >(() => {
    try {
      const raw = window.localStorage?.getItem('axis_user_wpts_v1');
      return raw
        ? (JSON.parse(raw) as Array<{ id: string; ident: string; name: string; lat: number; lon: number; elevFt: number }>)
        : [];
    } catch {
      return [];
    }
  });
  const saveUserWpts = (
    next: Array<{ id: string; ident: string; name: string; lat: number; lon: number; elevFt: number }>
  ) => {
    setUserWpts(next);
    try {
      window.localStorage?.setItem('axis_user_wpts_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const disp = state.displays[displayId];
  const t = state.telemetry;
  const a = state.airframe;

  const activeApp: MfwAppId =
    auditScreen === 'map' || auditScreen === 'map_menu'
      ? 'MAP'
      : auditScreen === 'fpl' ||
          auditScreen === 'fpl_menu' ||
          auditScreen === 'fpl_add' ||
          auditScreen === 'fpl_wpt_opts' ||
          auditScreen === 'procedures'
        ? 'FPL'
        : auditScreen === 'waypoint' || auditScreen === 'waypoint_menu'
          ? 'WPT'
          : auditScreen === 'traffic' || auditScreen === 'traffic_menu'
            ? 'TRAFFIC'
            : auditScreen === 'weather' || auditScreen === 'weather_menu'
              ? 'WEATHER'
              : auditScreen === 'nearest' || auditScreen === 'nearest_menu'
                ? 'NEAREST'
                : auditScreen === 'eis' || auditScreen === 'eis_fuel' || auditScreen === 'eis_menu'
                  ? 'ENGINE'
                  : auditScreen === 'charts' || auditScreen === 'charts_navigraph'
                    ? 'CHARTS'
                    : auditScreen === 'emer'
                      ? 'EMER'
                      : auditScreen === 'afcs'
                        ? 'AFCS'
                        : auditScreen === 'system' || auditScreen === 'maint'
                          ? 'SYSTEM'
                          : disp.activeMfwApp;

  const pfwMenuVisible = disp.menuOpen || auditScreen === 'pfw_menu';

  const formatTimer = () => {
    const pfw = state.pfwOptions;
    if (!pfw || (pfw.timerElapsedSec === 0 && !pfw.timerRunning)) return '--:--:--';
    const dispSec =
      pfw.timerMode === 'DOWN'
        ? Math.max(0, Math.ceil(pfw.timerTargetSec - pfw.timerElapsedSec))
        : Math.floor(pfw.timerElapsedSec);
    const hh = String(Math.floor(dispSec / 3600)).padStart(2, '0');
    const mm = String(Math.floor((dispSec % 3600) / 60)).padStart(2, '0');
    const ss = String(dispSec % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  };

  return (
    <section class="axis-mfw-pane" aria-label="Multi-Function Window">
      <div class="axis-mfw-content">
        {/* MAP APP — Real Interactive Canvas 2D Shaded Topo Moving Map + Exact 12_map_menu.png */}
        {activeApp === 'MAP' && (
          <MovingMap
            state={state}
            world={world}
            onCommand={onCommand}
            onRangeChange={onMapRangeChange}
            initialRangeNm={8.0}
            showGlideRange={showGlideRange}
            externalMenuOpen={mfwMenuOpen || auditScreen === 'map_menu'}
            onExternalMenuClose={onMfwMenuClose}
          />
        )}

        {/* GEO-REFERENCED NAVIGRAPH / FAA CHARTS APP (Current AIRAC Cycle) */}
        {activeApp === 'CHARTS' && (
          <ChartsAppView
            state={state}
            world={world}
            onCommand={onCommand}
            openNavigraphModalOnMount={auditScreen === 'charts_navigraph'}
          />
        )}

        {/* ENGINE / LEAN ASSIST / FUEL COMPUTER APP (Exact 04_eis.png & 100_app_engine__fuel_tab.png Match!) */}
        {activeApp === 'ENGINE' && (
          <EngineAppView
            state={state}
            world={world}
            onCommand={onCommand}
            initialTab={auditScreen === 'eis_fuel' ? 'FUEL' : 'MAIN'}
            externalMenuOpen={mfwMenuOpen || auditScreen === 'eis_menu'}
            onExternalMenuClose={onMfwMenuClose}
          />
        )}

        {/* GFC 500 / GMC 507 AFCS CONTROLLER */}
        {activeApp === 'AFCS' && (
          <AfcsPanelView state={state} onCommand={onCommand} />
        )}

        {/* WAYPOINT INFO APP (Exact 13_waypoint.png + 14_waypoint_menu.png!) */}
        {activeApp === 'WPT' && (
          <WptInfoView
            state={state}
            world={world}
            onCommand={onCommand}
            externalMenuOpen={mfwMenuOpen || auditScreen === 'waypoint_menu'}
            onExternalMenuClose={onMfwMenuClose}
          />
        )}

        {/* FLIGHT PLAN & PROCEDURES APP (Exact 07_fpl.png + 26_fpl_menu.png + 09_procedures.png!) */}
        {activeApp === 'FPL' && (
          <FplAppView
            state={state}
            world={world}
            onMapRangeChange={onMapRangeChange}
            onCommand={onCommand}
            onOpenWptInfo={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'WPT' })}
            externalMenuOpen={mfwMenuOpen || auditScreen === 'fpl_menu'}
            onExternalMenuClose={onMfwMenuClose}
            externalProcOpen={auditScreen === 'procedures' || fplProcRequested}
            onExternalProcClose={() => setFplProcRequested(false)}
            externalAddOpen={auditScreen === 'fpl_add'}
            externalWptOptsOpen={auditScreen === 'fpl_wpt_opts'}
          />
        )}

        {activeApp === 'NEAREST' && (() => {
          const filteredNearestApts = world.navdata.airports
            .filter((apt) => {
              if (apt.type === 'heliport') return false;
              if (apt.longestRunwayFt > 0 && apt.longestRunwayFt < nearestMinRwyFt) return false;
              if (nearestSurface === 'Hard Only') {
                return apt.runways.some((r) => /ASP|CON|PEM|BIT/i.test(r.surface));
              }
              if (nearestSurface === 'Soft Only') {
                return apt.runways.some((r) => /GRS|TURF|DIRT|GRAV|SAND|WATER/i.test(r.surface));
              }
              return true;
            })
            .slice(0, 12);
          const highlightedNearestApt =
            nearestType === 'Airport'
              ? filteredNearestApts.find((a) => a.ident === selectedNearestIdent) ?? filteredNearestApts[0] ?? null
              : null;
          const highlightedNearestAsp =
            nearestType === 'Airspace'
              ? (world.navdata.airspaces ?? []).find((a) => a.name === selectedAirspaceName) ??
                (world.navdata.airspaces ?? [])[0] ??
                null
              : null;
          const highlightedNearestTarget = highlightedNearestApt
            ? {
                kind: 'AIRPORT' as const,
                lat: highlightedNearestApt.lat,
                lon: highlightedNearestApt.lon,
                label: highlightedNearestApt.ident,
                airport: highlightedNearestApt,
              }
            : highlightedNearestAsp
              ? {
                  kind: 'POINT' as const,
                  lat: highlightedNearestAsp.centerLat,
                  lon: highlightedNearestAsp.centerLon,
                  label: highlightedNearestAsp.name,
                }
              : null;
          return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0, overflowX: 'hidden' }}>
            <MovingMap
              state={state}
              world={world}
              onCommand={onCommand}
              onRangeChange={onMapRangeChange}
              initialRangeNm={8.0}
              compact
              compactHeight="244px"
              showGlideRange={showGlideRange}
              highlightTarget={highlightedNearestTarget}
            />

            {/* Type: Airport / VOR / Intersection / Airspace + Glide Range toggle (Exact 08_nearest.png & Nearest_Airspaces!) */}
            <div style={{ display: 'flex', gap: '8px', padding: '0 6px', flexShrink: 0 }}>
              <button
                type="button"
                class="axis-card"
                style={{
                  flex: 1,
                  height: '62px',
                  padding: '6px 12px',
                  textAlign: 'center',
                  lineHeight: 1.12,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: nearestType === 'Airspace' ? '2px solid #00ffff' : '1px solid #353940',
                }}
                onClick={() => {
                  const order: Array<'Airport' | 'VOR' | 'Intersection' | 'Airspace' | 'User WPT'> = [
                    'Airport',
                    'VOR',
                    'Intersection',
                    'Airspace',
                    'User WPT',
                  ];
                  setNearestType(order[(order.indexOf(nearestType) + 1) % order.length]);
                }}
                title="Tap to cycle Nearest Type (Airport / VOR / Intersection / Airspace / User WPT)"
              >
                <div style={{ fontSize: '13px', color: '#cfd4dc', fontWeight: 500 }}>Type</div>
                <div style={{ fontSize: '21px', fontWeight: 500, color: 'var(--axis-cyan)' }}>{nearestType}</div>
              </button>
              <button
                type="button"
                class={`axis-pill-btn ${showGlideRange ? 'cyan-outline' : ''}`}
                style={{
                  width: '132px',
                  height: '62px',
                  flexDirection: 'column',
                  gap: '4px',
                  fontSize: '17px',
                  fontWeight: 500,
                  opacity: nearestType === 'Airport' ? 1 : 0.45,
                }}
                onClick={() => setShowGlideRange((v) => !v)}
              >
                <span>Glide Range</span>
                <span
                  style={{
                    width: '34px',
                    height: '4px',
                    borderRadius: '2px',
                    background: showGlideRange ? '#00ff00' : '#2a2f37',
                  }}
                />
              </button>
            </div>

            {/* Real Nearest List: Airports, VORs, Intersections, or FAA Airspaces! */}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: '8px', padding: '0 6px 6px' }}>
              {nearestType === 'Airport' &&
                filteredNearestApts.map((apt, idx) => {
                    const isSel = selectedNearestIdent ? selectedNearestIdent === apt.ident : idx === 0;
                    const freq = apt.towerMhz ?? apt.ctafMhz;
                    const distNm = apt.distanceNm ?? 0;
                    const glideMarginFt =
                      state.telemetry.indicatedAltFt - (apt.elevFt || 0) - (distNm * 6076.12) / 9.0;
                    const glideReachable = showGlideRange && glideMarginFt >= 300;
                    return (
                      <div
                        key={apt.ident}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'minmax(0, 1fr) 82px 98px',
                          alignItems: 'stretch',
                          gap: '8px',
                        }}
                      >
                        <div
                          class={`axis-card ${isSel ? 'active' : ''}`}
                          style={{
                            minHeight: '72px',
                            padding: '8px 12px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            minWidth: 0,
                          }}
                          onClick={() => setSelectedNearestIdent(apt.ident)}
                        >
                          {glideReachable && (
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#24e05a', flexShrink: 0 }}>
                              Glide
                            </span>
                          )}
                          <span
                            style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '50%',
                              background: apt.towered ? '#2986ff' : '#c8429e',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <span style={{ width: '11px', height: '2.2px', background: '#ffffff' }} />
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
                              <span style={{ fontSize: '21px', fontWeight: 500, color: '#ffffff' }}>
                                {apt.ident}
                              </span>
                              <span style={{ fontSize: '14.5px', color: '#e4e8ee', fontWeight: 500, whiteSpace: 'nowrap' }}>
                                {apt.longestRunwayFt > 0 ? `RWY ${apt.longestRunwayFt}FT` : ''}
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', color: '#aeb5c0', gap: '6px' }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {apt.name}
                              </span>
                              <span style={{ color: '#e4e8ee', fontWeight: 500, flexShrink: 0 }}>
                                {glideReachable && (
                                  <span style={{ color: '#24e05a', fontWeight: 700, marginRight: '5px' }}>GLIDE</span>
                                )}
                                {apt.towered ? 'ILS' : 'VFR'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            textAlign: 'center',
                            lineHeight: 1.15,
                          }}
                        >
                          <div style={{ color: '#aeb5c0', fontSize: '11.5px' }}>BRG / DIS</div>
                          <div style={{ fontSize: '17px', fontWeight: 500, color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                fontSize: '14px',
                                transform: `rotate(${Math.round(apt.bearingDeg ?? 0)}deg)`,
                              }}
                            >
                              ↑
                            </span>
                            <span>{String(apt.bearingDeg ?? 0).padStart(3, '0')}°</span>
                          </div>
                          <div style={{ fontSize: '15px', color: '#e2e6ed' }}>
                            {distNm.toFixed(1)}
                            <span style={{ fontSize: '11px' }}>NM</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          class="axis-pill-btn"
                          disabled={!freq}
                          style={{
                            minHeight: '72px',
                            padding: '6px 4px',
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
                          <span style={{ fontSize: '12.5px', color: '#cfd4dc', fontWeight: 500 }}>
                            {apt.towerMhz ? 'TWR' : 'CTAF'}
                          </span>
                          <span style={{ fontSize: '18px', fontWeight: 500 }}>
                            {freq ? freq.toFixed(3) : '----'}
                          </span>
                        </button>
                      </div>
                    );
                  })}

              {nearestType === 'VOR' &&
                world.navdata.navaids.slice(0, 12).map((nav, idx) => (
                  <div
                    key={`${nav.ident}_${nav.lat}`}
                    style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 82px 98px', alignItems: 'stretch', gap: '8px' }}
                  >
                    <div class={`axis-card ${idx === 0 ? 'active' : ''}`} style={{ minHeight: '70px', padding: '8px 12px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <span style={{ fontSize: '20px', fontWeight: 500, color: '#ffffff' }}>{nav.ident}</span>
                        <span style={{ fontSize: '13px', color: '#00ffff' }}>{nav.type}</span>
                      </div>
                      <div style={{ fontSize: '13.5px', color: '#aeb5c0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nav.name}</div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'center', lineHeight: 1.15 }}>
                      <div style={{ color: '#aeb5c0', fontSize: '11.5px' }}>BRG / DIS</div>
                      <div style={{ fontSize: '17px', color: '#ffffff' }}>↗ {String(nav.bearingDeg ?? 0).padStart(3, '0')}°</div>
                      <div style={{ fontSize: '15px', color: '#e2e6ed' }}>{(nav.distanceNm ?? 0).toFixed(1)}<span style={{ fontSize: '11px' }}>NM</span></div>
                    </div>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ minHeight: '70px', flexDirection: 'column', gap: '1px' }}
                      onClick={() => {
                        if (nav.freqKhz >= 108000 && nav.freqKhz <= 117950) {
                          onCommand({ type: 'NAV_SET_STANDBY', radio: 1, freqKhz: Math.round(nav.freqKhz) });
                        }
                      }}
                    >
                      <span style={{ fontSize: '12px', color: '#cfd4dc' }}>{nav.type === 'NDB' ? 'NDB' : 'NAV1'}</span>
                      <span style={{ fontSize: '18px' }}>
                        {nav.freqKhz > 0
                          ? nav.freqKhz >= 10000
                            ? (nav.freqKhz / 1000).toFixed(2)
                            : String(Math.round(nav.freqKhz))
                          : '----'}
                      </span>
                    </button>
                  </div>
                ))}

              {nearestType === 'Intersection' &&
                (world.navdata.fixes ?? []).slice(0, 12).map((fx, idx) => {
                  const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
                  const dN = (fx.lat - t.latDeg) * 60;
                  const dE = (fx.lon - t.lonDeg) * 60 * cosLat;
                  const distNm = Math.hypot(dN, dE);
                  const brg = ((Math.round((Math.atan2(dE, dN) * 180) / Math.PI) % 360) + 360) % 360 || 360;
                  return (
                    <div key={`${fx.ident}_${idx}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 86px 96px', alignItems: 'stretch', gap: '8px' }}>
                      <div class={`axis-card ${idx === 0 ? 'active' : ''}`} style={{ minHeight: '66px', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ color: '#00d8ff', fontSize: '18px' }}>▲</span>
                        <div>
                          <div style={{ fontSize: '20px', fontWeight: 500, color: '#ffffff' }}>{fx.ident}</div>
                          <div style={{ fontSize: '13px', color: '#aeb5c0' }}>RNAV Intersection</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'center', lineHeight: 1.15 }}>
                        <div style={{ fontSize: '17px', color: '#ffffff' }}>↗ {String(brg).padStart(3, '0')}°</div>
                        <div style={{ fontSize: '15px', color: '#e2e6ed' }}>{distNm.toFixed(1)}<span style={{ fontSize: '11px' }}>NM</span></div>
                      </div>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ minHeight: '66px', fontSize: '15px', color: '#f265ff' }}
                        onClick={() =>
                          onCommand({
                            type: 'FPL_DIRECT_TO',
                            waypoint: { ident: fx.ident, name: fx.ident, kind: 'FIX', lat: fx.lat, lon: fx.lon },
                          })
                        }
                      >
                        D→
                      </button>
                    </div>
                  );
                })}

              {nearestType === 'Airspace' &&
                (world.navdata.airspaces ?? []).slice(0, 12).map((as, idx) => {
                  const pts = as.rings?.[0] ?? [];
                  const inside = (as.rings ?? []).some((ring) => pointInAirspaceRing(t.latDeg, t.lonDeg, ring));
                  const cLat = as.centerLat;
                  const cLon = as.centerLon;
                  const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
                  // Approximate edge distance by checking nearest ring vertex
                  let edgeDistNm = Math.hypot((cLat - t.latDeg) * 60, (cLon - t.lonDeg) * 60 * cosLat);
                  for (let k = 0; k < pts.length; k++) {
                    const d = Math.hypot((pts[k][1] - t.latDeg) * 60, (pts[k][0] - t.lonDeg) * 60 * cosLat);
                    if (d < edgeDistNm) edgeDistNm = d;
                  }
                  const eteSec = t.groundSpeedKt >= 25 ? Math.round((edgeDistNm / t.groundSpeedKt) * 3600) : null;
                  const eteStr =
                    eteSec !== null && eteSec < 3600
                      ? `${String(Math.floor(eteSec / 60)).padStart(2, '0')}:${String(eteSec % 60).padStart(2, '0')}`
                      : null;
                  const isSelAsp = selectedAirspaceName ? selectedAirspaceName === as.name : idx === 0;
                  return (
                    <div
                      key={`${as.name}_${idx}`}
                      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 108px 104px', alignItems: 'center', gap: '8px' }}
                    >
                      <button
                        type="button"
                        class={`axis-card ${isSelAsp ? 'active' : ''}`}
                        style={{
                          minHeight: '72px',
                          padding: '8px 12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          minWidth: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                        onClick={() => setSelectedAirspaceName(as.name)}
                      >
                        <svg width="24" height="24" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                          <rect x="4" y="4" width="16" height="4" rx="1.5" fill="#cfd4dc" />
                          <rect x="6" y="10" width="12" height="4" rx="1.5" fill="#9ea5b0" />
                          <rect x="8" y="16" width="8" height="4" rx="1.5" fill="#7c8490" />
                        </svg>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '18px', fontWeight: 500, color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {as.name}
                          </div>
                          <div style={{ fontSize: '13px', color: '#aeb5c0', textTransform: 'uppercase' }}>
                            CLASS {as.airspaceClass}
                          </div>
                        </div>
                      </button>
                      <div style={{ textAlign: 'center', fontSize: '15.5px', fontWeight: 500, color: inside ? '#ffd400' : '#ffffff', lineHeight: 1.2 }}>
                        {inside ? (
                          <>
                            <div>Inside</div>
                            <div>Airspace</div>
                          </>
                        ) : (
                          <>
                            <div>{edgeDistNm < 2 ? 'Ahead < 2NM' : `Ahead ${edgeDistNm.toFixed(0)}NM`}</div>
                            {eteStr && <div style={{ fontSize: '14px', color: '#cfd4dc' }}>{eteStr}</div>}
                          </>
                        )}
                      </div>
                      <div style={{ textAlign: 'center', fontSize: '14.5px', fontWeight: 500, color: '#ffffff', lineHeight: 1.25 }}>
                        <div style={{ borderBottom: '1.5px solid #cfd4dc', paddingBottom: '2px' }}>
                          {as.upperFt > 0 ? `${as.upperFt}FT MSL` : 'UNL'}
                        </div>
                        <div style={{ paddingTop: '2px' }}>
                          {as.lowerFt <= 0 ? 'Surface' : `${as.lowerFt}FT MSL`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              {nearestType === 'User WPT' &&
                (userWpts.length === 0 ? (
                  <div class="axis-card" style={{ padding: '14px', fontSize: '14px', color: '#9ea5b0', textAlign: 'center' }}>
                    No User Waypoints saved. Open Apps → Quick Actions → User WPTs to create one.
                  </div>
                ) : (
                  userWpts
                    .map((uw) => {
                      const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
                      const dN = (uw.lat - t.latDeg) * 60;
                      const dE = (uw.lon - t.lonDeg) * 60 * cosLat;
                      const distNm = Math.hypot(dN, dE);
                      const brg = ((Math.round((Math.atan2(dE, dN) * 180) / Math.PI) % 360) + 360) % 360 || 360;
                      return { ...uw, distNm, brg };
                    })
                    .sort((a, b) => a.distNm - b.distNm)
                    .map((uw, idx) => (
                      <div key={uw.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 86px 96px', alignItems: 'stretch', gap: '8px' }}>
                        <div class={`axis-card ${idx === 0 ? 'active' : ''}`} style={{ minHeight: '66px', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <span style={{ color: '#00b4ff', fontSize: '16px' }}>■</span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '20px', fontWeight: 500, color: '#00ffff' }}>{uw.ident}</div>
                            <div style={{ fontSize: '13px', color: '#aeb5c0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{uw.name}</div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'center', lineHeight: 1.15 }}>
                          <div style={{ fontSize: '17px', color: '#ffffff' }}>↗ {String(uw.brg).padStart(3, '0')}°</div>
                          <div style={{ fontSize: '15px', color: '#e2e6ed' }}>{uw.distNm.toFixed(1)}<span style={{ fontSize: '11px' }}>NM</span></div>
                        </div>
                        <button
                          type="button"
                          class="axis-pill-btn"
                          style={{ minHeight: '66px', fontSize: '15px', color: '#f265ff' }}
                          onClick={() =>
                            onCommand({
                              type: 'FPL_DIRECT_TO',
                              waypoint: { ident: uw.ident, name: uw.name, kind: 'USER', lat: uw.lat, lon: uw.lon, elevFt: uw.elevFt },
                            })
                          }
                        >
                          D→
                        </button>
                      </div>
                    ))
                ))}

              {!world.navdata.ready && (
                <div class="axis-card" style={{ fontSize: '13px', color: 'var(--axis-cyan)', textAlign: 'center' }}>
                  Loading worldwide airports &amp; runways database…
                </div>
              )}
            </div>

            {/* Exact 27_nearest_menu.png Nearest Menu Modal */}
            {(nearestMenuLocalOpen || mfwMenuOpen || auditScreen === 'nearest_menu') && (
              <div
                class="axis-right-modal-backdrop"
                onClick={() => {
                  setNearestMenuLocalOpen(false);
                  onMfwMenuClose?.();
                }}
              >
                <div
                  class="axis-trainer-modal"
                  style={{ width: '382px', height: '196px', display: 'flex', flexDirection: 'column', padding: '10px 14px 14px' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div class="axis-modal-topbar">
                    <button
                      type="button"
                      class="axis-modal-back-btn"
                      onClick={() => {
                        setNearestMenuLocalOpen(false);
                        onMfwMenuClose?.();
                      }}
                    >
                      <svg width="24" height="20" viewBox="0 0 24 20">
                        <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                      </svg>
                    </button>
                    <span class="axis-modal-title">Nearest Menu</span>
                    <span style={{ width: '26px' }} />
                  </div>

                  <div class="axis-menu-stack">
                    <div class="axis-menu-group">
                      <button
                        type="button"
                        class="axis-menu-row focused"
                        onClick={() => {
                          const order = ['Hard/Soft', 'Hard Only', 'Soft Only'] as const;
                          setNearestSurface(order[(order.indexOf(nearestSurface) + 1) % order.length]);
                        }}
                      >
                        <span>Runway Surface</span>
                        <span class="axis-menu-row-val">{nearestSurface}</span>
                      </button>
                      <button
                        type="button"
                        class="axis-menu-row"
                        onClick={() => setNearestMinRwyFt((v) => (v >= 5000 ? 1000 : v + 1000))}
                      >
                        <span>MIN RWY Length</span>
                        <span class="axis-menu-row-val">
                          {nearestMinRwyFt}
                          <span style={{ fontSize: '12px' }}>FT</span>
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {activeApp === 'WEATHER' && (
          <WeatherAppView
            state={state}
            world={world}
            externalMenuOpen={mfwMenuOpen || auditScreen === 'weather_menu'}
            onExternalMenuClose={onMfwMenuClose}
          />
        )}

        {activeApp === 'TRAFFIC' && (
          <TrafficAppView
            state={state}
            world={world}
            externalMenuOpen={mfwMenuOpen || auditScreen === 'traffic_menu'}
            onExternalMenuClose={onMfwMenuClose}
          />
        )}

        {activeApp === 'EMER' && (
          <>
            <MovingMap
              state={state}
              world={world}
              onCommand={onCommand}
              onRangeChange={onMapRangeChange}
              initialRangeNm={8.0}
              showGlideRange
            />
            <EmerSmartGlideView
              state={state}
              world={world}
              onCommand={onCommand}
              onClose={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'MAP' })}
            />
          </>
        )}

        {activeApp === 'SYSTEM' && (
          <>
            <MovingMap
              state={state}
              world={world}
              onCommand={onCommand}
              onRangeChange={onMapRangeChange}
              initialRangeNm={8.0}
            />

            {/* Exact 25_system_status.png Right-Pane Messages & System Status Modal */}
            <div
              class="axis-right-modal-backdrop top-aligned"
              onClick={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'MAP' })}
            >
              <div
                class="axis-trainer-modal"
                style={{ width: '503px', height: '596px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
                onClick={(e) => e.stopPropagation()}
              >
                <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
                  <button
                    type="button"
                    class="axis-modal-back-btn"
                    onClick={() => onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'MAP' })}
                  >
                    <svg width="24" height="20" viewBox="0 0 24 20">
                      <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                    </svg>
                  </button>
                  <span class="axis-modal-title">Messages</span>
                  <span style={{ width: '26px' }} />
                </div>

                <div class="axis-vtab-wrap" style={{ flex: 1, minHeight: 0 }}>
                  <div
                    class="axis-vtab-body"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '16px',
                      padding: '14px 14px',
                      overflowY: 'auto',
                    }}
                  >
                    {msgTab === 'SYSTEM' && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                          <span
                            style={{
                              width: '10px',
                              height: '10px',
                              borderRadius: '50%',
                              background: '#3d6de8',
                              marginTop: '6px',
                              flexShrink: 0,
                            }}
                          />
                          <div>
                            <div style={{ fontSize: '18px', fontWeight: 500, color: '#ffffff' }}>
                              WT G1000 NXi Sync
                            </div>
                            <div style={{ fontSize: '15px', color: '#cfd4dc' }}>
                              {state.wtSync?.connected
                                ? `Connected (${state.wtSync.unit.toUpperCase()}${state.wtSync.enhancementsVer ? `, Enh v${state.wtSync.enhancementsVer}` : ''})`
                                : 'Standby — waiting for in-sim G1000 NXi plugin'}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                          <span
                            style={{
                              width: '10px',
                              height: '10px',
                              borderRadius: '50%',
                              background: '#3d6de8',
                              marginTop: '6px',
                              flexShrink: 0,
                            }}
                          />
                          <div>
                            <div style={{ fontSize: '18px', fontWeight: 500, color: '#ffffff' }}>SIMULATOR</div>
                            <div style={{ fontSize: '15px', color: '#cfd4dc', lineHeight: 1.28 }}>
                              Sim mode is active. Do not use for navigation.
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                          <span style={{ width: '10px', flexShrink: 0 }} />
                          <div>
                            <div style={{ fontSize: '18px', fontWeight: 500, color: '#ffffff' }}>
                              Worldwide Navdata
                            </div>
                            <div style={{ fontSize: '15px', color: '#cfd4dc' }}>
                              {world.navdata.ready
                                ? '71,366 Airports & Runways Active · SEQ #' + state.seq
                                : 'Loading Navdata Index...'}
                            </div>
                          </div>
                        </div>
                      </>
                    )}

                    {msgTab === 'ALERTS' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {state.alerts.length === 0 ? (
                          <div style={{ fontSize: '16px', color: '#9ea5b0' }}>No active CAS alerts.</div>
                        ) : (
                          state.alerts.map((al) => (
                            <div
                              key={al.id}
                              style={{
                                padding: '8px 10px',
                                borderRadius: '6px',
                                background: '#14171c',
                                borderLeft: `3px solid ${al.severity === 'WARNING' ? '#ff3b30' : '#ffe600'}`,
                              }}
                            >
                              <div style={{ fontSize: '17px', fontWeight: 600, color: '#ffffff' }}>{al.message}</div>
                              <div style={{ fontSize: '13px', color: '#9ea5b0' }}>{al.severity}</div>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {msgTab === 'MAINT' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', overflowY: 'auto' }}>
                        <div>
                          <div style={{ fontSize: '12.5px', color: '#9ea5b0', marginBottom: '5px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                            Airframe &amp; Display Topology
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              class={`axis-pill-btn ${state.config.airframeId === 'c172_g1000' ? 'selected' : ''}`}
                              style={{ height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                              onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', airframeId: 'c172_g1000' })}
                            >
                              C172 (4-Cyl)
                            </button>
                            <button
                              type="button"
                              class={`axis-pill-btn ${state.config.airframeId === 'c182t_g1000' ? 'selected' : ''}`}
                              style={{ height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                              onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', airframeId: 'c182t_g1000' })}
                            >
                              CT182T (6-Cyl)
                            </button>
                            <button
                              type="button"
                              class={`axis-pill-btn ${state.config.topology === 'single_116nc' ? 'selected' : ''}`}
                              style={{ height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                              onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', topology: 'single_116nc' })}
                            >
                              11.6&quot; Split
                            </button>
                            <button
                              type="button"
                              class={`axis-pill-btn ${state.config.topology === 'dual_pfd_mfd' ? 'selected' : ''}`}
                              style={{ height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                              onClick={() => onCommand({ type: 'SYSTEM_SET_CONFIG', topology: 'dual_pfd_mfd' })}
                            >
                              Dual PFD+MFD
                            </button>
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12.5px', color: '#9ea5b0', marginBottom: '5px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                            LRU &amp; Live Sensor Status
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                            {[
                              {
                                name: 'AHRS 1',
                                ok: true,
                                val: `HDG ${String(Math.round(((t.headingMagDeg % 360) + 360) % 360)).padStart(3, '0')}° · ${t.gLoad.toFixed(1)}G`,
                              },
                              {
                                name: 'ADC 1',
                                ok: true,
                                val: `OAT ${Math.round(t.oatC)}°C · ${t.baroInHg.toFixed(2)}"`,
                              },
                              {
                                name: 'GPS 1',
                                ok: true,
                                val: `${Math.abs(t.latDeg).toFixed(2)}${t.latDeg >= 0 ? 'N' : 'S'} ${Math.abs(t.lonDeg).toFixed(2)}${t.lonDeg >= 0 ? 'E' : 'W'}`,
                              },
                              {
                                name: 'GFC 500',
                                ok: true,
                                val: state.afcs.apEngaged
                                  ? `AP ${state.afcs.lateralActive}/${state.afcs.verticalActive}`
                                  : 'STBY · FD ' + (state.afcs.fdActive ? 'ON' : 'OFF'),
                              },
                              {
                                name: 'EIS 1',
                                ok: t.engine.busVolts > 22,
                                val: `${t.engine.busVolts.toFixed(1)}V · ${Math.round(t.engine.rpm)} RPM`,
                              },
                              {
                                name: 'XPDR 1',
                                ok: t.radios.xpdrMode !== 'STBY',
                                val: `${t.radios.xpdrCode} · ${t.radios.xpdrMode}`,
                              },
                            ].map((lru) => (
                              <div
                                key={lru.name}
                                style={{
                                  background: '#14171c',
                                  border: '1px solid #2b303a',
                                  borderRadius: '5px',
                                  padding: '5px 8px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '1px',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#ffffff' }}>{lru.name}</span>
                                  <span
                                    style={{
                                      fontSize: '10.5px',
                                      fontWeight: 700,
                                      color: lru.ok ? '#3fe64a' : '#ffe600',
                                    }}
                                  >
                                    {lru.ok ? '● OK' : '● STBY'}
                                  </span>
                                </div>
                                <div style={{ fontSize: '11.5px', color: '#cfd4dc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {lru.val}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12.5px', color: '#9ea5b0', marginBottom: '5px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                            Active Databases
                          </div>
                          <div
                            style={{
                              background: '#14171c',
                              border: '1px solid #2b303a',
                              borderRadius: '5px',
                              padding: '6px 9px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                              fontSize: '12.5px',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span style={{ color: '#9ea5b0' }}>Worldwide Navdata</span>
                              <span style={{ color: world.navdata.ready ? '#3fe64a' : '#ffe600', fontWeight: 600 }}>
                                {world.navdata.ready ? '71,366 Apts Active' : 'Loading...'}
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span style={{ color: '#9ea5b0' }}>SVT / VSD Terrain</span>
                              <span style={{ color: world.terrain?.source === 'terrarium' ? '#3fe64a' : '#00ffff', fontWeight: 600 }}>
                                {world.terrain?.source === 'terrarium' ? 'Terrarium Dual-Res DEM' : 'Synthetic Fallback'}
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span style={{ color: '#9ea5b0' }}>Weather &amp; Traffic</span>
                              <span style={{ color: '#ffffff' }}>
                                {world.weather.length} METAR · {world.traffic.length} TFC
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span style={{ color: '#9ea5b0' }}>WT G1000 NXi Bridge</span>
                              <span style={{ color: state.wtSync?.connected ? '#3fe64a' : '#cfd4dc', fontWeight: 600 }}>
                                {state.wtSync?.connected ? `Live v${state.wtSync.enhancementsVer ?? 'NXi'}` : 'Standby'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {msgTab === 'CONNEXT' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '15px', color: '#cfd4dc' }}>
                        <div style={{ fontSize: '18px', color: '#ffffff', fontWeight: 500 }}>AXIS Bridge &amp; iPad PWA</div>
                        <div>Display Unit: {displayId} ({disp.role})</div>
                        <div>WT G1000 Sync Mode: {state.wtSync?.syncMode ?? 'auto'}</div>
                        <button
                          type="button"
                          class="axis-pill-btn selected"
                          style={{ alignSelf: 'flex-start' }}
                          onClick={() =>
                            onCommand({
                              type: 'WT_SET_SYNC_MODE',
                              mode: state.wtSync?.syncMode === 'standalone' ? 'auto' : 'standalone',
                            })
                          }
                        >
                          Toggle WT Sync ({state.wtSync?.syncMode === 'standalone' ? 'Standalone' : 'Auto'})
                        </button>
                      </div>
                    )}

                    {msgTab === 'TIMERS' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                          <span style={{ fontSize: '18px', color: '#ffffff', fontWeight: 500 }}>Quick Timer</span>
                          <span style={{ fontSize: '13px', color: '#00ffff', fontWeight: 600 }}>
                            {state.pfwOptions?.timerMode === 'DOWN' ? 'COUNT DOWN' : 'COUNT UP'}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: '30px',
                            color:
                              state.pfwOptions?.timerMode === 'DOWN' &&
                              state.pfwOptions.timerElapsedSec >= state.pfwOptions.timerTargetSec
                                ? '#ffbe00'
                                : 'var(--axis-cyan)',
                            fontWeight: 600,
                            letterSpacing: '0.04em',
                          }}
                        >
                          {formatTimer()}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <button
                            type="button"
                            class={`axis-pill-btn ${state.pfwOptions?.timerRunning ? 'selected' : 'cyan-outline'}`}
                            style={{ height: '48px', fontSize: '16px', fontWeight: 600 }}
                            onClick={() => onCommand({ type: 'TIMER_ACTION', action: 'START_STOP' })}
                          >
                            {state.pfwOptions?.timerRunning ? 'Stop' : 'Start'}
                          </button>
                          <button
                            type="button"
                            class="axis-pill-btn"
                            style={{ height: '48px', fontSize: '16px' }}
                            onClick={() => onCommand({ type: 'TIMER_ACTION', action: 'RESET' })}
                          >
                            Reset
                          </button>
                        </div>

                        <div style={{ fontSize: '12.5px', color: '#9ea5b0', marginTop: '4px' }}>
                          Countdown Presets (Hold / Approach / Tank Switch)
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '7px' }}>
                          {[
                            { label: '1 MIN', sec: 60 },
                            { label: '3 MIN', sec: 180 },
                            { label: '5 MIN', sec: 300 },
                            { label: '15 MIN', sec: 900 },
                            { label: '30 MIN', sec: 1800 },
                            { label: '60 MIN', sec: 3600 },
                          ].map((p) => (
                            <button
                              key={p.sec}
                              type="button"
                              class={`axis-pill-btn ${
                                state.pfwOptions?.timerMode === 'DOWN' && state.pfwOptions?.timerTargetSec === p.sec
                                  ? 'active-cyan'
                                  : ''
                              }`}
                              style={{ height: '42px', fontSize: '13.5px', fontWeight: 600 }}
                              onClick={() => onCommand({ type: 'TIMER_ACTION', action: 'SET_DOWN', targetSec: p.sec })}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right-Side 5 Vertical Category Tabs (Exact 25_system_status.png!) */}
                  <div class="axis-vtab-rail" style={{ width: '92px' }}>
                    {(
                      [
                        ['ALERTS', 'Alerts', state.alerts.length || null],
                        ['SYSTEM', 'System', 2],
                        ['MAINT', 'Maint.', 1],
                        ['CONNEXT', 'Connext', null],
                        ['TIMERS', 'Timers & MSG', null],
                      ] as const
                    ).map(([id, label, badge]) => (
                      <button
                        key={id}
                        type="button"
                        class={`axis-vtab ${msgTab === id ? 'active' : ''}`}
                        style={{ height: '64px', fontSize: '15px' }}
                        onClick={() => setMsgTab(id)}
                      >
                        {badge !== null && (
                          <span
                            style={{
                              position: 'absolute',
                              top: '4px',
                              right: '4px',
                              width: '17px',
                              height: '17px',
                              borderRadius: '50%',
                              background: '#ffffff',
                              color: '#0d1015',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {badge}
                          </span>
                        )}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </>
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

      {/* Garmin AXIS User Waypoints Create & Manage Modal (Pilot's Guide: User Waypoint, Create and Edit!) */}
      {userWptsOpen && (
        <div class="axis-right-modal-backdrop top-aligned" onClick={() => setUserWptsOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '430px', height: '550px', display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
              <button type="button" class="axis-modal-back-btn" onClick={() => setUserWptsOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">User Waypoints ({userWpts.length})</span>
              <span style={{ width: '26px' }} />
            </div>

            {/* Create at Present Position or Radial/Distance from Aircraft (Garmin AXIS Touch Keyboard — ZERO native HTML inputs!) */}
            <div class="axis-card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px' }}>
              <AxisTouchKeyboard
                value={userWptIdent}
                maxLength={6}
                compact={true}
                placeholder={`USR${String(userWpts.length + 1).padStart(2, '0')}`}
                onChange={(next) => setUserWptIdent(next.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                onEnter={() => { /* saved via buttons below */ }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <div class="axis-menu-row" style={{ height: '38px', padding: '0 6px', justifyContent: 'space-between', cursor: 'default' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ width: '28px', height: '28px', padding: 0, fontSize: '14px' }}
                    onClick={() => setUserWptBrg(String(((Number(userWptBrg || '360') - 10 + 360) % 360) || 360))}
                  >
                    −
                  </button>
                  <span style={{ fontSize: '12.5px', color: '#cfd4dc' }}>
                    BRG <strong style={{ color: '#00f0ff' }}>{String(Number(userWptBrg || '360')).padStart(3, '0')}°</strong>
                  </span>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ width: '28px', height: '28px', padding: 0, fontSize: '14px' }}
                    onClick={() => setUserWptBrg(String(((Number(userWptBrg || '360') + 10) % 360) || 360))}
                  >
                    +
                  </button>
                </div>
                <div class="axis-menu-row" style={{ height: '38px', padding: '0 6px', justifyContent: 'space-between', cursor: 'default' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ width: '28px', height: '28px', padding: 0, fontSize: '14px' }}
                    onClick={() => setUserWptDist(String(Math.max(1, Number(userWptDist || '5') - 1)))}
                  >
                    −
                  </button>
                  <span style={{ fontSize: '12.5px', color: '#cfd4dc' }}>
                    DIS <strong style={{ color: '#00f0ff' }}>{Number(userWptDist || '5')}NM</strong>
                  </span>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ width: '28px', height: '28px', padding: 0, fontSize: '14px' }}
                    onClick={() => setUserWptDist(String(Math.min(100, Number(userWptDist || '5') + 1)))}
                  >
                    +
                  </button>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  class="axis-pill-btn cyan-outline"
                  style={{ height: '42px', fontSize: '13.5px', fontWeight: 600 }}
                  onClick={() => {
                    const ident = userWptIdent.trim() || `USR${String(userWpts.length + 1).padStart(2, '0')}`;
                    const next = [
                      {
                        id: `${Date.now()}`,
                        ident,
                        name: `Present Pos (${t.latDeg.toFixed(2)}, ${t.lonDeg.toFixed(2)})`,
                        lat: t.latDeg,
                        lon: t.lonDeg,
                        elevFt: Math.round(t.indicatedAltFt),
                      },
                      ...userWpts.filter((u) => u.ident !== ident),
                    ].slice(0, 20);
                    saveUserWpts(next);
                    setUserWptIdent('');
                  }}
                >
                  + Save Present Pos
                </button>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '42px', fontSize: '13.5px', fontWeight: 600 }}
                  onClick={() => {
                    const ident = userWptIdent.trim() || `RAD${String(userWpts.length + 1).padStart(2, '0')}`;
                    const brgDeg = ((Number(userWptBrg) || 360) % 360) * (Math.PI / 180);
                    const distNm = Math.max(0.1, Math.min(250, Number(userWptDist) || 5.0));
                    const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
                    const lat = t.latDeg + (distNm * Math.cos(brgDeg)) / 60;
                    const lon = t.lonDeg + (distNm * Math.sin(brgDeg)) / (60 * cosLat);
                    const next = [
                      {
                        id: `${Date.now()}`,
                        ident,
                        name: `${String(Math.round(Number(userWptBrg) || 360)).padStart(3, '0')}° / ${distNm.toFixed(1)}NM`,
                        lat,
                        lon,
                        elevFt: Math.round(t.indicatedAltFt),
                      },
                      ...userWpts.filter((u) => u.ident !== ident),
                    ].slice(0, 20);
                    saveUserWpts(next);
                    setUserWptIdent('');
                  }}
                >
                  + Save BRG/DIS
                </button>
              </div>
            </div>

            {/* Saved User Waypoint List */}
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {userWpts.length === 0 ? (
                <div class="axis-card" style={{ padding: '14px', fontSize: '13.5px', color: '#9ea5b0', textAlign: 'center' }}>
                  No user waypoints saved yet. Tap &ldquo;+ Save Present Pos&rdquo; or enter BRG/DIS to create one — it will appear on the Moving Map.
                </div>
              ) : (
                userWpts.map((uw) => (
                  <div
                    key={uw.id}
                    class="axis-card"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px' }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '17px', fontWeight: 600, color: '#00ffff' }}>{uw.ident}</div>
                      <div style={{ fontSize: '12px', color: '#cfd4dc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {uw.name}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                      <button
                        type="button"
                        class="axis-pill-btn selected"
                        style={{ height: '34px', padding: '0 9px', fontSize: '12px' }}
                        onClick={() => {
                          onCommand({
                            type: 'FPL_DIRECT_TO',
                            waypoint: { ident: uw.ident, name: uw.name, kind: 'USER', lat: uw.lat, lon: uw.lon, elevFt: uw.elevFt },
                          });
                          setUserWptsOpen(false);
                        }}
                      >
                        D→
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '34px', padding: '0 9px', fontSize: '12px' }}
                        onClick={() => {
                          onCommand({
                            type: 'FPL_APPEND_WAYPOINT',
                            waypoint: { ident: uw.ident, name: uw.name, kind: 'USER', lat: uw.lat, lon: uw.lon, elevFt: uw.elevFt },
                          });
                          setUserWptsOpen(false);
                        }}
                      >
                        +FPL
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '34px', width: '34px', padding: 0, fontSize: '12px', color: '#ff6b6b' }}
                        onClick={() => saveUserWpts(userWpts.filter((x) => x.id !== uw.id))}
                        title="Delete User Waypoint"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Authentic Garmin AXIS Tabbed Apps Window Modal (Exact 03_apps.png W=462 H=535 top=109 right=0!) */}
      {appsGridOpen && (
        <div class="axis-right-modal-backdrop apps-aligned" onClick={() => setAppsGridOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '462px', height: '535px', display: 'flex', flexDirection: 'column', padding: '12px 12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
              <button type="button" class="axis-modal-back-btn" onClick={() => setAppsGridOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Apps</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-vtab-wrap" style={{ flex: 1, minHeight: 0 }}>
              <div
                class="axis-vtab-body"
                style={{
                  padding: '10px 10px',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '8px 6px',
                  alignContent: 'start',
                }}
              >
                {appsTab === 'PRIMARY' &&
                  (
                    [
                      { id: 'MAP' as MfwAppId, label: 'Map' },
                      { id: 'WPT' as MfwAppId, label: 'Waypoint' },
                      { id: 'FPL' as MfwAppId, label: 'Flight Plan' },
                      { id: 'TRAFFIC' as MfwAppId, label: 'Traffic' },
                      { id: 'WEATHER' as MfwAppId, label: 'Weather' },
                      { id: 'CHARTS' as MfwAppId, label: 'Charts' },
                      { id: 'NEAREST' as MfwAppId, label: 'Nearest' },
                      { id: 'ENGINE' as MfwAppId, label: 'Engine' },
                    ] as const
                  ).map((item) => {
                    const isAct = activeApp === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        class={`axis-dock-btn ${isAct ? 'active' : ''}`}
                        style={{
                          height: '82px',
                          padding: '6px 4px',
                          gap: '6px',
                          background: isAct ? undefined : 'transparent',
                          border: isAct ? undefined : 'none',
                        }}
                        onClick={() => {
                          onCommand({ type: 'DISPLAY_SET_APP', displayId, app: item.id });
                          setAppsGridOpen(false);
                        }}
                      >
                        <DockIcon app={item.id} size={38} />
                        <span style={{ fontSize: '15.5px', fontWeight: 500 }}>{item.label}</span>
                      </button>
                    );
                  })}

                {appsTab === 'QUICK' &&
                  [
                    {
                      key: 'DIRECT_TO',
                      label: 'Direct To',
                      icon: (
                        <svg width="40" height="34" viewBox="0 0 28 22">
                          <text x="2" y="16" fill="#ffffff" font-size="16" font-weight="700">
                            D
                          </text>
                          <path d="M2 11 H23 M17 5 L24 11 L17 17" fill="none" stroke="#f265ff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                      ),
                      action: () => {
                        setAppsGridOpen(false);
                        onOpenDirectTo?.();
                      },
                    },
                    {
                      key: 'PROC',
                      label: 'PROC',
                      icon: (
                        <svg width="38" height="38" viewBox="0 0 26 26">
                          <path d="M5 21 L14 6 C18 4 22 6 20 11 C19 14 14 14 10 13" fill="none" stroke="#f265ff" stroke-width="2.6" stroke-linecap="round" />
                          <circle cx="5" cy="21" r="2.2" fill="#00e5ff" />
                        </svg>
                      ),
                      action: () => {
                        setFplProcRequested(true);
                        onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'FPL' });
                        setAppsGridOpen(false);
                      },
                    },
                    {
                      key: 'INHIBITS',
                      label: 'Inhibits',
                      icon: (
                        <svg width="38" height="38" viewBox="0 0 24 24">
                          <circle cx="12" cy="12" r="9.5" fill="none" stroke="#c850d8" stroke-width="2.1" />
                          <path d="M12 6a4 4 0 0 1 4 4v4l1.5 1.5h-11L8 14v-4a4 4 0 0 1 4-4z" fill="#ffffff" />
                          <line x1="6" y1="18" x2="18" y2="6" stroke="#c850d8" stroke-width="2.3" />
                        </svg>
                      ),
                      action: () => {
                        setAppsGridOpen(false);
                        setInhibitsModalOpen(true);
                      },
                    },
                    {
                      key: 'RADIOS',
                      label: 'Radios',
                      icon: (
                        <svg width="38" height="38" viewBox="0 0 24 24">
                          <circle cx="12" cy="11" r="2.5" fill="#00e5ff" />
                          <path d="M12 13.5 V21 M7.5 15 A6 6 0 0 1 7.5 7 M16.5 15 A6 6 0 0 0 16.5 7 M4.5 17.5 A10 10 0 0 1 4.5 4.5 M19.5 17.5 A10 10 0 0 0 19.5 4.5" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" />
                        </svg>
                      ),
                      action: () => {
                        setAppsGridOpen(false);
                        setActiveSettingsModal('RADIOS_HUB');
                      },
                    },
                    {
                      key: 'AUTOPILOT',
                      label: 'Autopilot',
                      icon: (
                        <svg width="42" height="34" viewBox="0 0 32 22">
                          <polygon points="2,15 14,9 14,13 2,17" fill="#f265ff" />
                          <polygon points="30,15 18,9 18,13 30,17" fill="#f265ff" />
                          <polygon points="10,13 16,10 22,13 16,12" fill="#ffffff" />
                        </svg>
                      ),
                      action: () => {
                        onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'AFCS' });
                        setAppsGridOpen(false);
                      },
                    },
                    {
                      key: 'USER_WPTS',
                      label: 'User WPTs',
                      icon: (
                        <svg width="38" height="38" viewBox="0 0 24 24">
                          <path d="M12 2 C7.5 2 4 5.5 4 10 C4 16 12 22 12 22 C12 22 20 16 20 10 C20 5.5 16.5 2 12 2 Z" fill="#00b4ff" />
                          <circle cx="12" cy="10" r="3.2" fill="#06080c" />
                        </svg>
                      ),
                      action: () => {
                        setAppsGridOpen(false);
                        setUserWptsOpen(true);
                      },
                    },
                    {
                      key: 'EMER',
                      label: 'Emergency',
                      icon: (
                        <svg width="38" height="38" viewBox="0 0 24 24">
                          <polygon points="12,3 22,20 2,20" fill="#1e88e5" />
                          <rect x="11" y="9" width="2.2" height="6" fill="#ffffff" />
                          <circle cx="12.1" cy="17.5" r="1.2" fill="#ffffff" />
                        </svg>
                      ),
                      action: () => {
                        onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'EMER' });
                        setAppsGridOpen(false);
                      },
                    },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      class="axis-dock-btn"
                      style={{ height: '86px', padding: '8px 4px', gap: '7px', background: 'transparent', border: 'none' }}
                      onClick={item.action}
                    >
                      {item.icon}
                      <span style={{ fontSize: '15.5px', fontWeight: 500 }}>{item.label}</span>
                    </button>
                  ))}

                {appsTab === 'SETTINGS' &&
                  [
                    {
                      key: 'CONN',
                      label: 'Connectivity',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <path d="M9 4 L15 9 L9 14 L15 19 L9 22 V4 M5 8 L15 16 M5 16 L15 8" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round" />
                          <path d="M17 9a5 5 0 0 1 0 6M19.5 6.5a8.5 8.5 0 0 1 0 11" fill="none" stroke="#28a0ff" stroke-width="1.8" stroke-linecap="round" />
                        </svg>
                      ),
                    },
                    {
                      key: 'TIMERS',
                      label: 'Timers',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <circle cx="11" cy="13" r="7.5" fill="none" stroke="#ffffff" stroke-width="1.9" />
                          <path d="M8.5 3h5M11 3v2.5M11 13l4-3.5" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" />
                        </svg>
                      ),
                    },
                    {
                      key: 'DB',
                      label: 'Databases',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <ellipse cx="12" cy="6" rx="7.5" ry="3" fill="#ffffff" />
                          <path d="M4.5 6v4.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6" fill="none" stroke="#ffffff" stroke-width="2" />
                          <path d="M4.5 11v4.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V11" fill="none" stroke="#ffffff" stroke-width="2" />
                          <path d="M4.5 16v3c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-3" fill="none" stroke="#ffffff" stroke-width="2" />
                        </svg>
                      ),
                    },
                    {
                      key: 'LRU',
                      label: 'LRU Info',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <rect x="7" y="3" width="10" height="18" rx="1.5" fill="none" stroke="#ffffff" stroke-width="1.9" />
                          <line x1="11" y1="6" x2="11" y2="18" stroke="#cfd4dc" stroke-width="1.6" />
                          <line x1="14" y1="6" x2="14" y2="18" stroke="#cfd4dc" stroke-width="1.6" />
                        </svg>
                      ),
                    },
                    {
                      key: 'CLEAN',
                      label: 'Screen Clean',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <path d="M6 12 Q12 6 18 11 L17 19 Q11 16 7 19 Z" fill="#dfe4ec" />
                          <path d="M5 5l1 2.5L8.5 8.5 6 9.5 5 12 4 9.5 1.5 8.5 4 7.5 Z" fill="#ffffff" />
                        </svg>
                      ),
                    },
                    {
                      key: 'SENSORS',
                      label: 'Sensors',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <rect x="9" y="5" width="6" height="4" transform="rotate(-35 12 7)" fill="#ffffff" />
                          <line x1="4" y1="11" x2="17" y2="3" stroke="#ffffff" stroke-width="2" />
                          <polygon points="15,12 20,21 10,21" fill="#9ea5b0" />
                        </svg>
                      ),
                    },
                    {
                      key: 'DISPLAY',
                      label: 'Display',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <rect x="3" y="5" width="18" height="13" rx="2" fill="#184a8e" stroke="#ffffff" stroke-width="1.8" />
                          <rect x="4" y="12" width="16" height="5" fill="#4f8245" />
                          <line x1="4" y1="12" x2="20" y2="12" stroke="#ffffff" stroke-width="1.4" />
                        </svg>
                      ),
                    },
                    {
                      key: 'UNITS',
                      label: 'Units & Time',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <circle cx="11" cy="12" r="7.5" fill="none" stroke="#ffffff" stroke-width="1.9" />
                          <path d="M11 7v5l3.5 2" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" />
                        </svg>
                      ),
                    },
                    {
                      key: 'ALERTS',
                      label: 'Alerts',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <path d="M12 4a5 5 0 0 1 5 5v5l2 2H5l2-2V9a5 5 0 0 1 5-5z" fill="#ffffff" />
                          <circle cx="12" cy="19" r="2" fill="#ffffff" />
                        </svg>
                      ),
                    },
                    {
                      key: 'SIM',
                      label: 'Simulator',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <circle cx="12" cy="10" r="7.5" fill="none" stroke="#ffffff" stroke-width="1.8" />
                          <polygon points="10,6.5 16.5,10 10,13.5" fill="#00b4ff" />
                          <text x="12" y="23" text-anchor="middle" fill="#cfd4dc" font-size="6.5" font-weight="700">
                            DEMO
                          </text>
                        </svg>
                      ),
                    },
                    {
                      key: 'BRIGHT',
                      label: 'Brightness',
                      icon: (
                        <svg width="36" height="36" viewBox="0 0 24 24">
                          <circle cx="12" cy="12" r="4.5" fill="#ffffff" />
                          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.2 2.2M16.5 16.5l2.2 2.2M18.7 5.3l-2.2 2.2M7.5 16.5l-2.2 2.2" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" />
                        </svg>
                      ),
                    },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      class="axis-dock-btn"
                      style={{ height: '84px', padding: '6px 4px', gap: '5px', background: 'transparent', border: 'none' }}
                      onClick={() => {
                        setAppsGridOpen(false);
                        if (item.key === 'CLEAN') {
                          onOpenScreenClean?.();
                        } else if (item.key === 'BRIGHT') {
                          onOpenBrightness?.();
                        } else if (item.key === 'TIMERS') {
                          setMsgTab('TIMERS');
                          onCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'SYSTEM' });
                        } else if (item.key === 'CONN') {
                          setActiveSettingsModal('CONNECTIVITY');
                        } else if (item.key === 'DB') {
                          setActiveSettingsModal('DATABASES');
                        } else if (item.key === 'LRU') {
                          setActiveSettingsModal('LRU');
                        } else if (item.key === 'SENSORS') {
                          setActiveSettingsModal('SENSORS');
                        } else if (item.key === 'DISPLAY') {
                          setActiveSettingsModal('DISPLAY');
                        } else if (item.key === 'UNITS') {
                          setActiveSettingsModal('UNITS');
                        } else if (item.key === 'ALERTS') {
                          setActiveSettingsModal('ALERTS');
                        } else if (item.key === 'SIM') {
                          setActiveSettingsModal('SIMULATOR');
                        }
                      }}
                    >
                      {item.icon}
                      <span style={{ fontSize: '15px', fontWeight: 500 }}>{item.label}</span>
                    </button>
                  ))}
              </div>

              {/* Right-Side Vertical Category Tabs (Exact 03_apps.png / 20_apps_quick_actions.png / 21_apps_settings_tools.png!) */}
              <div class="axis-vtab-rail" style={{ width: '94px' }}>
                <button
                  type="button"
                  class={`axis-vtab ${appsTab === 'PRIMARY' ? 'active' : ''}`}
                  style={{ height: '72px' }}
                  onClick={() => setAppsTab('PRIMARY')}
                >
                  Primary
                </button>
                <button
                  type="button"
                  class={`axis-vtab ${appsTab === 'QUICK' ? 'active' : ''}`}
                  style={{ height: '72px' }}
                  onClick={() => setAppsTab('QUICK')}
                >
                  Quick Actions
                </button>
                <button
                  type="button"
                  class={`axis-vtab ${appsTab === 'SETTINGS' ? 'active' : ''}`}
                  style={{ height: '72px' }}
                  onClick={() => setAppsTab('SETTINGS')}
                >
                  Settings &amp; Tools
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Authentic Garmin AXIS PFW Menu Overlay (Exact 10_menu.png W=382 H=485 botGap=28!) */}
      {pfwMenuVisible && (
        <div
          class="axis-right-modal-backdrop"
          onClick={() => {
            setPfwSubPage('MAIN');
            onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' });
          }}
        >
          <div
            class="axis-trainer-modal"
            style={{ width: '382px', height: '485px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
              <button
                type="button"
                class="axis-modal-back-btn"
                onClick={() => {
                  if (pfwSubPage !== 'MAIN') {
                    setPfwSubPage('MAIN');
                  } else {
                    onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' });
                  }
                }}
              >
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">
                {pfwSubPage === 'SETTINGS' ? 'PFW Settings' : pfwSubPage === 'MINIMUMS' ? 'BARO Minimums' : 'PFW Menu'}
              </span>
              <span style={{ width: '26px' }} />
            </div>

            {pfwSubPage === 'MAIN' ? (
              <div class="axis-menu-stack">
                {/* Group 1: CDI & OBS (Exact 10_menu.png!) */}
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row focused"
                    onClick={() => onCommand({ type: 'CDI_CYCLE_SOURCE' })}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="9.5" fill="none" stroke="#ffffff" stroke-width="1.8" />
                        <path d="M12 4.5 L12 19.5" stroke="#f265ff" stroke-width="2.2" />
                        <polygon points="12,4 9.5,8.5 14.5,8.5" fill="#f265ff" />
                        <circle cx="7.5" cy="12" r="1.2" fill="#ffffff" />
                        <circle cx="16.5" cy="12" r="1.2" fill="#ffffff" />
                      </svg>
                      <span>CDI</span>
                    </span>
                    <span
                      class={`axis-menu-row-val ${state.cdiSource === 'GPS' ? 'magenta' : ''}`}
                      style={state.cdiSource !== 'GPS' ? { color: '#00ff00' } : undefined}
                    >
                      {state.cdiSource === 'GPS' ? 'FMS' : state.cdiSource}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    style={{ opacity: state.flightPlan.obsActive ? 1 : 0.72 }}
                    onClick={() => onCommand({ type: 'FPL_TOGGLE_OBS' })}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="8.5" fill="none" stroke="#9aa3af" stroke-width="1.7" />
                        <circle cx="12" cy="12" r="2.2" fill="#2870e8" />
                        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="#9aa3af" stroke-width="1.7" />
                      </svg>
                      <span>OBS</span>
                    </span>
                    <span class={`axis-toggle-pill ${state.flightPlan.obsActive ? 'on' : ''}`} />
                  </button>
                </div>

                {/* Group 2: Timer / Minimums / Synthetic Vision / PFW Settings (Exact 10_menu.png!) */}
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => onCommand({ type: 'TIMER_ACTION', action: 'START_STOP' })}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                        <circle cx="12" cy="13" r="8" fill="none" stroke="#ffffff" stroke-width="1.8" />
                        <path d="M9.5 3h5M12 3v2.5M12 13l4-3.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" />
                      </svg>
                      <span>Timer</span>
                    </span>
                    <span class="axis-menu-row-val">{formatTimer()}</span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setPfwSubPage('MINIMUMS')}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                        <path d="M12 4v6l-4 3 4 3v4" fill="none" stroke="#00e5ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                      <span>Minimums</span>
                    </span>
                    {state.bugs.minimumsFt !== null && (
                      <span class="axis-menu-row-val">{state.bugs.minimumsFt}FT</span>
                    )}
                  </button>
                </div>

                {/* Group 3: Synthetic Vision / PFW Settings (Exact 10_menu.png 3-group separation!) */}
                <div class="axis-menu-group">
                  <button type="button" class="axis-menu-row" onClick={onToggleSvt}>
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                        <rect x="2" y="4" width="20" height="16" rx="2.5" fill="#183868" />
                        <polygon points="3,18 9,9 14,15 17,11 21,18" fill="#5da65a" />
                        <polygon points="9,9 11.2,11.8 7.4,11.8" fill="#ffffff" />
                      </svg>
                      <span>Synthetic Vision</span>
                    </span>
                    <span class="axis-menu-row-val">{svtEnabled ? 'Auto' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setPfwSubPage('SETTINGS')}
                  >
                    <span class="axis-menu-row-left">
                      <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                        <rect x="2.5" y="4" width="19" height="15" rx="2" fill="none" stroke="#cfd4dc" stroke-width="1.6" />
                        <path d="M3.5 11.5h17" stroke="#62b4ff" stroke-width="1.4" />
                        <path d="M8 14.5l4-3 4 3" fill="none" stroke="#ffffff" stroke-width="1.5" />
                      </svg>
                      <span>PFW Settings</span>
                    </span>
                  </button>
                </div>
              </div>
            ) : pfwSubPage === 'MINIMUMS' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
                <div class="axis-cyan-readout" style={{ fontSize: '30px', marginTop: '6px' }}>
                  {state.bugs.minimumsFt !== null ? `${state.bugs.minimumsFt} FT` : 'OFF'}
                </div>

                {/* Precision ±100 / ±10 FT BARO DA/MDA Steppers */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                  {[
                    { lbl: '−100', d: -100 },
                    { lbl: '−10', d: -10 },
                    { lbl: '+10', d: 10 },
                    { lbl: '+100', d: 100 },
                  ].map((s) => (
                    <button
                      key={s.lbl}
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '54px', fontSize: '16px', fontWeight: 600 }}
                      onClick={() => {
                        const base = state.bugs.minimumsFt ?? Math.max(200, Math.round(t.indicatedAltFt / 100) * 100);
                        const next = Math.max(0, Math.min(18000, base + s.d));
                        onCommand({ type: 'BUG_SET_MINIMUMS', minimumsFt: next });
                      }}
                    >
                      {s.lbl}
                    </button>
                  ))}
                </div>

                {/* Quick ILS (+200) / RNAV (+500) Airport Elevation Presets */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {(() => {
                    const refApt = world.navdata.airports[0];
                    const refElev = refApt?.elevFt ?? Math.round(t.indicatedAltFt);
                    const ilsDa = Math.round((refElev + 200) / 10) * 10;
                    const rnavMda = Math.round((refElev + 500) / 10) * 10;
                    return (
                      <>
                        <button
                          type="button"
                          class="axis-pill-btn cyan-outline"
                          style={{ height: '54px', flexDirection: 'column', gap: '1px' }}
                          onClick={() => onCommand({ type: 'BUG_SET_MINIMUMS', minimumsFt: ilsDa })}
                        >
                          <span style={{ fontSize: '12px', color: '#cfd4dc' }}>ILS DA (+200)</span>
                          <span style={{ fontSize: '16px', fontWeight: 600 }}>{ilsDa} FT</span>
                        </button>
                        <button
                          type="button"
                          class="axis-pill-btn"
                          style={{ height: '54px', flexDirection: 'column', gap: '1px' }}
                          onClick={() => onCommand({ type: 'BUG_SET_MINIMUMS', minimumsFt: rnavMda })}
                        >
                          <span style={{ fontSize: '12px', color: '#cfd4dc' }}>RNAV MDA (+500)</span>
                          <span style={{ fontSize: '16px', fontWeight: 600 }}>{rnavMda} FT</span>
                        </button>
                      </>
                    );
                  })()}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: 'auto' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '54px', fontSize: '17px' }}
                    onClick={() => onCommand({ type: 'BUG_SET_MINIMUMS', minimumsFt: null })}
                  >
                    Turn Off
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ height: '54px', fontSize: '17px', fontWeight: 600 }}
                    onClick={() => setPfwSubPage('MAIN')}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div class="axis-menu-stack">
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onCommand({
                        type: 'PFW_SET_OPTIONS',
                        patch: { hsiMapInset: !(state.pfwOptions?.hsiMapInset ?? true) },
                      })
                    }
                  >
                    <span>HSI Map Inset</span>
                    <span class={`axis-toggle-pill ${state.pfwOptions?.hsiMapInset ? 'on' : ''}`} />
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => {
                      const order = ['OFF', 'GPS', 'NAV1', 'NAV2'] as const;
                      const cur = state.pfwOptions?.bearing1Source ?? 'OFF';
                      const next = order[(order.indexOf(cur) + 1) % order.length];
                      onCommand({ type: 'PFW_SET_OPTIONS', patch: { bearing1Source: next } });
                    }}
                  >
                    <span>Bearing 1</span>
                    <span class="axis-menu-row-val">{state.pfwOptions?.bearing1Source ?? 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => {
                      const order = ['OFF', 'GPS', 'NAV1', 'NAV2'] as const;
                      const cur = state.pfwOptions?.bearing2Source ?? 'OFF';
                      const next = order[(order.indexOf(cur) + 1) % order.length];
                      onCommand({ type: 'PFW_SET_OPTIONS', patch: { bearing2Source: next } });
                    }}
                  >
                    <span>Bearing 2</span>
                    <span class="axis-menu-row-val">{state.pfwOptions?.bearing2Source ?? 'OFF'}</span>
                  </button>
                </div>

                {/* Authentic Pilot's Guide PFW Settings: Altimeter Meters Overlay (GUID-6D3DD614), Baro Units, Dual-Cue FD (GUID-955E92F5)! */}
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => onUpdatePfwPrefs?.({ altMeters: !(pfwPrefs?.altMeters ?? false) })}
                  >
                    <span>Altitude Meters</span>
                    <span class={`axis-toggle-pill ${pfwPrefs?.altMeters ? 'on' : ''}`} />
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onUpdatePfwPrefs?.({ baroUnits: pfwPrefs?.baroUnits === 'HPA' ? 'IN' : 'HPA' })
                    }
                  >
                    <span>Baro Units</span>
                    <span class="axis-menu-row-val">{pfwPrefs?.baroUnits === 'HPA' ? 'HPA' : 'IN'}</span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onUpdatePfwPrefs?.({ fdStyle: pfwPrefs?.fdStyle === 'DUAL' ? 'SINGLE' : 'DUAL' })
                    }
                  >
                    <span>Flight Director</span>
                    <span class="axis-menu-row-val">
                      {pfwPrefs?.fdStyle === 'DUAL' ? 'Dual Cue' : 'Single Cue'}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onUpdatePfwPrefs?.({ hdgRef: pfwPrefs?.hdgRef === 'TRUE' ? 'MAG' : 'TRUE' })
                    }
                  >
                    <span>Heading Reference</span>
                    <span class="axis-menu-row-val">
                      {pfwPrefs?.hdgRef === 'TRUE' ? 'True (°T)' : 'Magnetic'}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onUpdatePfwPrefs?.({ svtPathways: pfwPrefs?.svtPathways === false ? true : false })
                    }
                  >
                    <span>SVT Pathways (3D)</span>
                    <span class="axis-menu-row-val">
                      {pfwPrefs?.svtPathways === false ? 'Off' : 'On'}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onUpdatePfwPrefs?.({ aoaGauge: !pfwPrefs?.aoaGauge })
                    }
                  >
                    <span>AOA Indicator</span>
                    <span class="axis-menu-row-val">
                      {pfwPrefs?.aoaGauge ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => {
                      const cur = pfwPrefs?.gMeter ?? 'AUTO';
                      const next = cur === 'AUTO' ? 'ON' : cur === 'ON' ? 'OFF' : 'AUTO';
                      onUpdatePfwPrefs?.({ gMeter: next });
                    }}
                  >
                    <span>G-Meter</span>
                    <span class="axis-menu-row-val">
                      {pfwPrefs?.gMeter === 'ON' ? 'On' : pfwPrefs?.gMeter === 'OFF' ? 'Off' : 'Auto'}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => resetGMeterPeaks()}
                  >
                    <span>Reset G-Meter Peaks</span>
                    <span class="axis-menu-row-val">RESET</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Garmin AXIS Bottom 6-Slot Scrollable Icon App Dock + 3x3 Apps Grid Icon (Exact 11_map.png!) */}
      <nav class="axis-app-dock" aria-label="MFW App Dock">
        {(() => {
          const effPage = activeApp === 'ENGINE' || activeApp === 'NEAREST' ? 1 : activeApp === 'MAP' ? 0 : dockPage;
          const visibleApps = effPage === 0 ? DOCK_APPS.slice(0, 6) : DOCK_APPS.slice(2, 8);
          return (
            <>
              {effPage === 1 && (
                <button
                  type="button"
                  class="axis-dock-btn"
                  style={{ flex: '0 0 18px', width: '18px', padding: 0, color: '#9ea5b0', fontSize: '12px' }}
                  onClick={() => setDockPage(0)}
                  title="Show Map"
                >
                  ◂
                </button>
              )}
              {visibleApps.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  class={`axis-dock-btn ${activeApp === tab.id && !appsGridOpen ? 'active' : ''}`}
                  onClick={() => {
                    setAppsGridOpen(false);
                    onCommand({ type: 'DISPLAY_SET_APP', displayId, app: tab.id });
                  }}
                >
                  <DockIcon app={tab.id} size={26} />
                  <span>{tab.label}</span>
                </button>
              ))}
              {effPage === 0 && (
                <button
                  type="button"
                  class="axis-dock-btn"
                  style={{ flex: '0 0 18px', width: '18px', padding: 0, color: '#9ea5b0', fontSize: '12px' }}
                  onClick={() => setDockPage(1)}
                  title="Show Engine"
                >
                  ▸
                </button>
              )}
            </>
          );
        })()}

        <div class="axis-dock-divider" />

        <button
          type="button"
          class={`axis-dock-btn axis-dock-grid-btn ${appsGridOpen ? 'active' : ''}`}
          onClick={() => setAppsGridOpen((v) => !v)}
          title="Apps Window"
        >
          <svg width="28" height="28" viewBox="0 0 26 26">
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

      {/* Authentic Garmin AXIS Alert Inhibits Modal (Quick Actions -> Inhibits!) */}
      {inhibitsModalOpen && (
        <div class="axis-right-modal-backdrop top-aligned" onClick={() => setInhibitsModalOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '404px', padding: '12px 14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
              <button type="button" class="axis-modal-back-btn" onClick={() => setInhibitsModalOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Inhibits &amp; Aural Alerts</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-menu-stack">
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onUpdateAudioSettings?.({ inhibitTaws: !audioSettings?.inhibitTaws })}
                >
                  <span>TAWS-B Terrain Inhibit</span>
                  <span class={`axis-toggle-pill ${audioSettings?.inhibitTaws ? 'on' : ''}`} />
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onUpdateAudioSettings?.({ inhibitTraffic: !audioSettings?.inhibitTraffic })}
                >
                  <span>Traffic Advisory Inhibit</span>
                  <span class={`axis-toggle-pill ${audioSettings?.inhibitTraffic ? 'on' : ''}`} />
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onUpdateAudioSettings?.({ inhibitMinimums: !audioSettings?.inhibitMinimums })}
                >
                  <span>Minimums / 500FT Callout Inhibit</span>
                  <span class={`axis-toggle-pill ${audioSettings?.inhibitMinimums ? 'on' : ''}`} />
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onUpdateAudioSettings?.({ inhibitAltAlert: !audioSettings?.inhibitAltAlert })}
                >
                  <span>Altitude Alerter Chime Inhibit</span>
                  <span class={`axis-toggle-pill ${audioSettings?.inhibitAltAlert ? 'on' : ''}`} />
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onUpdateAudioSettings?.({ enabled: !(audioSettings?.enabled ?? true) })}
                >
                  <span>Master Cockpit Aural Alerts</span>
                  <span class={`axis-toggle-pill ${audioSettings?.enabled !== false ? 'on' : ''}`} />
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onUpdateAudioSettings?.({ voiceCallouts: !(audioSettings?.voiceCallouts ?? true) })}
                >
                  <span>Voice Callouts</span>
                  <span class={`axis-toggle-pill ${audioSettings?.voiceCallouts !== false ? 'on' : ''}`} />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                style={{ height: '44px', fontSize: '14px', fontWeight: 600 }}
                onClick={() => onTestAudioCallout?.()}
              >
                Test Callout
              </button>
              <button
                type="button"
                class="axis-pill-btn selected"
                style={{ height: '44px', fontSize: '14px', fontWeight: 600 }}
                onClick={() => {
                  onCommand({ type: 'ALERT_ACK_ALL' });
                  setInhibitsModalOpen(false);
                }}
              >
                Acknowledge All CAS
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Trainer-Matched Settings & Tools + Radios Hub Modals (107 & 113–142_settings_*.png!) */}
      {activeSettingsModal && (
        <SettingsToolsModal
          modal={activeSettingsModal}
          state={state}
          world={world}
          displayId={displayId}
          displayPrefs={pfwPrefs}
          onUpdateDisplayPrefs={onUpdatePfwPrefs}
          onCommand={onCommand}
          onClose={() => setActiveSettingsModal(null)}
          onOpenAudio={onOpenAudio}
        />
      )}
    </section>
  );
}
