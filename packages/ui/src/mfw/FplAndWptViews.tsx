import { useEffect, useState } from 'preact/hooks';
import type {
  AxisState,
  DisplayCommand,
  FplWaypointInput,
  WorldAirport,
  WorldNavaid,
  WtProcedureCatalog,
} from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { MovingMap } from './MovingMap.js';

interface SearchResultItem {
  ident: string;
  name: string;
  kind: 'AIRPORT' | 'NAVAID';
  lat: number;
  lon: number;
  elevFt?: number;
  distanceNm: number;
  bearingDeg: number;
  airport?: WorldAirport;
  navaid?: WorldNavaid;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_NM = 3440.065;

function offsetPoint(lat: number, lon: number, distNm: number, brgDeg: number) {
  const delta = distNm / EARTH_RADIUS_NM;
  const theta = brgDeg * DEG2RAD;
  const phi1 = lat * DEG2RAD;
  const lam1 = lon * DEG2RAD;
  const sinPhi2 = Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const lam2 =
    lam1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2)
    );
  return { lat: phi2 * RAD2DEG, lon: ((lam2 * RAD2DEG + 540) % 360) - 180 };
}

function buildApproachWaypoints(
  apt: WorldAirport,
  rwyIdent: string,
  thrLat: number,
  thrLon: number,
  finalCourseDeg: number,
  approachKind: 'VISUAL' | 'RNAV_LPV'
): FplWaypointInput[] {
  const recip = (finalCourseDeg + 180) % 360;
  const fieldElev = Math.round(apt.elevFt || 0);
  const iafPt = offsetPoint(thrLat, thrLon, 8.0, recip);
  const fafPt = offsetPoint(thrLat, thrLon, 5.0, recip);
  const mahpPt = offsetPoint(thrLat, thrLon, 4.0, finalCourseDeg);

  const iafAlt = Math.ceil((fieldElev + 2500) / 100) * 100;
  const fafAlt = Math.ceil((fieldElev + 1600) / 100) * 100;
  const mapAlt = Math.ceil((fieldElev + 250) / 100) * 100;
  const missedAlt = Math.ceil((fieldElev + 2000) / 100) * 100;

  return [
    {
      ident: `${apt.ident.slice(-3)}IAF`,
      name: `${rwyIdent} Initial Fix`,
      kind: 'FIX',
      lat: iafPt.lat,
      lon: iafPt.lon,
      elevFt: fieldElev,
      altitudeConstraintFt: iafAlt,
      legRole: 'IAF',
    },
    {
      ident: `${apt.ident.slice(-3)}FAF`,
      name: `${rwyIdent} Final Approach Fix`,
      kind: 'FIX',
      lat: fafPt.lat,
      lon: fafPt.lon,
      elevFt: fieldElev,
      altitudeConstraintFt: fafAlt,
      legRole: 'FAF',
    },
    {
      ident: `RW${rwyIdent}`,
      name: `${apt.ident} Runway ${rwyIdent} (${approachKind === 'RNAV_LPV' ? 'LPV' : 'VIS'})`,
      kind: 'RWY',
      lat: thrLat,
      lon: thrLon,
      elevFt: fieldElev,
      altitudeConstraintFt: mapAlt,
      legRole: 'MAP',
    },
    {
      ident: `MA${String(Math.round(finalCourseDeg)).padStart(3, '0')}`,
      name: `Missed Approach Hold`,
      kind: 'FIX',
      lat: mahpPt.lat,
      lon: mahpPt.lon,
      elevFt: fieldElev,
      altitudeConstraintFt: missedAlt,
      legRole: 'MAHP',
    },
  ];
}

function useNavSearch(httpBase: string, query: string, lat: number, lon: number) {
  const [results, setResults] = useState<SearchResultItem[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (!httpBase || q.length < 1) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(
        `${httpBase}/api/navdata/search?q=${encodeURIComponent(q)}&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
      )
        .then((r) => (r.ok ? (r.json() as Promise<{ results?: SearchResultItem[] }>) : null))
        .then((d) => {
          if (!cancelled && d?.results) setResults(d.results);
        })
        .catch(() => {});
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [httpBase, query, lat, lon]);
  return results;
}

export interface FplAppViewProps {
  state: AxisState;
  world: WorldSnapshot;
  onMapRangeChange: (r: number) => void;
  onCommand: (cmd: DisplayCommand) => void;
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
  externalProcOpen?: boolean;
  onExternalProcClose?: () => void;
}

export function FplAppView({
  state,
  world,
  onMapRangeChange,
  onCommand,
  externalMenuOpen = false,
  onExternalMenuClose,
  externalProcOpen = false,
  onExternalProcClose,
}: FplAppViewProps) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [localProcOpen, setLocalProcOpen] = useState(false);
  const [localFplMenuOpen, setLocalFplMenuOpen] = useState(false);
  const [procSubView, setProcSubView] = useState<'LANDING' | 'PICK'>('LANDING');
  const [insetType, setInsetType] = useState<'Map' | 'Off'>('Map');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [procTab, setProcTab] = useState<'APPROACH' | 'DEPARTURE' | 'ARRIVAL'>('APPROACH');
  const [procApproachKind, setProcApproachKind] = useState<'RNAV_LPV' | 'VISUAL'>('RNAV_LPV');
  const [wtProcCatalog, setWtProcCatalog] = useState<WtProcedureCatalog | null>(null);
  const [wtProcLoading, setWtProcLoading] = useState(false);
  const [selectedWtProcIdx, setSelectedWtProcIdx] = useState<number | null>(null);
  const [selectedWtTransIdx, setSelectedWtTransIdx] = useState<number>(-1);

  const procModalOpen = localProcOpen || externalProcOpen;
  const fplMenuOpen = localFplMenuOpen || externalMenuOpen;
  const closeProcModal = () => {
    setLocalProcOpen(false);
    setProcSubView('LANDING');
    onExternalProcClose?.();
  };
  const closeFplMenu = () => {
    setLocalFplMenuOpen(false);
    onExternalMenuClose?.();
  };

  const fpl = state.flightPlan;
  const t = state.telemetry;
  const wtActive = Boolean(state.wtSync?.active);
  const searchResults = useNavSearch(world.httpBase, searchQuery, t.latDeg, t.lonDeg);

  // Pick destination airport for Procedures modal (origin for DEPARTURE, last AIRPORT for ARRIVAL/APPROACH)
  const origFplApt = fpl.waypoints.find((w) => w.kind === 'AIRPORT');
  const destFplApt = [...fpl.waypoints].reverse().find((w) => w.kind === 'AIRPORT');
  const destWorldApt =
    (destFplApt && world.navdata.airports.find((a) => a.ident === destFplApt.ident)) ||
    world.navdata.airports.find((a) => a.type !== 'heliport' && a.runways.length > 0) ||
    null;
  const procTargetIdent =
    (procTab === 'DEPARTURE' ? origFplApt?.ident ?? destFplApt?.ident : destFplApt?.ident) ??
    destWorldApt?.ident ??
    '';

  // Fetch real published MSFS/Navigraph procedures from WT G1000 NXi whenever PROC modal opens!
  useEffect(() => {
    if (!procModalOpen || !wtActive || !procTargetIdent || !world.httpBase) {
      setWtProcCatalog(null);
      return;
    }
    let cancelled = false;
    setWtProcLoading(true);
    setSelectedWtProcIdx(null);
    setSelectedWtTransIdx(-1);
    fetch(`${world.httpBase}/api/wt/procedures?icao=${encodeURIComponent(procTargetIdent)}`)
      .then((r) => (r.ok ? (r.json() as Promise<WtProcedureCatalog>) : null))
      .then((cat) => {
        if (!cancelled) {
          setWtProcCatalog(cat && cat.source === 'wtg1000' ? cat : null);
          setWtProcLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWtProcCatalog(null);
          setWtProcLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [procModalOpen, wtActive, procTargetIdent, world.httpBase]);

  const originIdent = fpl.waypoints[0]?.ident ?? '----';
  const destIdent = fpl.waypoints.length > 1 ? fpl.waypoints[fpl.waypoints.length - 1].ident : originIdent;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minHeight: 0 }}>
      {/* Top Split Moving Map showing live Magenta Active Route (Exact 07_fpl.png!) */}
      {insetType === 'Map' && (
        <MovingMap
          state={state}
          world={world}
          onCommand={onCommand}
          onRangeChange={onMapRangeChange}
          initialRangeNm={15}
          compact
        />
      )}

      {/* Quick FPL Action Row */}
      <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          class="axis-pill-btn cyan-outline"
          style={{ padding: '4px 9px', fontSize: '12px' }}
          onClick={() => {
            setProcSubView('LANDING');
            setLocalProcOpen(true);
          }}
        >
          PROC
        </button>
        <button
          type="button"
          class={`axis-pill-btn ${fpl.obsActive ? 'selected' : ''}`}
          style={{ padding: '4px 9px', fontSize: '12px' }}
          onClick={() => onCommand({ type: 'FPL_TOGGLE_OBS' })}
        >
          OBS
        </button>
        <button
          type="button"
          class={`axis-pill-btn ${fpl.suspended ? 'selected' : ''}`}
          style={{ padding: '4px 9px', fontSize: '12px' }}
          onClick={() => onCommand({ type: 'FPL_TOGGLE_SUSP' })}
        >
          SUSP
        </button>
        {state.wtSync?.connected && (
          <button
            type="button"
            class="axis-pill-btn"
            style={{
              padding: '4px 8px',
              fontSize: '11px',
              borderColor: wtActive ? '#00d800' : '#565c66',
              color: wtActive ? '#00ff00' : '#aeb5c0',
            }}
            onClick={() =>
              onCommand({ type: 'WT_SET_SYNC_MODE', mode: wtActive ? 'standalone' : 'auto' })
            }
            title="Toggle WT G1000 NXi Single-Source-of-Truth Sync"
          >
            {wtActive
              ? `G1000 SYNC${state.wtSync.enhancementsVer ? ' +Enh' : ''}`
              : 'G1000 OFF'}
          </button>
        )}
        <button
          type="button"
          class="axis-pill-btn"
          style={{ padding: '4px 9px', fontSize: '12px', marginLeft: 'auto' }}
          onClick={() => setLocalFplMenuOpen(true)}
          title="Flight Plan Menu"
        >
          Menu
        </button>
      </div>

      {/* Exact 07_fpl.png / Procedures__...png Column Header */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.6fr 74px 72px 62px',
          fontSize: '10.5px',
          fontWeight: 600,
          color: 'var(--axis-muted)',
          padding: '2px 6px',
          borderBottom: '1px solid #30343a',
        }}
      >
        <span>
          {originIdent} / {destIdent}
        </span>
        <span style={{ textAlign: 'center' }}>ALT</span>
        <span style={{ textAlign: 'center' }}>DTK / DIS</span>
        <span style={{ textAlign: 'right' }}>DIS (CUM)</span>
      </div>

      {/* Active Hold Banner with 1-tap Exit Hold */}
      {fpl.hold && (
        <div
          class="axis-card active"
          style={{
            padding: '5px 10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11.5px',
            fontWeight: 700,
            borderColor: '#f265ff',
          }}
        >
          <span style={{ color: '#ff8cff' }}>
            HOLD {fpl.hold.ident} · {fpl.hold.turnDirection} {String(Math.round(fpl.hold.inboundCourseDeg)).padStart(3, '0')}° ({fpl.hold.entryType})
          </span>
          <button
            type="button"
            class="axis-pill-btn selected"
            style={{ padding: '3px 8px', fontSize: '10.5px' }}
            onClick={() => onCommand({ type: 'FPL_EXIT_HOLD' })}
          >
            Exit Hold
          </button>
        </div>
      )}

      {/* Active Procedure Header Pill */}
      {fpl.activeProcedureName && (
        <div
          class="axis-card"
          style={{
            padding: '5px 10px',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '12px',
            fontWeight: 700,
          }}
        >
          <span>Approach</span>
          <span style={{ color: 'var(--axis-cyan)' }}>{fpl.activeProcedureName}</span>
        </div>
      )}

      {/* Scrollable Waypoint List */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {fpl.waypoints.map((wp, idx) => {
          const isActive = idx === fpl.activeLegIndex;
          const isSelected = selectedUid === wp.uid;
          return (
            <div key={wp.uid} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div
                class={`axis-card ${isActive || isSelected ? 'active' : ''}`}
                style={{
                  padding: '6px 8px',
                  display: 'grid',
                  gridTemplateColumns: '1.6fr 74px 72px 62px',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  borderColor: isActive ? '#f265ff' : isSelected ? '#00ffff' : undefined,
                }}
                onClick={() => setSelectedUid(isSelected ? null : wp.uid)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    {isActive && <span style={{ color: '#f265ff', fontWeight: 800 }}>→</span>}
                    <span style={{ fontSize: '14px', fontWeight: 700, color: isActive ? '#ff7aff' : '#ffffff' }}>
                      {wp.ident}
                    </span>
                    {wp.legRole !== 'ENROUTE' && (
                      <span style={{ fontSize: '10px', color: 'var(--axis-muted)', textTransform: 'lowercase' }}>
                        {wp.legRole}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: '10.5px',
                      color: 'var(--axis-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {wp.name}
                  </div>
                </div>

                {/* Tappable VNAV Altitude Constraint Box */}
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{
                    padding: '4px 4px',
                    fontSize: '11.5px',
                    color: wp.altitudeConstraintFt !== null ? '#00ffff' : '#808690',
                    textDecoration: wp.altitudeConstraintFt !== null ? 'underline' : 'none',
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    const cur = wp.altitudeConstraintFt;
                    const next =
                      cur === null
                        ? Math.max(1500, Math.round((t.indicatedAltFt - 1000) / 500) * 500)
                        : cur >= 1000
                          ? cur - 500
                          : null;
                    onCommand({ type: 'FPL_SET_ALT_CONSTRAINT', uid: wp.uid, altitudeFt: next });
                  }}
                  title="Tap to step VNAV altitude constraint"
                >
                  {wp.altitudeConstraintFt !== null ? `${wp.altitudeConstraintFt}FT` : '----FT'}
                </button>

                <div style={{ textAlign: 'center', lineHeight: 1.15, fontSize: '11.5px' }}>
                  <div style={{ fontWeight: 700 }}>
                    {wp.dtkDeg !== null ? `${String(wp.dtkDeg).padStart(3, '0')}°` : '---°'}
                  </div>
                  <div style={{ color: '#cfd4dc', fontSize: '10.5px' }}>
                    {wp.legDistNm !== null ? `${wp.legDistNm.toFixed(1)}NM` : '--'}
                  </div>
                </div>

                <div style={{ textAlign: 'right', fontSize: '12px', fontWeight: 700 }}>
                  {wp.cumDistNm !== null ? `${wp.cumDistNm.toFixed(1)}NM` : '--'}
                </div>
              </div>

              {/* Inline Waypoint Action Drawer when tapped */}
              {isSelected && (
                <div style={{ display: 'flex', gap: '6px', padding: '0 4px' }}>
                  <button
                    type="button"
                    class="axis-pill-btn selected"
                    style={{ flex: 1, padding: '4px 8px', fontSize: '11px' }}
                    onClick={() => {
                      onCommand({ type: 'FPL_DIRECT_TO', waypoint: wp });
                      setSelectedUid(null);
                    }}
                  >
                    D→ Direct-To
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ flex: 1, padding: '4px 8px', fontSize: '11px' }}
                    onClick={() => {
                      onCommand({ type: 'FPL_ACTIVATE_LEG', index: idx });
                      setSelectedUid(null);
                    }}
                  >
                    Activate Leg
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ padding: '4px 8px', fontSize: '11px' }}
                    onClick={() => {
                      onCommand({
                        type: 'FPL_SET_HOLD',
                        uid: wp.uid,
                        inboundCourseDeg: wp.dtkDeg ?? fpl.nav.dtkDeg ?? 360,
                        turnDirection: 'R',
                        legDistNm: 4.0,
                      });
                      setSelectedUid(null);
                    }}
                  >
                    Hold R
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ padding: '4px 8px', fontSize: '11px' }}
                    onClick={() => {
                      onCommand({
                        type: 'FPL_SET_HOLD',
                        uid: wp.uid,
                        inboundCourseDeg: wp.dtkDeg ?? fpl.nav.dtkDeg ?? 360,
                        turnDirection: 'L',
                        legDistNm: 4.0,
                      });
                      setSelectedUid(null);
                    }}
                  >
                    Hold L
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn danger"
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                    onClick={() => {
                      onCommand({ type: 'FPL_DELETE_WAYPOINT', uid: wp.uid });
                      setSelectedUid(null);
                    }}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {/* Exact 07_fpl.png "+ Add Waypoint" Button */}
        <button
          type="button"
          class="axis-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 12px',
            color: '#ffffff',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
          onClick={() => {
            setSearchQuery('');
            setAddModalOpen(true);
          }}
        >
          <span
            style={{
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              background: '#ffffff',
              color: '#000000',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '14px',
            }}
          >
            +
          </span>
          <span>Add Waypoint</span>
        </button>
      </div>

      {/* Exact Procedures__...png Bottom VNAV Status Footer */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          borderTop: '1px solid #3c4046',
          paddingTop: '4px',
          fontSize: '10.5px',
          color: '#cfd4dc',
        }}
      >
        <span>
          TOD <strong>{fpl.nav.todDistNm !== null ? `${fpl.nav.todDistNm.toFixed(1)}NM` : '--.-'}</strong>
        </span>
        <span>
          VSR <strong>{fpl.nav.vsrFpm !== null ? `${fpl.nav.vsrFpm}FPM` : '----FPM'}</strong>
        </span>
        <span>
          VDEV{' '}
          <strong>
            {fpl.nav.vertDevFt !== null && Math.abs(fpl.nav.vertDevFt) < 99999
              ? `${Math.round(fpl.nav.vertDevFt)}FT`
              : '----FT'}
          </strong>
        </span>
        <span>
          FPA <strong>{fpl.nav.fpaDeg.toFixed(1)}°</strong>
        </span>
      </div>

      {/* Add Waypoint Identifier Search Modal */}
      {addModalOpen && (
        <div class="axis-modal-backdrop" onClick={() => setAddModalOpen(false)}>
          <div class="axis-trainer-modal" style={{ width: '92%', maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setAddModalOpen(false)}>
                <svg width="22" height="18" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Add Waypoint to Flight Plan</span>
              <span style={{ width: '24px' }} />
            </div>

            <input
              type="text"
              autoFocus
              placeholder="Enter ICAO / VOR / City (e.g. KPAE, KSEA, PAE)"
              value={searchQuery}
              onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value.toUpperCase())}
              style={{
                width: '100%',
                background: '#000000',
                color: '#00ffff',
                border: '2px solid #00ffff',
                borderRadius: '6px',
                padding: '8px 10px',
                fontSize: '16px',
                fontWeight: 700,
                letterSpacing: '0.05em',
                marginBottom: '8px',
              }}
            />

            <div style={{ maxHeight: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {(searchQuery.length > 0
                ? searchResults
                : world.navdata.airports
                    .filter((a) => a.type !== 'heliport')
                    .slice(0, 8)
                    .map((a) => ({
                      ident: a.ident,
                      name: a.name,
                      kind: 'AIRPORT' as const,
                      lat: a.lat,
                      lon: a.lon,
                      elevFt: a.elevFt,
                      distanceNm: a.distanceNm ?? 0,
                      bearingDeg: a.bearingDeg ?? 0,
                    }))
              ).map((item) => (
                <button
                  key={`${item.kind}_${item.ident}_${item.lat}`}
                  type="button"
                  class="axis-card"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    color: '#ffffff',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onClick={() => {
                    onCommand({
                      type: 'FPL_APPEND_WAYPOINT',
                      waypoint: {
                        ident: item.ident,
                        name: item.name,
                        kind: item.kind,
                        lat: item.lat,
                        lon: item.lon,
                        elevFt: item.elevFt,
                      },
                    });
                    setAddModalOpen(false);
                  }}
                >
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700 }}>{item.ident}</div>
                    <div style={{ fontSize: '11px', color: 'var(--axis-muted)' }}>{item.name}</div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '11px', color: 'var(--axis-cyan)' }}>
                    <div>{item.distanceNm.toFixed(1)} NM</div>
                    <div>{String(item.bearingDeg).padStart(3, '0')}°</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Exact 26_fpl_menu.png Flight Plan Menu Modal (W=383, H=595, botGap=28) */}
      {fplMenuOpen && (
        <div class="axis-right-modal-backdrop" onClick={closeFplMenu}>
          <div
            class="axis-trainer-modal"
            style={{ width: '383px', height: '595px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={closeFplMenu}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Flight Plan Menu</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-menu-stack">
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row focused"
                  style={{ opacity: fpl.waypoints.length === 0 ? 0.5 : 1 }}
                  onClick={() => {
                    onCommand({ type: 'FPL_CLEAR' });
                    closeFplMenu();
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="9" fill="#6b7280" />
                      <path d="M8.5 8.5 L15.5 15.5 M15.5 8.5 L8.5 15.5" stroke="#121316" stroke-width="2.4" stroke-linecap="round" />
                    </svg>
                    <span>Delete Flight Plan</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  style={{ opacity: fpl.waypoints.length < 2 ? 0.5 : 1 }}
                  onClick={() => {
                    onCommand({ type: 'FPL_INVERT' });
                    closeFplMenu();
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <path d="M8 4v14M8 4l-3 3M8 4l3 3M16 20V6M16 20l-3-3M16 20l3-3" fill="none" stroke="#cfd6e0" stroke-width="2" stroke-linecap="round" />
                    </svg>
                    <span>Invert Flight Plan</span>
                  </span>
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  style={{ opacity: 0.6 }}
                  onClick={closeFplMenu}
                >
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <rect x="4" y="3" width="16" height="18" rx="2" fill="none" stroke="#9aa1ad" stroke-width="1.8" />
                      <rect x="8" y="3" width="8" height="6" fill="#9aa1ad" />
                    </svg>
                    <span>Store Flight Plan</span>
                  </span>
                </button>
                <button type="button" class="axis-menu-row" onClick={closeFplMenu}>
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <rect x="5" y="3" width="14" height="18" rx="2" fill="#d0d6df" />
                      <line x1="8" y1="3" x2="8" y2="21" stroke="#181a1f" stroke-width="1.8" />
                    </svg>
                    <span>Flight Plan Catalog</span>
                  </span>
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => setInsetType((t) => (t === 'Map' ? 'Off' : 'Map'))}
                >
                  <span class="axis-menu-row-left">
                    <svg width="22" height="22" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="9" fill="#184a8e" stroke="#64b8ff" stroke-width="1.5" />
                      <polygon points="12,5 15,15 12,13 9,15" fill="#ffffff" />
                    </svg>
                    <span>Inset Type</span>
                  </span>
                  <span class="axis-menu-row-val">{insetType}</span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    setSelectedUid(null);
                    closeFplMenu();
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="28" height="28" viewBox="0 0 24 24">
                      <polygon points="8,5 17,12 8,19" fill="#ffffff" />
                    </svg>
                    <span>Collapse All</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    closeFplMenu();
                    setProcSubView('LANDING');
                    setLocalProcOpen(true);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="28" height="28" viewBox="0 0 24 24">
                      <path d="M2 10h6l6 7h8" fill="none" stroke="#00e5ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                      <path d="M5 7l7 1 3-2 1 1-2 2 2 2-1 1-3-1-7-2z" fill="#e4e8f0" />
                      <circle cx="8" cy="17.5" r="3" fill="none" stroke="#cfd6e0" stroke-width="1.6" stroke-dasharray="2 1.2" />
                    </svg>
                    <span>VNAV Defaults</span>
                  </span>
                </button>
                <button type="button" class="axis-menu-row" onClick={closeFplMenu}>
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <path d="M5 19l2-6L16 4l4 4-9 9-6 2z" fill="#3aa8ff" />
                    </svg>
                    <span>Edit Data Fields</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Exact 09_procedures.png Procedures Modal (W=383, H=359, top=98) */}
      {procModalOpen && (
        <div class="axis-right-modal-backdrop proc-aligned" onClick={closeProcModal}>
          <div
            class="axis-trainer-modal"
            style={{ width: '383px', minHeight: '359px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button
                type="button"
                class="axis-modal-back-btn"
                onClick={() => {
                  if (procSubView === 'PICK') setProcSubView('LANDING');
                  else closeProcModal();
                }}
              >
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">
                {procSubView === 'LANDING'
                  ? 'Procedures'
                  : `${procTab === 'DEPARTURE' ? 'Departure' : procTab === 'ARRIVAL' ? 'Arrival' : 'Approach'} — ${procTargetIdent || '----'}`}
              </span>
              <span style={{ width: '26px' }} />
            </div>

            {procSubView === 'LANDING' ? (
              /* Exact 09_procedures.png 3 stacked cyan-value cards + 3-column bottom row */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {(['DEPARTURE', 'ARRIVAL', 'APPROACH'] as const).map((pt, idx) => (
                  <button
                    key={pt}
                    type="button"
                    class={`axis-card ${idx === 0 ? 'active' : ''}`}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      textAlign: 'center',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                    onClick={() => {
                      setProcTab(pt);
                      setSelectedWtProcIdx(null);
                      setSelectedWtTransIdx(-1);
                      setProcSubView('PICK');
                    }}
                  >
                    <span style={{ fontSize: '15px', color: '#cfd4dc', fontWeight: 500 }}>
                      {pt === 'DEPARTURE' ? 'Departure' : pt === 'ARRIVAL' ? 'Arrival' : 'Approach'}
                    </span>
                    <span style={{ fontSize: '19px', color: 'var(--axis-cyan)', fontWeight: 500 }}>
                      {pt === 'APPROACH' && fpl.activeProcedureName ? fpl.activeProcedureName : '----'}
                    </span>
                  </button>
                ))}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '4px' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ flexDirection: 'column', padding: '10px 6px', fontSize: '14px', lineHeight: 1.15 }}
                    onClick={() => {
                      if (destWorldApt) {
                        onCommand({
                          type: 'FPL_DIRECT_TO',
                          waypoint: {
                            ident: destWorldApt.ident,
                            name: destWorldApt.name,
                            kind: 'AIRPORT',
                            lat: destWorldApt.lat,
                            lon: destWorldApt.lon,
                            elevFt: destWorldApt.elevFt,
                          },
                        });
                      }
                      closeProcModal();
                    }}
                  >
                    <span>Direct to</span>
                    <span>{procTargetIdent || '----'}</span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ flexDirection: 'column', padding: '10px 6px', fontSize: '14px', lineHeight: 1.15 }}
                    onClick={() => {
                      onCommand({ type: 'FPL_ACTIVATE_VTF' });
                      closeProcModal();
                    }}
                  >
                    <span>Activate</span>
                    <span>VTF</span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ flexDirection: 'column', padding: '10px 6px', fontSize: '14px', lineHeight: 1.15 }}
                    onClick={() => {
                      onCommand({ type: 'FPL_ACTIVATE_MISSED_APPROACH' });
                      closeProcModal();
                    }}
                  >
                    <span>Missed</span>
                    <span>Approach</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
            {wtActive && wtProcLoading ? (
              <div class="axis-card" style={{ fontSize: '12px', color: 'var(--axis-cyan)', textAlign: 'center', padding: '14px' }}>
                Querying WT G1000 NXi / MSFS Navdata for {procTargetIdent}…
              </div>
            ) : wtProcCatalog ? (
              (() => {
                const list =
                  procTab === 'DEPARTURE'
                    ? wtProcCatalog.departures
                    : procTab === 'ARRIVAL'
                      ? wtProcCatalog.arrivals
                      : wtProcCatalog.approaches;
                const chosen =
                  selectedWtProcIdx !== null ? list.find((p) => p.index === selectedWtProcIdx) ?? null : null;

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ maxHeight: '215px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {list.length > 0 ? (
                        list.map((proc) => {
                          const isSel = chosen?.index === proc.index;
                          return (
                            <div key={`${procTab}-${proc.index}`} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <button
                                type="button"
                                class={`axis-card ${isSel ? 'active' : ''}`}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  color: '#ffffff',
                                  cursor: 'pointer',
                                  padding: '8px 10px',
                                }}
                                onClick={() => {
                                  if (isSel) {
                                    setSelectedWtProcIdx(null);
                                  } else {
                                    setSelectedWtProcIdx(proc.index);
                                    setSelectedWtTransIdx(proc.transitions[0]?.index ?? -1);
                                  }
                                }}
                              >
                                <div style={{ textAlign: 'left' }}>
                                  <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                                    {proc.name}
                                  </div>
                                  <div style={{ fontSize: '11px', color: 'var(--axis-muted)' }}>
                                    {proc.transitions.length > 0
                                      ? `${proc.transitions.length} transitions`
                                      : 'Direct'}
                                  </div>
                                </div>
                                <span style={{ fontSize: '11px', color: isSel ? '#00ff00' : '#cfd4dc' }}>
                                  {isSel ? 'Selected' : 'Select'}
                                </span>
                              </button>

                              {isSel && (
                                <div
                                  class="axis-card"
                                  style={{ padding: '7px 8px', display: 'flex', flexDirection: 'column', gap: '6px', background: '#10141b' }}
                                >
                                  {proc.transitions.length > 0 && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                      {proc.transitions.map((tr) => (
                                        <button
                                          key={tr.index}
                                          type="button"
                                          class={`axis-pill-btn ${selectedWtTransIdx === tr.index ? 'selected' : ''}`}
                                          style={{ padding: '3px 7px', fontSize: '11px' }}
                                          onClick={() => setSelectedWtTransIdx(tr.index)}
                                        >
                                          {tr.name}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                  <div style={{ display: 'flex', gap: '6px' }}>
                                    <button
                                      type="button"
                                      class="axis-pill-btn"
                                      style={{ flex: 1, fontSize: '11.5px' }}
                                      onClick={() => {
                                        onCommand({
                                          type: 'FPL_LOAD_WT_PROCEDURE',
                                          airportIdent: wtProcCatalog.airportIdent,
                                          kind: procTab,
                                          procIndex: proc.index,
                                          transitionIndex: selectedWtTransIdx,
                                          activate: false,
                                        });
                                        closeProcModal();
                                      }}
                                    >
                                      Load
                                    </button>
                                    <button
                                      type="button"
                                      class="axis-pill-btn selected"
                                      style={{ flex: 1, fontSize: '11.5px' }}
                                      onClick={() => {
                                        onCommand({
                                          type: 'FPL_LOAD_WT_PROCEDURE',
                                          airportIdent: wtProcCatalog.airportIdent,
                                          kind: procTab,
                                          procIndex: proc.index,
                                          transitionIndex: selectedWtTransIdx,
                                          activate: true,
                                          vtf: procTab === 'APPROACH' && selectedWtTransIdx === -1,
                                        });
                                        closeProcModal();
                                      }}
                                    >
                                      Load &amp; Activate
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <div class="axis-card" style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>
                          No published {procTab.toLowerCase()} procedures for {wtProcCatalog.airportIdent}.
                        </div>
                      )}

                      {procTab === 'APPROACH' &&
                        wtProcCatalog.visualRunways.map((vr) => (
                          <button
                            key={`vis-${vr.designation}`}
                            type="button"
                            class="axis-card"
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              color: '#ffffff',
                              cursor: 'pointer',
                              padding: '7px 10px',
                            }}
                            onClick={() => {
                              onCommand({
                                type: 'FPL_LOAD_WT_PROCEDURE',
                                airportIdent: wtProcCatalog.airportIdent,
                                kind: 'APPROACH',
                                procIndex: -1,
                                transitionIndex: -1,
                                visualRunwayNumber: vr.direction,
                                visualRunwayDesignator: vr.designator,
                                activate: true,
                              });
                              closeProcModal();
                            }}
                          >
                            <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#9ee8ff' }}>
                              VISUAL RWY {vr.designation}
                            </span>
                            <span class="axis-pill-btn selected" style={{ padding: '3px 8px', fontSize: '11px' }}>
                              Activate
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })()
            ) : (
              <>
            {procTab === 'APPROACH' && (
              <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                <button
                  type="button"
                  class={`axis-pill-btn ${procApproachKind === 'RNAV_LPV' ? 'selected' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setProcApproachKind('RNAV_LPV')}
                >
                  RNAV (GPS) LPV
                </button>
                <button
                  type="button"
                  class={`axis-pill-btn ${procApproachKind === 'VISUAL' ? 'selected' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setProcApproachKind('VISUAL')}
                >
                  Visual 3.0°
                </button>
              </div>
            )}

            <div style={{ maxHeight: '210px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {destWorldApt && destWorldApt.runways.length > 0 ? (
                destWorldApt.runways.flatMap((rwy) => [
                  {
                    id: rwy.leIdent,
                    lat: rwy.leLat,
                    lon: rwy.leLon,
                    crs: rwy.leHeadingDeg,
                    len: rwy.lengthFt,
                  },
                  {
                    id: rwy.heIdent,
                    lat: rwy.heLat,
                    lon: rwy.heLon,
                    crs: (rwy.leHeadingDeg + 180) % 360,
                    len: rwy.lengthFt,
                  },
                ])
                  .filter((r) => r.id)
                  .map((r) => (
                    <button
                      key={`${destWorldApt.ident}_${procTab}_${r.id}`}
                      type="button"
                      class="axis-card"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        color: '#ffffff',
                        cursor: 'pointer',
                      }}
                      onClick={() => {
                        if (procTab === 'DEPARTURE') {
                          const depEnd = offsetPoint(r.lat, r.lon, 5.0, r.crs);
                          const depClimb = offsetPoint(r.lat, r.lon, 12.0, r.crs);
                          const fieldElev = Math.round(destWorldApt.elevFt || 0);
                          onCommand({
                            type: 'FPL_LOAD_PROCEDURE',
                            procedureName: `${destWorldApt.ident} ODP RWY ${r.id}`,
                            waypoints: [
                              {
                                ident: `D${r.id}CLB`,
                                name: `${destWorldApt.ident} RWY ${r.id} Climb Fix`,
                                kind: 'FIX',
                                lat: depEnd.lat,
                                lon: depEnd.lon,
                                elevFt: fieldElev,
                                altitudeConstraintFt: Math.ceil((fieldElev + 1500) / 100) * 100,
                                legRole: 'ENROUTE',
                              },
                              {
                                ident: `D${r.id}OUT`,
                                name: `${destWorldApt.ident} Departure Transition`,
                                kind: 'FIX',
                                lat: depClimb.lat,
                                lon: depClimb.lon,
                                elevFt: fieldElev,
                                altitudeConstraintFt: Math.ceil((fieldElev + 3000) / 100) * 100,
                                legRole: 'ENROUTE',
                              },
                            ],
                            activate: true,
                          });
                        } else if (procTab === 'ARRIVAL') {
                          const recip = (r.crs + 180) % 360;
                          const star1 = offsetPoint(r.lat, r.lon, 20.0, recip);
                          const star2 = offsetPoint(r.lat, r.lon, 12.0, recip);
                          const fieldElev = Math.round(destWorldApt.elevFt || 0);
                          onCommand({
                            type: 'FPL_LOAD_PROCEDURE',
                            procedureName: `${destWorldApt.ident} STAR RWY ${r.id}`,
                            waypoints: [
                              {
                                ident: `${destWorldApt.ident.slice(-3)}S1`,
                                name: `${destWorldApt.ident} Arrival Entry`,
                                kind: 'FIX',
                                lat: star1.lat,
                                lon: star1.lon,
                                elevFt: fieldElev,
                                altitudeConstraintFt: Math.ceil((fieldElev + 5000) / 100) * 100,
                                legRole: 'IAF',
                              },
                              {
                                ident: `${destWorldApt.ident.slice(-3)}S2`,
                                name: `${destWorldApt.ident} Downwind / Base`,
                                kind: 'FIX',
                                lat: star2.lat,
                                lon: star2.lon,
                                elevFt: fieldElev,
                                altitudeConstraintFt: Math.ceil((fieldElev + 3000) / 100) * 100,
                                legRole: 'IF',
                              },
                            ],
                            activate: true,
                          });
                        } else {
                          const procName = `${destWorldApt.ident} ${procApproachKind === 'RNAV_LPV' ? 'RNAV' : 'VIS'} RWY ${r.id}`;
                          const wps = buildApproachWaypoints(
                            destWorldApt,
                            r.id,
                            r.lat,
                            r.lon,
                            r.crs,
                            procApproachKind
                          );
                          onCommand({
                            type: 'FPL_LOAD_PROCEDURE',
                            procedureName: procName,
                            waypoints: wps,
                            activate: true,
                          });
                        }
                        closeProcModal();
                      }}
                    >
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--axis-cyan)' }}>
                          {procTab === 'DEPARTURE'
                            ? `ODP Departure RWY ${r.id}`
                            : procTab === 'ARRIVAL'
                              ? `Arrival Transition RWY ${r.id}`
                              : `${procApproachKind === 'RNAV_LPV' ? 'RNAV (GPS)' : 'Visual'} RWY ${r.id}`}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--axis-muted)' }}>
                          CRS {String(Math.round(r.crs)).padStart(3, '0')}° · {r.len} FT
                          {procTab === 'APPROACH' ? ' · 3.0° GP' : ''}
                        </div>
                      </div>
                      <span class="axis-pill-btn selected" style={{ padding: '4px 8px', fontSize: '11px' }}>
                        Activate
                      </span>
                    </button>
                  ))
              ) : (
                <div class="axis-card" style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>
                  Add an airport to your Flight Plan (or wait for nearby navdata) to load approaches.
                </div>
              )}
            </div>
              </>
            )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export interface WptInfoViewProps {
  state: AxisState;
  world: WorldSnapshot;
  onCommand: (cmd: DisplayCommand) => void;
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
}

function formatDmsShort(deg: number, isLat: boolean): string {
  const hemi = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const min = (abs - d) * 60;
  return `${hemi} ${String(d).padStart(isLat ? 2 : 3, ' ')}°${min.toFixed(2).padStart(5, '0')}'`;
}

export function WptInfoView({
  state,
  world,
  onCommand,
  externalMenuOpen = false,
  onExternalMenuClose,
}: WptInfoViewProps) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedApt, setSelectedApt] = useState<WorldAirport | null>(null);
  const [subTab, setSubTab] = useState<'INFO' | 'FREQ' | 'RWY' | 'WX' | 'NOTAM' | 'DIR'>('INFO');
  const [localMenuOpen, setLocalMenuOpen] = useState(false);

  const menuOpen = localMenuOpen || externalMenuOpen;
  const closeMenu = () => {
    setLocalMenuOpen(false);
    onExternalMenuClose?.();
  };

  const t = state.telemetry;
  const searchResults = useNavSearch(world.httpBase, query, t.latDeg, t.lonDeg);

  const activeApt =
    selectedApt ?? world.navdata.airports.find((a) => a.type !== 'heliport') ?? null;

  const aptMetar = activeApt
    ? (world.weather ?? []).find((w) => w.icao === activeApt.ident) ?? (world.weather ?? [])[0] ?? null
    : null;

  const brg = Math.round(activeApt?.bearingDeg ?? 0);
  const dist = activeApt?.distanceNm ?? 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 }}>
      {/* Exact 13_waypoint.png Top Cyan-Bordered Airport Selector Pill + BRG/DIS */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
        <button
          type="button"
          class="axis-card active"
          style={{
            flex: 1,
            padding: '7px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            textAlign: 'left',
            cursor: 'pointer',
            background: 'linear-gradient(180deg, #272b31 0%, #17191d 100%)',
          }}
          onClick={() => setSearchOpen((v) => !v)}
        >
          <span
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '50%',
              background: activeApt?.towered ? '#2986ff' : '#c8429e',
              border: '1.5px solid #ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <span style={{ width: '10px', height: '2px', background: '#ffffff' }} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
              <span style={{ fontSize: '20px', fontWeight: 500, color: 'var(--axis-cyan)', lineHeight: 1.08 }}>
                {activeApt?.ident ?? '----'}
              </span>
              <span style={{ fontSize: '14px', color: '#e6eaf0', fontWeight: 500 }}>
                {activeApt?.towered ? 'Towered Airport' : 'Public Airport'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
              <span
                style={{
                  fontSize: '13px',
                  color: '#cfd4dc',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {activeApt?.name ?? 'Tap to search waypoint'}
              </span>
              <span style={{ fontSize: '12.5px', color: '#cfd4dc', whiteSpace: 'nowrap' }}>
                {activeApt ? `${activeApt.elevFt} FT MSL` : ''}
              </span>
            </div>
          </div>
        </button>

        <div style={{ width: '82px', textAlign: 'center', lineHeight: 1.15, flexShrink: 0 }}>
          <div style={{ fontSize: '11px', color: '#a8b0bc', fontWeight: 500 }}>BRG / DIS</div>
          <div style={{ fontSize: '16px', color: '#ffffff', fontWeight: 500 }}>
            <span style={{ color: '#cfd4dc', marginRight: '2px' }}>↗</span>
            {String(brg).padStart(3, '0')}°
          </div>
          <div style={{ fontSize: '13.5px', color: '#e6eaf0', fontWeight: 500 }}>
            {dist.toFixed(1)}
            <span style={{ fontSize: '10px', color: '#a8b0bc' }}>NM</span>
          </div>
        </div>
      </div>

      {searchOpen && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flexShrink: 0 }}>
          <input
            type="text"
            autoFocus
            placeholder="Search Airport / VOR (e.g. KAWO, KPAE, KSEA, PAE)"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value.toUpperCase())}
            style={{
              width: '100%',
              background: '#050608',
              color: '#00ffff',
              border: '1.5px solid #00ffff',
              borderRadius: '7px',
              padding: '7px 10px',
              fontSize: '15px',
              fontWeight: 500,
            }}
          />
          {query.length > 0 && searchResults.length > 0 && (
            <div
              class="axis-card"
              style={{ maxHeight: '140px', overflowY: 'auto', padding: '5px', display: 'flex', flexDirection: 'column', gap: '4px' }}
            >
              {searchResults.map((item) => (
                <button
                  key={`${item.kind}_${item.ident}_${item.lat}`}
                  type="button"
                  class="axis-pill-btn"
                  style={{ justifyContent: 'space-between', padding: '5px 8px' }}
                  onClick={() => {
                    if (item.airport) setSelectedApt(item.airport);
                    setQuery('');
                    setSearchOpen(false);
                  }}
                >
                  <span>
                    <strong style={{ color: '#00ffff' }}>{item.ident}</strong> · {item.name}
                  </span>
                  <span style={{ color: '#cfd4dc', fontSize: '11px' }}>{item.distanceNm.toFixed(1)}NM</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Exact 13_waypoint.png Connected Blue-Bordered Body + Right-Side Vertical Icon Tabs */}
      <div class="axis-vtab-wrap" style={{ flex: 1, minHeight: 0 }}>
        <div
          class="axis-vtab-body"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '8px 10px',
            borderRadius: '8px 0 8px 8px',
            overflow: 'hidden',
          }}
        >
          {subTab === 'INFO' && activeApt && (
            <>
              {/* Metadata Header Row (Elevation / Fuel / Local Time) */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  fontSize: '13.5px',
                  lineHeight: 1.2,
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', gap: '18px' }}>
                  <div>
                    <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Elevation</div>
                    <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 500 }}>
                      {activeApt.elevFt}
                      <span style={{ fontSize: '11px', color: '#cfd4dc' }}>FT</span>
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Fuel</div>
                    <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 500 }}>
                      {activeApt.towered ? '100LL, Jet-A' : '100LL'}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '13px', color: '#ffffff', fontWeight: 500 }}>NAVDATA</div>
                  <div style={{ fontSize: '12.5px', color: '#cfd4dc' }}>
                    {new Date(state.serverTimeMs).toISOString().slice(11, 16)} UTC
                  </div>
                </div>
              </div>

              {/* Center Live Map + Bottom-Right Black Runway Sketch Box (Exact 13_waypoint.png!) */}
              <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <MovingMap
                  state={state}
                  world={world}
                  onCommand={onCommand}
                  onRangeChange={() => {}}
                  initialRangeNm={5.0}
                  compact
                  compactHeight="100%"
                />

                {/* Corner Runway Orientation Sketch Box */}
                <div
                  style={{
                    position: 'absolute',
                    right: '8px',
                    bottom: '8px',
                    width: '108px',
                    height: '96px',
                    borderRadius: '10px',
                    background: '#000000',
                    border: '1px solid #2b313a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  <svg width="96" height="84" viewBox="0 0 96 84">
                    {(activeApt.runways.length > 0 ? activeApt.runways.slice(0, 3) : [{ leHeadingDeg: 90, lengthFt: 4000 }]).map(
                      (rwy, idx) => {
                        const rad = ((rwy.leHeadingDeg - 90) * Math.PI) / 180;
                        const half = Math.min(36, Math.max(20, (rwy.lengthFt || 3500) / 160));
                        const x1 = 48 - Math.cos(rad) * half;
                        const y1 = 42 - Math.sin(rad) * half;
                        const x2 = 48 + Math.cos(rad) * half;
                        const y2 = 42 + Math.sin(rad) * half;
                        return (
                          <line
                            key={idx}
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke="#ffffff"
                            stroke-width={idx === 0 ? 2.4 : 1.6}
                            stroke-linecap="round"
                          />
                        );
                      }
                    )}
                  </svg>
                </div>
              </div>

              {/* Bottom Footer: Current Position + Lat/Lon */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  paddingTop: '2px',
                  lineHeight: 1.2,
                  flexShrink: 0,
                }}
              >
                <div>
                  <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Current Position</div>
                  <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 500 }}>
                    {dist.toFixed(1)}
                    <span style={{ fontSize: '11px', color: '#cfd4dc' }}>NM</span> from {activeApt.ident}
                  </div>
                </div>
                <div style={{ textAlign: 'right', fontSize: '14px', color: '#ffffff', fontWeight: 500 }}>
                  <div>{formatDmsShort(activeApt.lat, true)}</div>
                  <div>{formatDmsShort(activeApt.lon, false)}</div>
                </div>
              </div>
            </>
          )}

          {subTab === 'FREQ' && activeApt && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
              <div style={{ fontSize: '13px', color: '#9ea5b0' }}>Tap any frequency to load COM 1 Standby</div>
              {[
                { label: 'Tower', mhz: activeApt.towerMhz },
                { label: 'CTAF / Unicom', mhz: activeApt.ctafMhz },
                { label: 'ATIS / AWOS', mhz: activeApt.atisMhz },
              ]
                .filter((f) => f.mhz !== null)
                .map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    class="axis-card"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      cursor: 'pointer',
                      padding: '10px 12px',
                      color: '#ffffff',
                    }}
                    onClick={() =>
                      onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: Math.round(f.mhz! * 1000) })
                    }
                  >
                    <span style={{ fontSize: '16px', fontWeight: 500 }}>{f.label}</span>
                    <span style={{ fontSize: '19px', fontWeight: 500, color: 'var(--axis-cyan)' }}>
                      {f.mhz!.toFixed(3)}
                    </span>
                  </button>
                ))}
            </div>
          )}

          {subTab === 'RWY' && activeApt && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', overflowY: 'auto' }}>
              <div style={{ fontSize: '13px', color: '#9ea5b0' }}>
                Runways ({activeApt.runways.length}) · Elev {activeApt.elevFt} FT
              </div>
              {activeApt.runways.map((rwy, i) => (
                <div
                  key={i}
                  class="axis-card"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px' }}
                >
                  <span style={{ fontSize: '17px', fontWeight: 500, color: 'var(--axis-cyan)' }}>
                    {rwy.leIdent} / {rwy.heIdent}
                  </span>
                  <span style={{ fontSize: '15px', color: '#ffffff' }}>
                    {rwy.lengthFt} × {rwy.widthFt} FT
                  </span>
                  <span style={{ fontSize: '13px', color: '#9ea5b0' }}>{rwy.surface}</span>
                </div>
              ))}
            </div>
          )}

          {subTab === 'WX' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
              <div style={{ fontSize: '13px', color: '#9ea5b0' }}>
                METAR / TAF ({aptMetar?.icao ?? activeApt?.ident ?? '----'})
              </div>
              {aptMetar ? (
                <>
                  <div
                    class="axis-card"
                    style={{ fontFamily: 'monospace', fontSize: '12.5px', color: '#d8e4f2', lineHeight: 1.45 }}
                  >
                    {aptMetar.rawOb}
                  </div>
                  {aptMetar.tafRaw && (
                    <div
                      class="axis-card"
                      style={{
                        fontFamily: 'monospace',
                        fontSize: '11.5px',
                        color: '#b8cce0',
                        lineHeight: 1.4,
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {aptMetar.tafRaw}
                    </div>
                  )}
                </>
              ) : (
                <div class="axis-card" style={{ fontSize: '13px', color: '#9ea5b0' }}>
                  No live METAR station report cached for this airport yet.
                </div>
              )}
            </div>
          )}

          {(subTab === 'NOTAM' || subTab === 'DIR') && activeApt && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 500 }}>
                {subTab === 'NOTAM' ? `NOTAMs — ${activeApt.ident}` : `Airport Directory — ${activeApt.ident}`}
              </div>
              <div class="axis-card" style={{ fontSize: '13.5px', color: '#cfd4dc', lineHeight: 1.45 }}>
                {subTab === 'NOTAM'
                  ? 'No active TFR or runway closure NOTAMs on file for this airport.'
                  : `${activeApt.name} · ${activeApt.towered ? 'Towered' : 'Non-Towered'} · Longest Runway ${activeApt.longestRunwayFt} FT · Elevation ${activeApt.elevFt} FT MSL.`}
              </div>
            </div>
          )}
        </div>

        {/* Right-Side Vertical Icon Tabs (Exact 13_waypoint.png: Info, Frequency, Runway, Weather, NOTAMs, Directory!) */}
        <div class="axis-vtab-rail" style={{ width: '90px' }}>
          {(
            [
              ['INFO', 'Info'],
              ['FREQ', 'Frequency'],
              ['RWY', 'Runway'],
              ['WX', 'Weather'],
              ['NOTAM', 'NOTAMs'],
              ['DIR', 'Directory'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              class={`axis-vtab ${subTab === id ? 'active' : ''}`}
              style={{ flex: 1, minHeight: '54px', fontSize: '14px', gap: '3px' }}
              onClick={() => setSubTab(id)}
            >
              {id === 'INFO' && (
                <svg width="22" height="22" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="6" fill="none" stroke="#ffffff" stroke-width="2" />
                  <path d="M11 2v3M11 17v3M2 11h3M17 11h3" stroke="#ffffff" stroke-width="2" />
                  <circle cx="17" cy="17" r="4.5" fill="#1e88e5" />
                  <text x="17" y="19.6" text-anchor="middle" fill="#ffffff" font-size="8" font-weight="700">
                    i
                  </text>
                </svg>
              )}
              {id === 'FREQ' && (
                <svg width="22" height="18" viewBox="0 0 28 20">
                  <path d="M3 10h6M5 7c1.5 1.5 1.5 4.5 0 6M22 10l-9-5v3l-4 2 4 2v3z" fill="#ffffff" />
                </svg>
              )}
              {id === 'RWY' && (
                <svg width="20" height="20" viewBox="0 0 24 24">
                  <path d="M8 3 L4 21 M16 3 L20 21" stroke="#cfd4dc" stroke-width="2" />
                  <path d="M12 5v3M12 11v3M12 17v3" stroke="#ffffff" stroke-width="2" />
                </svg>
              )}
              {id === 'WX' && (
                <svg width="22" height="20" viewBox="0 0 24 22">
                  <circle cx="15" cy="7" r="4" fill="#ffd43b" />
                  <path d="M5 17h12a3.5 3.5 0 0 0 0-7 4.5 4.5 0 0 0-8.5-1A3.5 3.5 0 0 0 5 17z" fill="#e6eaf0" />
                </svg>
              )}
              {id === 'NOTAM' && (
                <svg width="20" height="20" viewBox="0 0 24 24">
                  <polygon points="12,3 22,20 2,20" fill="#d0d6df" />
                  <rect x="11" y="9" width="2" height="6" fill="#141619" />
                  <circle cx="12" cy="17.5" r="1.2" fill="#141619" />
                </svg>
              )}
              {id === 'DIR' && (
                <svg width="20" height="20" viewBox="0 0 24 24">
                  <circle cx="9" cy="15" r="4" fill="none" stroke="#d0d6df" stroke-width="2" />
                  <path d="M12 12 L19 5 M16 5h3v3" fill="none" stroke="#d0d6df" stroke-width="2" />
                </svg>
              )}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Exact 14_waypoint_menu.png Waypoint Info Menu Modal (W=382, H=196, botGap=28) */}
      {menuOpen && (
        <div class="axis-right-modal-backdrop" onClick={closeMenu}>
          <div
            class="axis-trainer-modal"
            style={{ width: '382px', height: '196px', display: 'flex', flexDirection: 'column', padding: '10px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={closeMenu}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Waypoint Info Menu</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-menu-stack">
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row focused"
                  onClick={() => {
                    if (activeApt) {
                      onCommand({
                        type: 'FPL_DIRECT_TO',
                        waypoint: {
                          ident: activeApt.ident,
                          name: activeApt.name,
                          kind: 'AIRPORT',
                          lat: activeApt.lat,
                          lon: activeApt.lon,
                          elevFt: activeApt.elevFt,
                        },
                      });
                    }
                    closeMenu();
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="24" height="20" viewBox="0 0 24 18">
                      <text x="1" y="13" fill="#ffffff" font-size="13" font-weight="700">
                        D
                      </text>
                      <path
                        d="M1 9 H19 M14 4 L20 9 L14 14"
                        fill="none"
                        stroke="#f265ff"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                    <span>Direct To</span>
                  </span>
                </button>

                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    if (activeApt) {
                      onCommand({
                        type: 'FPL_APPEND_WAYPOINT',
                        waypoint: {
                          ident: activeApt.ident,
                          name: activeApt.name,
                          kind: 'AIRPORT',
                          lat: activeApt.lat,
                          lon: activeApt.lon,
                          elevFt: activeApt.elevFt,
                        },
                      });
                    }
                    closeMenu();
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="22" height="22" viewBox="0 0 24 24">
                      <path d="M12 4 L19 12 H15 V20 H9 V12 H5 Z" fill="#ffffff" />
                    </svg>
                    <span>Insert in Flight Plan</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export interface DirectToModalProps {
  state: AxisState;
  world: WorldSnapshot;
  onClose: () => void;
  onCommand: (cmd: DisplayCommand) => void;
  onOpenWptInfo?: (ident: string) => void;
  onMapRangeChange?: (rangeNm: number) => void;
}

export function DirectToModal({
  state,
  world,
  onClose,
  onCommand,
  onOpenWptInfo,
  onMapRangeChange,
}: DirectToModalProps) {
  const [tab, setTab] = useState<'WPT' | 'FPL' | 'NRST' | 'RECENT'>('WPT');
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [courseEditOpen, setCourseEditOpen] = useState(false);
  const [selected, setSelected] = useState<{
    ident: string;
    name: string;
    kind: FplWaypointInput['kind'];
    lat: number;
    lon: number;
    elevFt?: number;
    distNm?: number;
    brgDeg?: number;
    towered?: boolean;
    city?: string;
  } | null>(null);
  const [courseStr, setCourseStr] = useState('');

  const t = state.telemetry;
  const searchResults = useNavSearch(world.httpBase, query, t.latDeg, t.lonDeg);

  const candidates: Array<{
    ident: string;
    name: string;
    kind: FplWaypointInput['kind'];
    lat: number;
    lon: number;
    elevFt?: number;
    distNm?: number;
    brgDeg?: number;
    towered?: boolean;
    city?: string;
  }> =
    tab === 'FPL'
      ? state.flightPlan.waypoints.map((w) => ({
          ident: w.ident,
          name: w.name,
          kind: w.kind,
          lat: w.lat,
          lon: w.lon,
          elevFt: w.elevFt,
          distNm: w.legDistNm ?? undefined,
          brgDeg: w.dtkDeg ?? undefined,
        }))
      : tab === 'NRST' || tab === 'RECENT' || query.length === 0
        ? world.navdata.airports
            .filter((a) => a.type !== 'heliport')
            .slice(0, 12)
            .map((a) => ({
              ident: a.ident,
              name: a.name,
              kind: 'AIRPORT' as const,
              lat: a.lat,
              lon: a.lon,
              elevFt: a.elevFt,
              distNm: a.distanceNm,
              brgDeg: a.bearingDeg,
              towered: a.towered,
              city: `Elev ${a.elevFt} FT`,
            }))
        : searchResults.map((r) => ({
            ident: r.ident,
            name: r.name,
            kind: r.kind,
            lat: r.lat,
            lon: r.lon,
            elevFt: r.elevFt,
            distNm: r.distanceNm,
            brgDeg: r.bearingDeg,
            towered: r.airport?.towered,
            city: r.airport ? `Elev ${r.airport.elevFt} FT` : '',
          }));

  const target = selected ?? candidates[0] ?? null;
  const computedBrg = target?.brgDeg !== undefined ? Math.round(target.brgDeg) : 0;
  const displayCourseDeg =
    courseStr.trim() !== '' && Number.isFinite(Number(courseStr))
      ? ((Math.round(Number(courseStr)) % 360) + 360) % 360
      : computedBrg;

  const activateDirectTo = () => {
    if (!target) return;
    const parsedCrs = courseStr.trim() !== '' ? Number(courseStr) : NaN;
    onCommand({
      type: 'FPL_DIRECT_TO',
      waypoint: {
        ident: target.ident,
        name: target.name,
        kind: target.kind,
        lat: target.lat,
        lon: target.lon,
        elevFt: target.elevFt,
      },
      inboundCourseDeg: Number.isFinite(parsedCrs) ? ((parsedCrs % 360) + 360) % 360 : undefined,
    });
    onClose();
  };

  const showList = pickerOpen || tab !== 'WPT';

  return (
    <div class="axis-right-modal-backdrop top-aligned" onClick={onClose}>
      <div
        class="axis-trainer-modal"
        style={{ width: '468px', height: '559px', display: 'flex', flexDirection: 'column', padding: '10px 14px 14px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="axis-modal-topbar" style={{ marginBottom: '6px' }}>
          <button type="button" class="axis-modal-back-btn" onClick={onClose}>
            <svg width="24" height="20" viewBox="0 0 24 20">
              <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
            </svg>
          </button>
          <span class="axis-modal-title">Direct To</span>
          <span style={{ width: '26px' }} />
        </div>

        {/* Exact 19_direct_to.png 4 connected folder tabs */}
        <div class="axis-htab-row">
          {(
            [
              ['WPT', 'Waypoint'],
              ['FPL', 'Flight Plan'],
              ['NRST', 'Nearest'],
              ['RECENT', 'Recent'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              class={`axis-htab ${tab === k ? 'active' : ''}`}
              onClick={() => {
                setTab(k);
                setPickerOpen(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Connected #2870e8 blue-bordered folder panel */}
        <div
          class="axis-folder-panel"
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px' }}
        >
          {/* Top Airport Card + BRG/DIS (exact 19_direct_to.png!) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              class="axis-card"
              style={{
                flex: 1,
                padding: '7px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                textAlign: 'left',
                cursor: 'pointer',
                background: 'linear-gradient(180deg, #272b31 0%, #17191d 100%)',
                borderColor: pickerOpen ? '#00f0ff' : '#3a404a',
              }}
              onClick={() => {
                setTab('WPT');
                setPickerOpen((v) => !v);
              }}
            >
              <span
                style={{
                  width: '18px',
                  height: '18px',
                  borderRadius: '50%',
                  background: target?.towered ? '#2986ff' : '#c8429e',
                  border: '1.5px solid #ffffff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <span style={{ width: '9px', height: '2px', background: '#ffffff' }} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '18px', fontWeight: 500, color: 'var(--axis-cyan)', lineHeight: 1.1 }}>
                    {target?.ident ?? '----'}
                  </span>
                  <span style={{ fontSize: '13px', color: '#e6eaf0', fontWeight: 500 }}>
                    {target?.kind === 'NAVAID' ? 'Navaid' : target?.towered ? 'Towered Airport' : 'Public Airport'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
                  <span
                    style={{
                      fontSize: '12.5px',
                      color: '#cfd4dc',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {target?.name ?? 'Tap to select waypoint'}
                  </span>
                  <span style={{ fontSize: '12px', color: '#a8b0bc', whiteSpace: 'nowrap' }}>
                    {target?.city ?? ''}
                  </span>
                </div>
              </div>
            </button>

            <div style={{ width: '74px', textAlign: 'center', lineHeight: 1.15, flexShrink: 0 }}>
              <div style={{ fontSize: '10.5px', color: '#a8b0bc', fontWeight: 500 }}>BRG / DIS</div>
              <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 500 }}>
                <span style={{ color: '#cfd4dc', marginRight: '2px' }}>↗</span>
                {String(computedBrg).padStart(3, '0')}°
              </div>
              <div style={{ fontSize: '13px', color: '#e6eaf0', fontWeight: 500 }}>
                {target?.distNm !== undefined ? `${target.distNm.toFixed(1)}` : '---'}
                <span style={{ fontSize: '10px', color: '#a8b0bc' }}>NM</span>
              </div>
            </div>
          </div>

          {pickerOpen && (
            <input
              type="text"
              autoFocus
              placeholder="Search Ident / City (e.g. KAWO, KPAE, KSEA)"
              value={query}
              onInput={(e) => {
                setQuery((e.target as HTMLInputElement).value.toUpperCase());
                setSelected(null);
              }}
              style={{
                width: '100%',
                background: '#000000',
                color: '#00f0ff',
                border: '2px solid #00f0ff',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '15px',
                fontWeight: 500,
              }}
            />
          )}

          {courseEditOpen && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12.5px', color: '#cfd4dc' }}>Course To (°M):</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={3}
                placeholder={String(computedBrg).padStart(3, '0')}
                value={courseStr}
                onInput={(e) => setCourseStr((e.target as HTMLInputElement).value.replace(/[^0-9]/g, ''))}
                style={{
                  width: '74px',
                  background: '#050608',
                  color: '#00f0ff',
                  border: '1.5px solid #00f0ff',
                  borderRadius: '5px',
                  padding: '4px 8px',
                  fontSize: '15px',
                  textAlign: 'center',
                }}
              />
              <button
                type="button"
                class="axis-pill-btn"
                style={{ padding: '4px 10px', fontSize: '12px' }}
                onClick={() => setCourseEditOpen(false)}
              >
                Done
              </button>
            </div>
          )}

          {/* Lower 2-column body: Left = Live Mini-Map (or Candidate List) | Right = 4 Action Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 128px', gap: '10px', flex: 1, minHeight: 0 }}>
            <div
              style={{
                position: 'relative',
                borderRadius: '6px',
                overflow: 'hidden',
                border: '1px solid #2b313a',
                background: '#07090d',
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
              }}
            >
              {!showList ? (
                <MovingMap
                  state={state}
                  world={world}
                  onCommand={onCommand}
                  onRangeChange={onMapRangeChange ?? (() => {})}
                  initialRangeNm={4.0}
                  compact
                  compactHeight="100%"
                />
              ) : (
                <div
                  style={{
                    flex: 1,
                    maxHeight: '254px',
                    overflowY: 'auto',
                    padding: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '5px',
                  }}
                >
                  {candidates.map((c) => {
                    const isSel = target?.ident === c.ident && target?.lat === c.lat;
                    return (
                      <button
                        key={`${c.kind}_${c.ident}_${c.lat}`}
                        type="button"
                        class={`axis-card ${isSel ? 'active' : ''}`}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 8px',
                          color: '#ffffff',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                        onClick={() => {
                          setSelected(c);
                          setPickerOpen(false);
                          setTab('WPT');
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--axis-cyan)' }}>
                            {c.ident}
                          </div>
                          <div
                            style={{
                              fontSize: '11px',
                              color: 'var(--axis-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {c.name}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', fontSize: '11px', color: '#cfd4dc', flexShrink: 0 }}>
                          {c.distNm !== undefined ? `${c.distNm.toFixed(1)}NM` : ''}
                        </div>
                      </button>
                    );
                  })}
                  {candidates.length === 0 && (
                    <div style={{ fontSize: '12px', color: 'var(--axis-muted)', padding: '12px', textAlign: 'center' }}>
                      No waypoints in this list.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Course To / Info / Remove / Cyan-Bordered Activate */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                class="axis-pill-btn"
                style={{
                  flex: 1,
                  flexDirection: 'column',
                  gap: '2px',
                  padding: '6px',
                  background: 'linear-gradient(180deg, #2a2e35 0%, #191c21 100%)',
                }}
                onClick={() => setCourseEditOpen((v) => !v)}
              >
                <span style={{ fontSize: '13.5px', color: '#cfd4dc', fontWeight: 500 }}>Course To</span>
                <span style={{ fontSize: '18px', color: 'var(--axis-cyan)', fontWeight: 500 }}>
                  {String(displayCourseDeg).padStart(3, '0')}°
                </span>
              </button>

              <button
                type="button"
                class="axis-pill-btn"
                style={{
                  flex: 1,
                  flexDirection: 'column',
                  gap: '3px',
                  padding: '6px',
                  background: 'linear-gradient(180deg, #2a2e35 0%, #191c21 100%)',
                }}
                onClick={() => {
                  if (target && onOpenWptInfo) onOpenWptInfo(target.ident);
                  onClose();
                }}
              >
                <svg width="26" height="26" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="6" fill="none" stroke="#ffffff" stroke-width="2" />
                  <path d="M11 2v3M11 17v3M2 11h3M17 11h3" stroke="#ffffff" stroke-width="2" />
                  <circle cx="17" cy="17" r="4.5" fill="#1e88e5" />
                  <text x="17" y="19.6" text-anchor="middle" fill="#ffffff" font-size="8" font-weight="700">
                    i
                  </text>
                </svg>
                <span style={{ fontSize: '15px', fontWeight: 500 }}>Info</span>
              </button>

              <button
                type="button"
                class="axis-pill-btn"
                style={{
                  flex: 1,
                  flexDirection: 'column',
                  gap: '3px',
                  padding: '6px',
                  opacity: state.flightPlan.isDirectTo ? 1 : 0.45,
                  background: 'linear-gradient(180deg, #22252b 0%, #15171b 100%)',
                }}
                onClick={() => {
                  if (state.flightPlan.isDirectTo) {
                    onCommand({ type: 'FPL_CLEAR' });
                    onClose();
                  }
                }}
              >
                <svg width="24" height="24" viewBox="0 0 20 20">
                  <circle cx="10" cy="10" r="8" fill="#7c8591" />
                  <path d="M6.8 6.8 L13.2 13.2 M13.2 6.8 L6.8 13.2" stroke="#15171b" stroke-width="2.2" stroke-linecap="round" />
                </svg>
                <span style={{ fontSize: '15px', fontWeight: 500, color: '#a8b0bc' }}>Remove</span>
              </button>

              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                disabled={!target}
                style={{
                  flex: 1,
                  flexDirection: 'column',
                  gap: '2px',
                  padding: '6px',
                  background: 'linear-gradient(180deg, #2b2f36 0%, #1a1d22 100%)',
                }}
                onClick={activateDirectTo}
              >
                <svg width="32" height="20" viewBox="0 0 24 14">
                  <text x="2" y="11" fill="#ffffff" font-size="11.5" font-weight="700" font-family="sans-serif">
                    D
                  </text>
                  <path
                    d="M1 7 H19 M15 3 L20 7 L15 11"
                    fill="none"
                    stroke="#f265ff"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span style={{ fontSize: '16px', fontWeight: 500, color: '#ffffff' }}>Activate</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
