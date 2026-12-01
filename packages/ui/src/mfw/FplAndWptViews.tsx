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
}

export function FplAppView({ state, world, onMapRangeChange, onCommand }: FplAppViewProps) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [procModalOpen, setProcModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [procTab, setProcTab] = useState<'APPROACH' | 'DEPARTURE' | 'ARRIVAL'>('APPROACH');
  const [procApproachKind, setProcApproachKind] = useState<'RNAV_LPV' | 'VISUAL'>('RNAV_LPV');
  const [wtProcCatalog, setWtProcCatalog] = useState<WtProcedureCatalog | null>(null);
  const [wtProcLoading, setWtProcLoading] = useState(false);
  const [selectedWtProcIdx, setSelectedWtProcIdx] = useState<number | null>(null);
  const [selectedWtTransIdx, setSelectedWtTransIdx] = useState<number>(-1);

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minHeight: 0, position: 'relative' }}>
      {/* Top Split Moving Map showing live Magenta Active Route (Exact 07_fpl.png!) */}
      <MovingMap
        state={state}
        world={world}
        onCommand={onCommand}
        onRangeChange={onMapRangeChange}
        initialRangeNm={15}
        compact
      />

      {/* Quick FPL Action Row */}
      <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
        <button
          type="button"
          class="axis-pill-btn cyan-outline"
          style={{ padding: '4px 9px', fontSize: '11px' }}
          onClick={() => setProcModalOpen(true)}
        >
          PROC
        </button>
        <button
          type="button"
          class={`axis-pill-btn ${fpl.obsActive ? 'selected' : ''}`}
          style={{ padding: '4px 9px', fontSize: '11px' }}
          onClick={() => onCommand({ type: 'FPL_TOGGLE_OBS' })}
        >
          OBS
        </button>
        <button
          type="button"
          class={`axis-pill-btn ${fpl.suspended ? 'selected' : ''}`}
          style={{ padding: '4px 9px', fontSize: '11px' }}
          onClick={() => onCommand({ type: 'FPL_TOGGLE_SUSP' })}
        >
          SUSP
        </button>
        <button
          type="button"
          class="axis-pill-btn"
          style={{ padding: '4px 9px', fontSize: '11px' }}
          onClick={() => onCommand({ type: 'FPL_INVERT' })}
          disabled={fpl.waypoints.length < 2}
        >
          Invert
        </button>
        {state.wtSync?.connected && (
          <button
            type="button"
            class="axis-pill-btn"
            style={{
              padding: '4px 8px',
              fontSize: '10.5px',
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
          class="axis-pill-btn danger"
          style={{ padding: '4px 9px', fontSize: '11px', marginLeft: 'auto' }}
          onClick={() => onCommand({ type: 'FPL_CLEAR' })}
          disabled={fpl.waypoints.length === 0}
        >
          Clear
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
          VDEV <strong>{fpl.nav.vertDevFt !== null ? `${fpl.nav.vertDevFt}FT` : '----FT'}</strong>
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

      {/* Exact 09_procedures.png Procedures Modal */}
      {procModalOpen && (
        <div class="axis-modal-backdrop" onClick={() => setProcModalOpen(false)}>
          <div class="axis-trainer-modal" style={{ width: '92%', maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setProcModalOpen(false)}>
                <svg width="22" height="18" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">
                Procedures {procTargetIdent ? `— ${procTargetIdent}` : ''}
                {wtProcCatalog ? ' (G1000 Navdata)' : ''}
              </span>
              <span style={{ width: '24px' }} />
            </div>

            {/* Departure / Arrival / Approach Selector Tabs (Exact 09_procedures.png!) */}
            <div style={{ display: 'flex', gap: '5px', marginBottom: '8px' }}>
              {(['DEPARTURE', 'ARRIVAL', 'APPROACH'] as const).map((pt) => (
                <button
                  key={pt}
                  type="button"
                  class={`axis-pill-btn ${procTab === pt ? 'selected' : ''}`}
                  style={{ flex: 1, fontSize: '11.5px', padding: '5px 6px' }}
                  onClick={() => {
                    setProcTab(pt);
                    setSelectedWtProcIdx(null);
                    setSelectedWtTransIdx(-1);
                  }}
                >
                  {pt === 'DEPARTURE' ? 'Departure' : pt === 'ARRIVAL' ? 'Arrival' : 'Approach'}
                </button>
              ))}
            </div>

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
                                        setProcModalOpen(false);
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
                                        setProcModalOpen(false);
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
                              setProcModalOpen(false);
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
                        setProcModalOpen(false);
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

            {/* Bottom 09_procedures.png action buttons */}
            <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ flex: 1, fontSize: '11px' }}
                onClick={() => {
                  onCommand({ type: 'FPL_ACTIVATE_VTF' });
                  setProcModalOpen(false);
                }}
              >
                Activate VTF
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ flex: 1, fontSize: '11px' }}
                onClick={() => {
                  onCommand({ type: 'FPL_ACTIVATE_MISSED_APPROACH' });
                  setProcModalOpen(false);
                }}
              >
                Missed Approach
              </button>
            </div>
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
}

export function WptInfoView({ state, world, onCommand }: WptInfoViewProps) {
  const [query, setQuery] = useState('');
  const [selectedApt, setSelectedApt] = useState<WorldAirport | null>(null);
  const t = state.telemetry;
  const searchResults = useNavSearch(world.httpBase, query, t.latDeg, t.lonDeg);

  const activeApt =
    selectedApt ?? world.navdata.airports.find((a) => a.type !== 'heliport') ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 }}>
      <input
        type="text"
        placeholder="Search Airport / VOR (e.g. KAWO, KPAE, KSEA, PAE)"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value.toUpperCase())}
        style={{
          width: '100%',
          background: '#0a0c10',
          color: '#00ffff',
          border: '1.5px solid #2b6be0',
          borderRadius: '8px',
          padding: '8px 10px',
          fontSize: '14px',
          fontWeight: 700,
        }}
      />

      {query.length > 0 && searchResults.length > 0 && (
        <div
          class="axis-card"
          style={{ maxHeight: '150px', overflowY: 'auto', padding: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}
        >
          {searchResults.map((item) => (
            <button
              key={`${item.kind}_${item.ident}_${item.lat}`}
              type="button"
              class="axis-pill-btn"
              style={{ justifyContent: 'space-between', padding: '6px 8px' }}
              onClick={() => {
                if (item.airport) setSelectedApt(item.airport);
                setQuery('');
              }}
            >
              <span>
                <strong>{item.ident}</strong> · {item.name}
              </span>
              <span style={{ color: 'var(--axis-cyan)', fontSize: '11px' }}>{item.distanceNm.toFixed(1)}NM</span>
            </button>
          ))}
        </div>
      )}

      {activeApt ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div class="axis-card active">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#ffffff' }}>{activeApt.ident}</div>
                <div style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>{activeApt.name}</div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '12px', color: 'var(--axis-cyan)', fontWeight: 700 }}>
                <div>ELEV {activeApt.elevFt} FT</div>
                <div>{activeApt.towered ? 'TOWERED' : 'NON-TOWERED'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
              <button
                type="button"
                class="axis-pill-btn selected"
                style={{ flex: 1 }}
                onClick={() =>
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
                  })
                }
              >
                D→ Direct-To
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ flex: 1 }}
                onClick={() =>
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
                  })
                }
              >
                + Add to FPL
              </button>
            </div>
          </div>

          {/* Frequencies with 1-tap COM1 Standby Load */}
          <div class="axis-card">
            <div class="axis-card-header">
              <span>FREQUENCIES (TAP TO LOAD COM1 STBY)</span>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { label: 'TOWER', mhz: activeApt.towerMhz },
                { label: 'CTAF', mhz: activeApt.ctafMhz },
                { label: 'ATIS/AWOS', mhz: activeApt.atisMhz },
              ]
                .filter((f) => f.mhz !== null)
                .map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    style={{ flexDirection: 'column', gap: '1px', minWidth: '104px' }}
                    onClick={() =>
                      onCommand({
                        type: 'COM_SET_STANDBY',
                        radio: 1,
                        freqKhz: Math.round(f.mhz! * 1000),
                      })
                    }
                  >
                    <span style={{ fontSize: '9.5px', color: 'var(--axis-muted)' }}>{f.label}</span>
                    <span style={{ fontSize: '14px', fontWeight: 700 }}>{f.mhz!.toFixed(3)}</span>
                  </button>
                ))}
            </div>
          </div>

          {/* Runways Table */}
          <div class="axis-card">
            <div class="axis-card-header">
              <span>RUNWAYS ({activeApt.runways.length})</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {activeApt.runways.map((rwy, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                    padding: '4px 6px',
                    background: '#0d0f12',
                    borderRadius: '5px',
                  }}
                >
                  <strong style={{ color: 'var(--axis-cyan)' }}>
                    {rwy.leIdent} / {rwy.heIdent}
                  </strong>
                  <span>
                    {rwy.lengthFt} × {rwy.widthFt} FT
                  </span>
                  <span style={{ color: 'var(--axis-muted)' }}>{rwy.surface}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div class="axis-card" style={{ fontSize: '12px', color: 'var(--axis-muted)' }}>
          Search any of the 71,366 worldwide airports &amp; navaids above.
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
}

export function DirectToModal({ state, world, onClose, onCommand }: DirectToModalProps) {
  const [tab, setTab] = useState<'WPT' | 'NRST' | 'FPL'>('WPT');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<FplWaypointInput | null>(null);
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
      : tab === 'NRST' || query.length === 0
        ? world.navdata.airports
            .filter((a) => a.type !== 'heliport')
            .slice(0, 10)
            .map((a) => ({
              ident: a.ident,
              name: a.name,
              kind: 'AIRPORT' as const,
              lat: a.lat,
              lon: a.lon,
              elevFt: a.elevFt,
              distNm: a.distanceNm,
              brgDeg: a.bearingDeg,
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
          }));

  const target =
    selected ??
    (candidates[0]
      ? {
          ident: candidates[0].ident,
          name: candidates[0].name,
          kind: candidates[0].kind,
          lat: candidates[0].lat,
          lon: candidates[0].lon,
          elevFt: candidates[0].elevFt,
        }
      : null);

  const activateDirectTo = () => {
    if (!target) return;
    const parsedCrs = courseStr.trim() !== '' ? Number(courseStr) : NaN;
    onCommand({
      type: 'FPL_DIRECT_TO',
      waypoint: target,
      inboundCourseDeg: Number.isFinite(parsedCrs) ? ((parsedCrs % 360) + 360) % 360 : undefined,
    });
    onClose();
  };

  return (
    <div class="axis-modal-backdrop" onClick={onClose}>
      <div
        class="axis-trainer-modal"
        style={{ width: '92%', maxWidth: '430px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="axis-modal-topbar">
          <button type="button" class="axis-modal-back-btn" onClick={onClose}>
            <svg width="22" height="18" viewBox="0 0 24 20">
              <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
            </svg>
          </button>
          <span class="axis-modal-title">D→ Direct-To</span>
          <span style={{ width: '24px' }} />
        </div>

        {/* Source Tabs: Waypoint / Nearest / FPL */}
        <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
          {(['WPT', 'NRST', 'FPL'] as const).map((k) => (
            <button
              key={k}
              type="button"
              class={`axis-pill-btn ${tab === k ? 'selected' : ''}`}
              style={{ flex: 1, fontSize: '12px', padding: '5px 8px' }}
              onClick={() => {
                setTab(k);
                setSelected(null);
              }}
            >
              {k === 'WPT' ? 'Waypoint' : k === 'NRST' ? 'Nearest' : 'Flight Plan'}
            </button>
          ))}
        </div>

        {tab === 'WPT' && (
          <input
            type="text"
            autoFocus
            placeholder="Search Ident / City (e.g. KPAE, KSEA, PAE)"
            value={query}
            onInput={(e) => {
              setQuery((e.target as HTMLInputElement).value.toUpperCase());
              setSelected(null);
            }}
            style={{
              width: '100%',
              background: '#000000',
              color: '#00ffff',
              border: '2px solid #00ffff',
              borderRadius: '6px',
              padding: '7px 10px',
              fontSize: '15px',
              fontWeight: 700,
              marginBottom: '8px',
            }}
          />
        )}

        {/* Selected Target + Optional Inbound Course */}
        {target && (
          <div
            class="axis-card active"
            style={{
              padding: '8px 10px',
              marginBottom: '8px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#ff7aff' }}>D→ {target.ident}</div>
              <div
                style={{
                  fontSize: '11px',
                  color: 'var(--axis-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {target.name}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
              <span style={{ fontSize: '11px', color: 'var(--axis-muted)' }}>CRS</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={3}
                placeholder="AUTO"
                value={courseStr}
                onInput={(e) => setCourseStr((e.target as HTMLInputElement).value.replace(/[^0-9]/g, ''))}
                style={{
                  width: '54px',
                  background: '#050608',
                  color: '#00ffff',
                  border: '1px solid #3c4552',
                  borderRadius: '5px',
                  padding: '4px 6px',
                  fontSize: '13px',
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              />
            </div>
          </div>
        )}

        {/* Candidate List */}
        <div
          style={{
            maxHeight: '170px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            marginBottom: '10px',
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
                  padding: '6px 10px',
                  color: '#ffffff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
                onClick={() =>
                  setSelected({
                    ident: c.ident,
                    name: c.name,
                    kind: c.kind,
                    lat: c.lat,
                    lon: c.lon,
                    elevFt: c.elevFt,
                  })
                }
              >
                <div>
                  <div style={{ fontSize: '13.5px', fontWeight: 700 }}>{c.ident}</div>
                  <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)' }}>{c.name}</div>
                </div>
                <div style={{ textAlign: 'right', fontSize: '11px', color: 'var(--axis-cyan)' }}>
                  {c.distNm !== undefined ? `${c.distNm.toFixed(1)} NM` : ''}
                  {c.brgDeg !== undefined ? ` · ${String(Math.round(c.brgDeg)).padStart(3, '0')}°` : ''}
                </div>
              </button>
            );
          })}
          {candidates.length === 0 && (
            <div style={{ fontSize: '12px', color: 'var(--axis-muted)', padding: '10px', textAlign: 'center' }}>
              No waypoints available in this list.
            </div>
          )}
        </div>

        {/* Activate / Cancel Footer */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" class="axis-pill-btn" style={{ flex: 1 }} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="axis-pill-btn selected"
            style={{ flex: 2, fontWeight: 800, fontSize: '14px' }}
            disabled={!target}
            onClick={activateDirectTo}
          >
            Activate D→ {target?.ident ?? ''}
          </button>
        </div>
      </div>
    </div>
  );
}
