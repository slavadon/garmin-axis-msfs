import { useEffect, useState } from 'preact/hooks';
import type { AxisState, DisplayCommand, DisplayId } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import type { PfwDisplayPrefs } from '../pfw/PfwCanvas.js';
import type { NavigraphStatusResponse } from './ChartsAppView.js';

export type SettingsModalId =
  | 'CONNECTIVITY'
  | 'DATABASES'
  | 'LRU'
  | 'SENSORS'
  | 'DISPLAY'
  | 'UNITS'
  | 'ALERTS'
  | 'SIMULATOR'
  | 'RADIOS_HUB';

export interface SettingsToolsModalProps {
  modal: SettingsModalId;
  state: AxisState;
  world: WorldSnapshot;
  displayId: DisplayId;
  displayPrefs?: PfwDisplayPrefs;
  onUpdateDisplayPrefs?: (patch: Partial<PfwDisplayPrefs>) => void;
  onCommand: (cmd: DisplayCommand) => void;
  onClose: () => void;
  onOpenAudio?: () => void;
  onOpenRadioModal?: (kind: 'COM1' | 'COM2' | 'NAV1' | 'XPDR') => void;
}

function fmtCoord(val: number, isLat: boolean): string {
  const hemi = isLat ? (val >= 0 ? 'N' : 'S') : val >= 0 ? 'E' : 'W';
  const abs = Math.abs(val);
  const deg = Math.floor(abs);
  const min = (abs - deg) * 60;
  return `${hemi} ${String(deg).padStart(isLat ? 2 : 3, '0')}°${min.toFixed(2).padStart(5, '0')}'`;
}

function BackArrowSvg() {
  return (
    <svg width="24" height="20" viewBox="0 0 24 20">
      <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
    </svg>
  );
}

/**
 * Dedicated Trainer-matched Settings & Tools + Quick Actions -> Radios Modals
 * derived directly from 107_quick_radios.png & 113–142_settings_*.png.
 */
export function SettingsToolsModal({
  modal,
  state,
  world,
  displayId,
  displayPrefs,
  onUpdateDisplayPrefs,
  onCommand,
  onClose,
  onOpenAudio,
  onOpenRadioModal,
}: SettingsToolsModalProps) {
  const t = state.telemetry;
  const disp = state.displays[displayId];

  // Local interactive states for Trainer settings modals
  const [connTab, setConnTab] = useState<'BT' | 'WIFI'>('WIFI');
  const [selectedLru, setSelectedLru] = useState<string>('PFD1');
  const [sbas, setSbas] = useState({ waas: true, egnos: true, msas: true, gagan: true });
  const [highContrast, setHighContrast] = useState<'Auto' | 'On' | 'Off'>('Auto');
  const [nightMode, setNightMode] = useState<'Auto' | 'Day' | 'Night'>('Auto');
  const [metarDisplay, setMetarDisplay] = useState<'Decoded' | 'Raw'>('Decoded');
  const [timeMode, setTimeMode] = useState<'UTC' | 'Local 24H' | 'Local 12H'>('UTC');
  const [tempUnit, setTempUnit] = useState<'Celsius' | 'Fahrenheit'>('Celsius');
  const [fuelUnit, setFuelUnit] = useState<'Gallons' | 'Liters'>('Gallons');
  const [locFmt, setLocFmt] = useState<"DDD°MM.MM'" | 'DDD°MM\'SS"' | 'DDD.DDDDD°'>("DDD°MM.MM'");
  const [altPreselectAural, setAltPreselectAural] = useState(true);
  const [baroClimbAlert, setBaroClimbAlert] = useState(true);
  const [baroDescAlert, setBaroDescAlert] = useState(true);
  const [touchdownCallouts, setTouchdownCallouts] = useState(true);
  const [terrainSens, setTerrainSens] = useState<'High' | 'Medium' | 'Low'>('High');
  const [lookAheadSec, setLookAheadSec] = useState<number>(60);
  const [airspaceBufFt, setAirspaceBufFt] = useState<number>(200);
  const [chartsStatus, setChartsStatus] = useState<NavigraphStatusResponse | null>(null);

  useEffect(() => {
    if (modal !== 'DATABASES') return;
    const base = world.httpBase || 'http://127.0.0.1:18116';
    fetch(`${base}/api/charts/status`)
      .then((r) => (r.ok ? (r.json() as Promise<NavigraphStatusResponse>) : null))
      .then((d) => {
        if (d) setChartsStatus(d);
      })
      .catch(() => {});
  }, [modal, world.httpBase]);

  const utcStr = new Date(state.serverTimeMs).toISOString().slice(11, 19) + 'UTC';

  // 1. QUICK ACTIONS -> RADIOS HUB (Exact 107_quick_radios.png!)
  if (modal === 'RADIOS_HUB') {
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '400px', padding: '12px 14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Radios</span>
            <span style={{ width: '26px' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
            {(
              [
                { k: 'COM1', label: 'COM 1', sub: (t.radios.com1ActiveKhz / 1000).toFixed(3) },
                { k: 'COM2', label: 'COM 2', sub: (t.radios.com2ActiveKhz / 1000).toFixed(3) },
                { k: 'NAV1', label: 'NAV 1', sub: (t.radios.nav1ActiveKhz / 1000).toFixed(2) },
                { k: 'XPDR', label: 'Transponder', sub: `${t.radios.xpdrCode} ${t.radios.xpdrMode}` },
                { k: 'AUDIO', label: 'Audio / ICS', sub: state.audio.com1Mic ? 'COM1 TX' : 'COM2 TX' },
              ] as const
            ).map((item, idx) => (
              <button
                key={item.k}
                type="button"
                class={`axis-card ${idx === 0 ? 'active' : ''}`}
                style={{
                  height: '86px',
                  padding: '8px 6px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  onClose();
                  if (item.k === 'AUDIO') onOpenAudio?.();
                  else onOpenRadioModal?.(item.k);
                }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24">
                  <circle cx="12" cy="11" r="2.2" fill="#00e5ff" />
                  <path
                    d="M12 13.5 V20 M8 14.5 A5.5 5.5 0 0 1 8 7.5 M16 14.5 A5.5 5.5 0 0 0 16 7.5 M5 17 A9 9 0 0 1 5 5 M19 17 A9 9 0 0 0 19 5"
                    fill="none"
                    stroke="#ffffff"
                    stroke-width="1.8"
                    stroke-linecap="round"
                  />
                </svg>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#ffffff' }}>{item.label}</span>
                <span style={{ fontSize: '11px', color: '#00ffff' }}>{item.sub}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 2. CONNECTION SETTINGS (Exact 113_settings_connectivity.png!)
  if (modal === 'CONNECTIVITY') {
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '462px', height: '520px', display: 'flex', flexDirection: 'column', padding: '12px 12px 14px 14px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Connection Settings</span>
            <span style={{ width: '26px' }} />
          </div>
          <div class="axis-vtab-wrap" style={{ flex: 1, minHeight: 0 }}>
            <div class="axis-vtab-body" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {connTab === 'BT' ? (
                <>
                  <div style={{ fontSize: '13px', color: '#9ea5b0', borderBottom: '1px solid #2b313a', paddingBottom: '4px' }}>
                    Datalink Bluetooth
                  </div>
                  <div>
                    <div style={{ fontSize: '12px', color: '#9ea5b0' }}>Device Name</div>
                    <div style={{ fontSize: '18px', fontWeight: 500, color: '#ffffff' }}>GARMIN AXIS {displayId}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '12px', color: '#9ea5b0' }}>Connected Devices</div>
                    <div style={{ fontSize: '16px', color: '#3fe64a', fontWeight: 500 }}>
                      {state.wtSync?.connected ? 'WT G1000 NXi Bridge (Paired)' : 'Standby — Ready to Pair'}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '13px', color: '#9ea5b0', borderBottom: '1px solid #2b313a', paddingBottom: '4px' }}>
                    AXIS Bridge &amp; iPad WiFi Connext
                  </div>
                  <div>
                    <div style={{ fontSize: '12px', color: '#9ea5b0' }}>Active Display Unit</div>
                    <div style={{ fontSize: '17px', fontWeight: 500, color: '#ffffff' }}>
                      {displayId} ({disp.role}) · {disp.connectedClients} Client(s)
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '12px', color: '#9ea5b0' }}>WT G1000 NXi Sync Mode</div>
                    <div style={{ fontSize: '16px', color: '#00ffff', fontWeight: 600 }}>
                      {state.wtSync?.connected
                        ? `Live v${state.wtSync.enhancementsVer ?? 'NXi'} (${state.wtSync.syncMode.toUpperCase()})`
                        : 'Standalone Mode'}
                    </div>
                  </div>
                  <button
                    type="button"
                    class="axis-pill-btn selected"
                    style={{ alignSelf: 'flex-start', padding: '0 14px', height: '40px' }}
                    onClick={() =>
                      onCommand({
                        type: 'WT_SET_SYNC_MODE',
                        mode: state.wtSync?.syncMode === 'standalone' ? 'auto' : 'standalone',
                      })
                    }
                  >
                    Switch WT Sync ({state.wtSync?.syncMode === 'standalone' ? 'Standalone → Auto' : 'Auto → Standalone'})
                  </button>
                </>
              )}
            </div>
            <div class="axis-vtab-rail" style={{ width: '92px' }}>
              <button type="button" class={`axis-vtab ${connTab === 'BT' ? 'active' : ''}`} style={{ height: '74px' }} onClick={() => setConnTab('BT')}>
                <span>Bluetooth</span>
              </button>
              <button type="button" class={`axis-vtab ${connTab === 'WIFI' ? 'active' : ''}`} style={{ height: '74px' }} onClick={() => setConnTab('WIFI')}>
                <span>WiFi</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. DATABASE STATUS (Exact 117–118_settings_databases.png 3-Column Cycle Table!)
  if (modal === 'DATABASES') {
    const liveCycle = chartsStatus?.airacCycle ?? '2612';
    const chartProvider =
      chartsStatus?.signedIn && chartsStatus.hasChartsSub
        ? `Navigraph (${chartsStatus.username ?? 'Sub'})`
        : 'FAA d-TPP (US)';
    const dbRows = [
      { label: 'Navigation', cycle: liveCycle, region: world.navdata.ready ? 'WW-71,366 Apts' : 'Loading...', ok: world.navdata.ready },
      { label: 'Jeppesen / Charts', cycle: liveCycle, region: chartProvider, ok: true },
      { label: 'IFR/VFR Charts', cycle: liveCycle, region: chartsStatus?.signedIn ? 'Worldwide Geo-Ref' : 'US Current AIRAC', ok: true },
      { label: 'Airport Directory', cycle: `${liveCycle.slice(0, 2)}D1`, region: 'Worldwide', ok: true },
      { label: 'SafeTaxi', cycle: `${liveCycle.slice(0, 2)}S1`, region: 'Runway Polygons', ok: true },
      { label: 'Basemap', cycle: `${liveCycle.slice(0, 2)}M1`, region: 'Worldwide Topo', ok: true },
      { label: 'Terrain', cycle: '20T1', region: world.terrain?.source === 'terrarium' ? 'Terrarium Dual-Res' : 'Synthetic DEM', ok: true },
    ];
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '462px', height: '546px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px', gap: '8px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Database Status</span>
            <span style={{ width: '26px' }} />
          </div>
          <div style={{ fontSize: '14px', fontWeight: 600, color: world.navdata.ready ? '#3fe64a' : '#ffd000' }}>
            {world.navdata.ready ? 'All Databases Active & Synchronized' : 'Loading Worldwide Navdata...'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 0.9fr', gap: '6px', fontSize: '11px', color: '#9ea5b0', textAlign: 'center', borderBottom: '1px solid #2b313a', paddingBottom: '4px' }}>
            <span>Active Cycle</span>
            <span>Standby Cycle</span>
            <span>Available Cycle</span>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {dbRows.map((row, idx) => (
              <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <div style={{ fontSize: '12.5px', color: '#cfd4dc', fontWeight: 500 }}>{row.label}</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr 0.9fr', gap: '4px' }}>
                  <div
                    class={`axis-card ${idx === 0 ? 'active' : ''}`}
                    style={{ padding: '6px 4px', textAlign: 'center', lineHeight: 1.2 }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: 600, color: row.ok ? '#ffffff' : '#ffd000' }}>{row.cycle}</div>
                    <div style={{ fontSize: '11px', color: '#cfd4dc' }}>{row.region}</div>
                  </div>
                  <div class="axis-card" style={{ padding: '6px 4px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8f98a6', fontSize: '13.5px' }}>
                    None
                  </div>
                  <div class="axis-card" style={{ padding: '6px 4px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8f98a6', fontSize: '13.5px' }}>
                    None
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 4. LRU INFORMATION (Exact 121_settings_lru_info.png Split-Pane!)
  if (modal === 'LRU') {
    const lrus = [
      {
        id: 'PFD1',
        title: 'AXIS (PFD1)',
        sub: 'GPS1/NAV1/COM1',
        ok: true,
        fields: [
          ['Display Variant', 'GDU 116NC NAV/COM'],
          ['Display ID', displayId],
          ['AXIS Version', '2.13.4 (MSFS Bridge)'],
          ['WT G1000 Sync', state.wtSync?.connected ? `Active v${state.wtSync.enhancementsVer ?? 'NXi'}` : 'Standby'],
          ['Config Module', 'Present'],
        ],
      },
      {
        id: 'MFD1',
        title: 'AXIS (MFD1)',
        sub: 'GPS2/NAV2/COM2',
        ok: state.config.topology === 'dual_pfd_mfd',
        fields: [
          ['Display Variant', 'GDU 116C MFD'],
          ['Topology', state.config.topology === 'dual_pfd_mfd' ? 'Dual PFD+MFD' : 'Single 11.6" Split'],
          ['Clients Linked', String(disp.connectedClients)],
        ],
      },
      {
        id: 'GFC500',
        title: 'GFC 500X',
        sub: 'AUTOPILOT',
        ok: true,
        fields: [
          ['Status', state.afcs.apEngaged ? 'Engaged' : 'Standby'],
          ['Lateral / Vertical', `${state.afcs.lateralActive} / ${state.afcs.verticalActive}`],
          ['Servo Coupling', state.config.afcsMode === 'axis_servos' ? 'GSA 28 (50Hz)' : 'MSFS AP Sync'],
          ['ESP™ / USP', `${state.afcs.espActive ? 'Active' : 'Armed'} / ${state.afcs.uspActive ? 'Active' : 'Armed'}`],
        ],
      },
      {
        id: 'GDL52',
        title: 'GDL 52',
        sub: 'ADS-B/FIS-B',
        ok: true,
        fields: [
          ['ADS-B Traffic', `${world.traffic.length} Targets Tracked`],
          ['NOAA METAR/TAF', `${world.weather.length} Stations Cached`],
          ['NEXRAD Datalink', 'Online'],
        ],
      },
      {
        id: 'GTX345R',
        title: 'GTX 345R',
        sub: 'XPDR',
        ok: t.radios.xpdrMode !== 'STBY',
        fields: [
          ['Squawk Code', String(t.radios.xpdrCode)],
          ['Mode', t.radios.xpdrMode],
          ['Pressure Alt', `${Math.round(t.pressureAltFt)} FT`],
        ],
      },
      {
        id: 'GSU25',
        title: 'GSU 25 #1',
        sub: 'ADAHRS1/MAG1',
        ok: true,
        fields: [
          ['Heading Mag', `${String(Math.round(((t.headingMagDeg % 360) + 360) % 360)).padStart(3, '0')}°`],
          ['OAT / Baro', `${Math.round(t.oatC)}°C · ${t.baroInHg.toFixed(2)} IN`],
          ['G-Load', `${t.gLoad.toFixed(2)} G`],
        ],
      },
      {
        id: 'GEA24',
        title: 'GEA 24 #1',
        sub: 'EIS1',
        ok: t.engine.busVolts > 22,
        fields: [
          ['Airframe', state.airframe.displayName],
          ['Bus Voltage', `${t.engine.busVolts.toFixed(1)} V`],
          ['RPM / Fuel Flow', `${Math.round(t.engine.rpm)} RPM · ${t.engine.fuelFlowGph.toFixed(1)} GPH`],
        ],
      },
    ];
    const activeLru = lrus.find((x) => x.id === selectedLru) ?? lrus[0];
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '466px', height: '546px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px', gap: '8px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">LRU Information</span>
            <span style={{ width: '26px' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: '8px', flex: 1, minHeight: 0 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', overflowY: 'auto' }}>
              {lrus.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  class={`axis-card ${activeLru.id === item.id ? 'active' : ''}`}
                  style={{
                    padding: '7px 8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: activeLru.id === item.id ? 'linear-gradient(180deg, #1b56b8 0%, #0d3272 100%)' : undefined,
                  }}
                  onClick={() => setSelectedLru(item.id)}
                >
                  <span
                    style={{
                      width: '12px',
                      height: '12px',
                      borderRadius: '50%',
                      background: item.ok ? '#3fe64a' : '#ffd000',
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.title}
                    </div>
                    <div style={{ fontSize: '10.5px', color: '#cfd4dc' }}>{item.sub}</div>
                  </div>
                </button>
              ))}
            </div>
            <div
              style={{
                border: '2px solid #2870e8',
                borderRadius: '8px',
                background: '#080a0e',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                overflowY: 'auto',
              }}
            >
              <div style={{ fontSize: '12px', color: '#9ea5b0', borderBottom: '1px solid #252b35', paddingBottom: '4px' }}>
                General — {activeLru.title}
              </div>
              {activeLru.fields.map(([k, v]) => (
                <div key={k}>
                  <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>{k}</div>
                  <div style={{ fontSize: '15.5px', fontWeight: 600, color: '#ffffff' }}>{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 5. SENSORS FMS POSITION (Exact 125–126_settings_sensors.png!)
  if (modal === 'SENSORS') {
    const rnpNm = state.flightPlan.nav.rnpNm ?? 2.0;
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '462px', height: '546px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px', gap: '10px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Sensors FMS Position</span>
            <span style={{ width: '26px' }} />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <div style={{ fontSize: '12px', color: '#9ea5b0', borderBottom: '1px solid #2b313a', paddingBottom: '3px', marginBottom: '6px' }}>
                Required Navigation Performance
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Mode</div>
                  <div style={{ fontSize: '17px', fontWeight: 600, color: '#ffffff' }}>
                    {rnpNm <= 0.3 ? 'LPV Approach' : rnpNm <= 1.0 ? 'Terminal' : 'Enroute'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>EPE</div>
                  <div style={{ fontSize: '17px', fontWeight: 600, color: '#ffffff' }}>0.01NM</div>
                </div>
                <div class="axis-card active" style={{ padding: '8px', textAlign: 'center' }}>
                  <div style={{ fontSize: '11.5px', color: '#cfd4dc' }}>RNP</div>
                  <div style={{ fontSize: '18px', fontWeight: 600, color: '#00ffff' }}>{rnpNm.toFixed(2)}NM</div>
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: '12px', color: '#9ea5b0', borderBottom: '1px solid #2b313a', paddingBottom: '3px', marginBottom: '6px' }}>
                Current Position
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Position Sensor</div>
                  <div style={{ fontSize: '16px', fontWeight: 600, color: '#ffffff' }}>GPS 1</div>
                </div>
                <div>
                  <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Coordinates</div>
                  <div style={{ fontSize: '15px', fontWeight: 600, color: '#ffffff' }}>{fmtCoord(t.latDeg, true)}</div>
                  <div style={{ fontSize: '15px', fontWeight: 600, color: '#ffffff' }}>{fmtCoord(t.lonDeg, false)}</div>
                </div>
              </div>
            </div>

            <div class="axis-card" style={{ padding: '8px 10px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <div>
                <div style={{ fontSize: '11px', color: '#9ea5b0' }}>GPS 1 Status</div>
                <div style={{ fontSize: '15px', fontWeight: 600, color: '#ffffff' }}>LPV OK</div>
                <div style={{ fontSize: '12px', color: '#3fe64a', fontWeight: 600 }}>Used</div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#9ea5b0' }}>GPS Time</div>
                <div style={{ fontSize: '14.5px', fontWeight: 600, color: '#ffffff' }}>{utcStr}</div>
                <div style={{ fontSize: '11.5px', color: '#cfd4dc' }}>Offset 0.00NM</div>
              </div>
            </div>

            <div class="axis-card" style={{ padding: '8px 10px' }}>
              <div style={{ fontSize: '11.5px', color: '#9ea5b0', marginBottom: '6px' }}>SBAS Constellation</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                {(['waas', 'egnos', 'msas', 'gagan'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '38px', justifyContent: 'space-between', padding: '0 10px', fontSize: '13px' }}
                    onClick={() => setSbas((prev) => ({ ...prev, [k]: !prev[k] }))}
                  >
                    <span>{k.toUpperCase()}</span>
                    <span style={{ color: sbas[k] ? '#00ffff' : '#8f98a6', fontWeight: 600 }}>
                      {sbas[k] ? 'Enabled' : 'Off'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 6. DISPLAY SETTINGS (Exact 129–130_settings_display.png!)
  if (modal === 'DISPLAY') {
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '430px', height: '530px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px', gap: '8px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Display</span>
            <span style={{ width: '26px' }} />
          </div>
          <div class="axis-menu-stack" style={{ flex: 1, overflowY: 'auto' }}>
            <div class="axis-menu-group">
              <button
                type="button"
                class="axis-menu-row focused"
                onClick={() => setHighContrast((v) => (v === 'Auto' ? 'On' : v === 'On' ? 'Off' : 'Auto'))}
              >
                <span>High Contrast Mode</span>
                <span class="axis-menu-row-val">{highContrast}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setNightMode((v) => (v === 'Auto' ? 'Night' : v === 'Night' ? 'Day' : 'Auto'))}
              >
                <span>Night Mode</span>
                <span class="axis-menu-row-val">{nightMode}</span>
              </button>
            </div>
            <div class="axis-menu-group">
              <button
                type="button"
                class="axis-menu-row"
                onClick={() =>
                  onCommand({
                    type: 'SYSTEM_SET_CONFIG',
                    airframeId: state.config.airframeId === 'c172_g1000' ? 'c182t_g1000' : 'c172_g1000',
                  })
                }
              >
                <span>Airframe Profile</span>
                <span class="axis-menu-row-val">
                  {state.config.airframeId === 'c172_g1000' ? 'C172 (4-Cyl)' : 'CT182T (6-Cyl)'}
                </span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() =>
                  onCommand({
                    type: 'SYSTEM_SET_CONFIG',
                    topology: state.config.topology === 'single_116nc' ? 'dual_pfd_mfd' : 'single_116nc',
                  })
                }
              >
                <span>Startup Mode</span>
                <span class="axis-menu-row-val">
                  {state.config.topology === 'single_116nc' ? 'Split' : 'Dual PFD+MFD'}
                </span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setMetarDisplay((v) => (v === 'Decoded' ? 'Raw' : 'Decoded'))}
              >
                <span>METAR Display</span>
                <span class="axis-menu-row-val">{metarDisplay}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 7. UNITS AND TIME (Exact 132–134_settings_units_time.png!)
  if (modal === 'UNITS') {
    const isHpa = displayPrefs?.baroUnits === 'HPA';
    const isMetricAlt = Boolean(displayPrefs?.altMeters);
    const isTrueHdg = displayPrefs?.hdgRef === 'TRUE';
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '440px', height: '546px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px', gap: '8px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Units and Time</span>
            <span style={{ width: '26px' }} />
          </div>
          <div class="axis-menu-stack" style={{ flex: 1, overflowY: 'auto' }}>
            <div class="axis-menu-group">
              <button
                type="button"
                class="axis-menu-row focused"
                onClick={() => setTimeMode((m) => (m === 'UTC' ? 'Local 24H' : m === 'Local 24H' ? 'Local 12H' : 'UTC'))}
              >
                <span>Time Mode</span>
                <span class="axis-menu-row-val">{timeMode}</span>
              </button>
            </div>
            <div class="axis-menu-group">
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setTempUnit((u) => (u === 'Celsius' ? 'Fahrenheit' : 'Celsius'))}
              >
                <span>Air Temperature</span>
                <span class="axis-menu-row-val">{tempUnit}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => onUpdateDisplayPrefs?.({ altMeters: !isMetricAlt })}
              >
                <span>Altitude / Vertical Speed</span>
                <span class="axis-menu-row-val">{isMetricAlt ? 'Meters / FPM' : 'Feet / FPM'}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => onUpdateDisplayPrefs?.({ baroUnits: isHpa ? 'IN' : 'HPA' })}
              >
                <span>Barometric Pressure</span>
                <span class="axis-menu-row-val">{isHpa ? 'Hectopascals' : 'Inches of Mercury'}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setFuelUnit((f) => (f === 'Gallons' ? 'Liters' : 'Gallons'))}
              >
                <span>Fuel Quantity / Flow</span>
                <span class="axis-menu-row-val">{fuelUnit === 'Gallons' ? 'Gallons / GPH' : 'Liters / LPH'}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() =>
                  setLocFmt((l) =>
                    l === "DDD°MM.MM'" ? 'DDD°MM\'SS"' : l === 'DDD°MM\'SS"' ? 'DDD.DDDDD°' : "DDD°MM.MM'"
                  )
                }
              >
                <span>Location Format</span>
                <span class="axis-menu-row-val">{locFmt}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => onUpdateDisplayPrefs?.({ hdgRef: isTrueHdg ? 'MAG' : 'TRUE' })}
              >
                <span>NAV Angle</span>
                <span class="axis-menu-row-val">{isTrueHdg ? 'True North (°T)' : 'Auto Mag. Variation'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 8. ALERTS SETTINGS (Exact 136–137_settings_alerts.png!)
  if (modal === 'ALERTS') {
    return (
      <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
        <div
          class="axis-trainer-modal"
          style={{ width: '440px', height: '546px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px', gap: '8px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="axis-modal-topbar">
            <button type="button" class="axis-modal-back-btn" onClick={onClose}>
              <BackArrowSvg />
            </button>
            <span class="axis-modal-title">Alerts</span>
            <span style={{ width: '26px' }} />
          </div>
          <div class="axis-menu-stack" style={{ flex: 1, overflowY: 'auto' }}>
            <div style={{ fontSize: '12px', color: '#9ea5b0', paddingLeft: '4px' }}>Aural &amp; Airspace Alerts</div>
            <div class="axis-menu-group">
              <button type="button" class="axis-menu-row focused" onClick={() => setAltPreselectAural((v) => !v)}>
                <span>Altitude Preselect</span>
                <span class={`axis-toggle-pill ${altPreselectAural ? 'on' : ''}`} />
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setAirspaceBufFt((b) => (b >= 1000 ? 200 : b + 200))}
              >
                <span>Alert Altitude Buffer</span>
                <span class="axis-menu-row-val">{airspaceBufFt}FT</span>
              </button>
            </div>
            <div style={{ fontSize: '12px', color: '#9ea5b0', paddingLeft: '4px' }}>Baro Transition (FL180)</div>
            <div class="axis-menu-group">
              <button type="button" class="axis-menu-row" onClick={() => setBaroClimbAlert((v) => !v)}>
                <span>Baro Climb (18000FT)</span>
                <span class={`axis-toggle-pill ${baroClimbAlert ? 'on' : ''}`} />
              </button>
              <button type="button" class="axis-menu-row" onClick={() => setBaroDescAlert((v) => !v)}>
                <span>Baro Descend (FL180)</span>
                <span class={`axis-toggle-pill ${baroDescAlert ? 'on' : ''}`} />
              </button>
            </div>
            <div style={{ fontSize: '12px', color: '#9ea5b0', paddingLeft: '4px' }}>Height Advisory &amp; TAWS Terrain</div>
            <div class="axis-menu-group">
              <button type="button" class="axis-menu-row" onClick={() => setTouchdownCallouts((v) => !v)}>
                <span>Touchdown Callouts</span>
                <span class={`axis-toggle-pill ${touchdownCallouts ? 'on' : ''}`} />
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setTerrainSens((s) => (s === 'High' ? 'Medium' : s === 'Medium' ? 'Low' : 'High'))}
              >
                <span>Terrain Sensitivity</span>
                <span class="axis-menu-row-val">{terrainSens}</span>
              </button>
              <button
                type="button"
                class="axis-menu-row"
                onClick={() => setLookAheadSec((s) => (s >= 90 ? 30 : s + 30))}
              >
                <span>Look-Ahead Time</span>
                <span class="axis-menu-row-val">{lookAheadSec}s</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 9. SIMULATOR / DEMO CONTROLS (Exact 140_settings_simulator.png!)
  return (
    <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
      <div
        class="axis-trainer-modal"
        style={{ width: '420px', padding: '12px 14px 16px', display: 'flex', flexDirection: 'column', gap: '8px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="axis-modal-topbar">
          <button type="button" class="axis-modal-back-btn" onClick={onClose}>
            <BackArrowSvg />
          </button>
          <span class="axis-modal-title">Demo Controls</span>
          <span style={{ width: '26px' }} />
        </div>
        <div class="axis-menu-stack">
          <div class="axis-menu-group">
            <div class="axis-menu-row" style={{ cursor: 'default' }}>
              <span>SimConnect Bridge</span>
              <span class="axis-menu-row-val" style={{ color: '#3fe64a' }}>Connected (50Hz)</span>
            </div>
            <div class="axis-menu-row" style={{ cursor: 'default' }}>
              <span>WT G1000 NXi Plugin</span>
              <span class="axis-menu-row-val">
                {state.wtSync?.connected ? `v${state.wtSync.enhancementsVer ?? 'Live'}` : 'Standby'}
              </span>
            </div>
            <button
              type="button"
              class="axis-menu-row"
              onClick={() => {
                onCommand({ type: 'ALERT_ACK_ALL' });
                onClose();
              }}
            >
              <span>Acknowledge All CAS Alerts</span>
              <span class="axis-menu-row-val">{state.alerts.length}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
