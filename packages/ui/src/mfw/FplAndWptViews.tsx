import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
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
import { renderVsdCanvas } from './VsdCanvas.js';
import { AxisTouchKeyboard, GarminBackspaceIcon, GarminEnterIcon } from '../components/AxisTouchKeyboard.js';

function FplVsdInset({ state, world }: { state: AxisState; world: WorldSnapshot }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width || 540));
    const h = Math.max(120, Math.round(rect.height || 258));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderVsdCanvas(ctx, w, h, state, world, 15);
  }, [state, world]);
  return (
    <div style={{ width: '100%', height: '258px', flexShrink: 0, background: '#05080d', borderBottom: '1px solid #2b3340' }}>
      <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}

interface SearchResultItem {
  ident: string;
  name: string;
  kind: 'AIRPORT' | 'NAVAID' | 'FIX' | 'USER';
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
  onOpenWptInfo?: (ident: string) => void;
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
  externalProcOpen?: boolean;
  onExternalProcClose?: () => void;
  externalAddOpen?: boolean;
  externalWptOptsOpen?: boolean;
}

function WaypointSymbolIcon({
  kind,
  isOrigin = false,
  isActive = false,
  size = 28,
}: {
  kind: string;
  isOrigin?: boolean;
  isActive?: boolean;
  size?: number;
}) {
  if (kind === 'AIRPORT') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" style={{ flexShrink: 0, display: 'block' }}>
        {isOrigin && (
          <g>
            <line x1="6" y1="3" x2="6" y2="12" stroke="#14e814" stroke-width="1.8" stroke-linecap="round" />
            <polygon points="6,3 14,5.5 6,8.5" fill="#14e814" />
          </g>
        )}
        <circle cx="14.5" cy="15.5" r="8.2" fill="#2c7be5" stroke={isActive ? '#f265ff' : '#94c5ff'} stroke-width="1.6" />
        <line x1="11.5" y1="11.5" x2="17.5" y2="19.5" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" />
      </svg>
    );
  }
  if (kind === 'VOR' || kind === 'NAVAID') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" style={{ flexShrink: 0, display: 'block' }}>
        <polygon points="14,4 16.5,11.5 14,14 11.5,11.5" fill={isActive ? '#f265ff' : '#ffffff'} />
        <polygon points="14,24 16.5,16.5 14,14 11.5,16.5" fill={isActive ? '#f265ff' : '#ffffff'} />
        <polygon points="5.3,9 11.5,12.5 14,14 10,15" fill={isActive ? '#f265ff' : '#ffffff'} />
        <polygon points="22.7,19 16.5,15.5 14,14 18,13" fill={isActive ? '#f265ff' : '#ffffff'} />
        <polygon points="22.7,9 18,15 14,14 16.5,12.5" fill={isActive ? '#f265ff' : '#ffffff'} />
        <polygon points="5.3,19 10,13 14,14 11.5,15.5" fill={isActive ? '#f265ff' : '#ffffff'} />
        <circle cx="14" cy="14" r="2.2" fill="#121418" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" style={{ flexShrink: 0, display: 'block' }}>
      <polygon
        points="6,10 14,14 23,20 12,17"
        fill={isActive ? '#f265ff' : '#00d8ff'}
        stroke="#ffffff"
        stroke-width="0.9"
      />
      <polygon points="6,10 14,12 19,17 11,15" fill="#ffffff" />
    </svg>
  );
}

export function FplAppView({
  state,
  world,
  onMapRangeChange,
  onCommand,
  onOpenWptInfo,
  externalMenuOpen = false,
  onExternalMenuClose,
  externalProcOpen = false,
  onExternalProcClose,
  externalAddOpen = false,
  externalWptOptsOpen = false,
}: FplAppViewProps) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addInsertIdx, setAddInsertIdx] = useState<number | null>(null);
  const [addTab, setAddTab] = useState<'KEYPAD' | 'FIND'>('KEYPAD');
  const [findSubTab, setFindSubTab] = useState<'NEAREST' | 'RECENT' | 'FPL' | 'AIRPORTS' | 'VORS'>('NEAREST');
  const [recentIdents, setRecentIdents] = useState<string[]>([]);
  const [localProcOpen, setLocalProcOpen] = useState(false);
  const [localFplMenuOpen, setLocalFplMenuOpen] = useState(false);
  const [fplMenuSubPage, setFplMenuSubPage] = useState<'MAIN' | 'CATALOG' | 'VNAV_DEFAULTS' | 'PARALLEL'>('MAIN');
  const [vnavTargetFpa, setVnavTargetFpa] = useState<number>(-3.0);
  const [vnavDestDescent, setVnavDestDescent] = useState<boolean>(true);
  const [vnavAfeFt, setVnavAfeFt] = useState<number>(1000);
  const [parallelDir, setParallelDir] = useState<'L' | 'R'>('R');
  const [parallelDistNm, setParallelDistNm] = useState<number>(2.0);
  const [parallelActive, setParallelActive] = useState<boolean>(false);
  const [fplCatalog, setFplCatalog] = useState<
    Array<{ id: string; name: string; waypoints: FplWaypointInput[]; savedAtMs: number }>
  >(() => {
    try {
      const raw = window.localStorage?.getItem('axis_fpl_catalog_v1');
      return raw ? (JSON.parse(raw) as Array<{ id: string; name: string; waypoints: FplWaypointInput[]; savedAtMs: number }>) : [];
    } catch {
      return [];
    }
  });
  const saveCatalogList = (
    next: Array<{ id: string; name: string; waypoints: FplWaypointInput[]; savedAtMs: number }>
  ) => {
    setFplCatalog(next);
    try {
      window.localStorage?.setItem('axis_fpl_catalog_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };
  const [procSubView, setProcSubView] = useState<'LANDING' | 'PICK'>('LANDING');
  const [insetType, setInsetType] = useState<'Map' | 'VSD' | 'None'>('Map');
  const [fplDataField, setFplDataField] = useState<'CUM' | 'ETE' | 'FUEL'>('CUM');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [wptOptsUid, setWptOptsUid] = useState<string | null>(null);
  const [procTab, setProcTab] = useState<'APPROACH' | 'DEPARTURE' | 'ARRIVAL'>('APPROACH');
  const [procApproachKind, setProcApproachKind] = useState<'RNAV_LPV' | 'VISUAL'>('RNAV_LPV');
  const [wtProcCatalog, setWtProcCatalog] = useState<WtProcedureCatalog | null>(null);
  const [wtProcLoading, setWtProcLoading] = useState(false);
  const [selectedWtProcIdx, setSelectedWtProcIdx] = useState<number | null>(null);
  const [selectedWtTransIdx, setSelectedWtTransIdx] = useState<number>(-1);

  const procModalOpen = localProcOpen || externalProcOpen;
  const fplMenuOpen = localFplMenuOpen || externalMenuOpen;
  const isAddModalVisible = addModalOpen || externalAddOpen;
  const closeProcModal = () => {
    setLocalProcOpen(false);
    setProcSubView('LANDING');
    onExternalProcClose?.();
  };
  const closeFplMenu = () => {
    setLocalFplMenuOpen(false);
    setFplMenuSubPage('MAIN');
    onExternalMenuClose?.();
  };
  const closeAddModal = () => {
    setAddModalOpen(false);
    setAddInsertIdx(null);
    setAddTab('KEYPAD');
  };

  const fpl = state.flightPlan;
  const t = state.telemetry;
  const wtActive = Boolean(state.wtSync?.active);
  const searchResults = useNavSearch(world.httpBase, searchQuery, t.latDeg, t.lonDeg);

  // Active waypoint for <IDENT> Options modal
  const activeWptOpts =
    (wptOptsUid ? fpl.waypoints.find((w) => w.uid === wptOptsUid) : null) ??
    (externalWptOptsOpen ? fpl.waypoints[0] ?? null : null);
  const activeWptOptsIdx = activeWptOpts
    ? fpl.waypoints.findIndex((w) => w.uid === activeWptOpts.uid)
    : -1;

  // FastFind top predictive match (exact server search if typed, else nearest airport)
  const localAirportMatches: SearchResultItem[] = world.navdata.airports
    .filter((a) => a.type !== 'heliport')
    .filter(
      (a) =>
        searchQuery.length === 0 ||
        a.ident.toUpperCase().includes(searchQuery) ||
        a.name.toUpperCase().includes(searchQuery)
    )
    .slice(0, 12)
    .map((a) => ({
      ident: a.ident,
      name: a.name,
      kind: 'AIRPORT' as const,
      lat: a.lat,
      lon: a.lon,
      elevFt: a.elevFt,
      distanceNm: a.distanceNm ?? 0,
      bearingDeg: a.bearingDeg ?? 0,
      airport: a,
    }));

  const localVorMatches: SearchResultItem[] = world.navdata.navaids
    .filter(
      (n) =>
        searchQuery.length === 0 ||
        n.ident.toUpperCase().includes(searchQuery) ||
        n.name.toUpperCase().includes(searchQuery)
    )
    .slice(0, 12)
    .map((n) => ({
      ident: n.ident,
      name: n.name,
      kind: 'NAVAID' as const,
      lat: n.lat,
      lon: n.lon,
      distanceNm: n.distanceNm ?? 0,
      bearingDeg: n.bearingDeg ?? 0,
      navaid: n,
    }));

  const localUserMatches: SearchResultItem[] = (() => {
    try {
      const raw = window.localStorage?.getItem('axis_user_wpts_v1');
      if (!raw) return [];
      const arr = JSON.parse(raw) as Array<{ ident: string; name: string; lat: number; lon: number; elevFt?: number }>;
      const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
      return arr
        .filter(
          (u) =>
            searchQuery.length === 0 ||
            u.ident.toUpperCase().includes(searchQuery) ||
            u.name.toUpperCase().includes(searchQuery)
        )
        .slice(0, 8)
        .map((u) => {
          const dN = (u.lat - t.latDeg) * 60;
          const dE = (u.lon - t.lonDeg) * 60 * cosLat;
          return {
            ident: u.ident,
            name: u.name,
            kind: 'USER' as const,
            lat: u.lat,
            lon: u.lon,
            elevFt: u.elevFt,
            distanceNm: Math.hypot(dN, dE),
            bearingDeg: ((Math.round((Math.atan2(dE, dN) * 180) / Math.PI) % 360) + 360) % 360 || 360,
          };
        });
    } catch {
      return [];
    }
  })();

  const localFixMatches: SearchResultItem[] =
    searchQuery.length > 0
      ? (world.navdata.fixes ?? [])
          .filter((fx) => fx.ident.toUpperCase().startsWith(searchQuery))
          .slice(0, 8)
          .map((fx) => {
            const dN = (fx.lat - t.latDeg) * 60;
            const dE = (fx.lon - t.lonDeg) * 60 * Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
            return {
              ident: fx.ident,
              name: `${fx.ident} Intersection`,
              kind: 'FIX' as const,
              lat: fx.lat,
              lon: fx.lon,
              distanceNm: Number(Math.hypot(dN, dE).toFixed(1)),
              bearingDeg: ((Math.round((Math.atan2(dE, dN) * 180) / Math.PI) % 360) + 360) % 360 || 360,
            };
          })
      : [];

  const activeCandidates: SearchResultItem[] =
    searchQuery.length > 0
      ? [
          ...localUserMatches,
          ...(searchResults.length > 0 ? searchResults : [...localAirportMatches, ...localVorMatches]),
          ...localFixMatches,
        ]
      : [...localUserMatches, ...localAirportMatches];

  const fastFindMatch: SearchResultItem | null =
    searchQuery.length > 0 ? activeCandidates[0] ?? null : null;

  const commitAddWaypoint = (item: {
    ident: string;
    name: string;
    kind: 'AIRPORT' | 'NAVAID' | 'FIX' | 'RWY' | 'USER';
    lat: number;
    lon: number;
    elevFt?: number;
  }) => {
    const wpInput: FplWaypointInput = {
      ident: item.ident,
      name: item.name,
      kind: item.kind,
      lat: item.lat,
      lon: item.lon,
      elevFt: item.elevFt,
    };
    if (addInsertIdx !== null) {
      onCommand({ type: 'FPL_INSERT_WAYPOINT', index: addInsertIdx, waypoint: wpInput });
    } else {
      onCommand({ type: 'FPL_APPEND_WAYPOINT', waypoint: wpInput });
    }
    setRecentIdents((prev) => [item.ident, ...prev.filter((id) => id !== item.ident)].slice(0, 8));
    closeAddModal();
  };

  // Physical keyboard support while Add Waypoint keypad modal is open
  useEffect(() => {
    if (!isAddModalVisible || addTab !== 'KEYPAD') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAddModal();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setSearchQuery((q) => q.slice(0, -1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (fastFindMatch) {
          commitAddWaypoint(fastFindMatch);
        } else if (searchQuery.trim().length >= 2) {
          commitAddWaypoint({
            ident: searchQuery.trim().toUpperCase(),
            name: searchQuery.trim().toUpperCase(),
            kind: 'FIX',
            lat: t.latDeg,
            lon: t.lonDeg,
          });
        }
      } else if (/^[a-zA-Z0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setSearchQuery((q) => (q.length < 7 ? q + e.key.toUpperCase() : q));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAddModalVisible, addTab, fastFindMatch, addInsertIdx]);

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

  const originIdent = fpl.waypoints.length > 1 ? fpl.waypoints[0].ident : '----';
  // Resolve actual destination airport even when WT replaces dest airport with RWxx + missed-approach HOLD!
  const destIdent = (() => {
    // 1. Prefer a distinct destination AIRPORT after index 0
    for (let i = fpl.waypoints.length - 1; i >= 1; i--) {
      const w = fpl.waypoints[i];
      if (w.kind === 'AIRPORT' && !/^(HOLD|DISCON|MANSEQ)$/i.test(w.ident)) return w.ident;
    }
    // 2. If an approach is loaded (e.g. "KPAE RNAVGPS Y 16R LPV"), extract its leading ICAO code!
    if (fpl.activeProcedureName) {
      const m = fpl.activeProcedureName.trim().match(/^([A-Z0-9]{3,4})\s+/i);
      if (m && m[1].toUpperCase() !== originIdent.toUpperCase()) return m[1].toUpperCase();
    }
    // 3. Fallback to any airport or non-synthetic waypoint
    for (let i = fpl.waypoints.length - 1; i >= 0; i--) {
      const w = fpl.waypoints[i];
      if (w.kind === 'AIRPORT' && !/^(HOLD|DISCON|MANSEQ)$/i.test(w.ident)) return w.ident;
    }
    for (let i = fpl.waypoints.length - 1; i >= 0; i--) {
      const w = fpl.waypoints[i];
      if (!/^(HOLD|DISCON|MANSEQ|INTRCPT)$/i.test(w.ident)) return w.ident;
    }
    return fpl.waypoints.length > 0 ? fpl.waypoints[fpl.waypoints.length - 1].ident : '----';
  })();
  // Index of first approach waypoint so the "Approach – KPAE" divider renders right before the approach, not above Departure!
  const firstApproachIdx = (() => {
    if (!fpl.activeProcedureName) return -1;
    const roleIdx = fpl.waypoints.findIndex(
      (w, idx) =>
        idx > 0 &&
        (w.legRole === 'IAF' ||
          w.legRole === 'IF' ||
          w.legRole === 'FAF' ||
          w.legRole === 'MAP' ||
          w.kind === 'RWY')
    );
    return roleIdx >= 0 ? roleIdx : -1;
  })();
  const hasVnavConstraints =
    fpl.nav.nextConstraintAltFt !== null || fpl.waypoints.some((w) => w.altitudeConstraintFt !== null);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0px', flex: 1, minHeight: 0, background: '#000000' }}>
      {/* Top Split Inset: Live Moving Map or Live VSD (Exact 076_app_fpl__menu__inset_type.png: None | Map | VSD!) */}
      {insetType === 'Map' && (
        <MovingMap
          state={state}
          world={world}
          onCommand={onCommand}
          onRangeChange={onMapRangeChange}
          initialRangeNm={8.0}
          compact
          compactHeight="258px"
        />
      )}
      {insetType === 'VSD' && <FplVsdInset state={state} world={world} />}

      {/* Active Parallel Track Offset Banner (Exact 079_app_fpl__menu__scroll_p2.png!) */}
      {parallelActive && (
        <div
          class="axis-card"
          style={{
            margin: '6px 10px 0',
            padding: '5px 10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '12.5px',
            fontWeight: 600,
            borderColor: '#00e5ff',
          }}
        >
          <span style={{ color: '#00ffff' }}>
            PARALLEL TRACK · {parallelDir === 'L' ? 'LEFT' : 'RIGHT'} {parallelDistNm.toFixed(1)}NM
          </span>
          <button
            type="button"
            class="axis-pill-btn"
            style={{ padding: '3px 9px', fontSize: '11.5px' }}
            onClick={() => setParallelActive(false)}
          >
            Cancel
          </button>
        </div>
      )}

      {/* Exact 07_fpl.png / Procedures__...png Column Header (Responsive, ZERO horizontal overflow!) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '16px minmax(0, 2.35fr) minmax(66px, 0.90fr) minmax(74px, 0.96fr) minmax(62px, 0.82fr)',
          gap: '6px',
          fontSize: '14.5px',
          fontWeight: 500,
          color: '#cfd4dc',
          padding: '8px 10px 6px 4px',
          borderBottom: '1.5px solid #484c54',
          flexShrink: 0,
        }}
      >
        <span />
        <span style={{ color: '#e2e6ed', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {originIdent} / {destIdent}
        </span>
        <span style={{ textAlign: 'center' }}>ALT</span>
        <span style={{ textAlign: 'center' }}>DTK / DIS</span>
        <span style={{ textAlign: 'right' }}>
          {fplDataField === 'CUM' ? 'DIS (CUM)' : fplDataField === 'ETE' ? 'ETE (CUM)' : 'FUEL REM'}
        </span>
      </div>

      {/* Active Hold Banner with 1-tap Exit Hold */}
      {fpl.hold && (
        <div
          class="axis-card active"
          style={{
            margin: '6px 10px 0',
            padding: '6px 10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '13px',
            fontWeight: 600,
            borderColor: '#f265ff',
          }}
        >
          <span style={{ color: '#ff8cff' }}>
            {fpl.hold.ident.toUpperCase() === 'HOLD' ? 'HOLD' : `HOLD ${fpl.hold.ident}`} · {fpl.hold.turnDirection}{' '}
            {String(Math.round(fpl.hold.inboundCourseDeg)).padStart(3, '0')}° ({fpl.hold.entryType})
          </span>
          <button
            type="button"
            class="axis-pill-btn selected"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            onClick={() => onCommand({ type: 'FPL_EXIT_HOLD' })}
          >
            Exit Hold
          </button>
        </div>
      )}

      {/* Active Procedure Header Pill when no explicit approach leg index was found */}
      {fpl.activeProcedureName && firstApproachIdx < 0 && (
        <div
          style={{
            margin: '8px 10px 0',
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'linear-gradient(180deg, #27292e 0%, #16181c 100%)',
            border: '1px solid #353940',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '18px',
            fontWeight: 500,
          }}
        >
          <span>
            Approach – <span style={{ color: 'var(--axis-cyan)' }}>{destIdent}</span>
          </span>
          <span style={{ color: 'var(--axis-cyan)' }}>{fpl.activeProcedureName}</span>
        </div>
      )}

      {/* Scrollable Waypoint List (Exact 07_fpl.png + Garmin Left Magenta Active-Leg Bracket + ZERO horizontal scroll!) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '10px 10px 12px 4px',
        }}
      >
        {fpl.waypoints.map((wp, idx) => {
          const isActive = idx === fpl.activeLegIndex;
          const isFromLeg = !fpl.isDirectTo && fpl.activeLegIndex > 0 && idx === fpl.activeLegIndex - 1;
          const isDirectToTarget = isActive && (fpl.isDirectTo || fpl.activeLegIndex === 0);
          const isLinkedActiveTo = isActive && !fpl.isDirectTo && fpl.activeLegIndex > 0;
          const isFocused = selectedUid ? selectedUid === wp.uid : idx === 0;
          const showLegNumbers = idx > 0 || fpl.waypoints.length > 1;
          const showApproachHeaderBefore = fpl.activeProcedureName && idx === firstApproachIdx;
          return (
            <div key={wp.uid} style={{ display: 'contents' }}>
            {showApproachHeaderBefore && (
              <div
                style={{
                  margin: '2px 0 0 6px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  background: 'linear-gradient(180deg, #27292e 0%, #16181c 100%)',
                  border: '1px solid #353940',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '15px',
                  fontWeight: 500,
                }}
              >
                <span>
                  Approach – <span style={{ color: 'var(--axis-cyan)' }}>{destIdent}</span>
                </span>
                <span style={{ color: 'var(--axis-cyan)' }}>{fpl.activeProcedureName}</span>
              </div>
            )}
            <div
              key={wp.uid}
              style={{
                display: 'grid',
                gridTemplateColumns: '16px minmax(0, 2.35fr) minmax(66px, 0.90fr) minmax(74px, 0.96fr) minmax(62px, 0.82fr)',
                gap: '6px',
                alignItems: 'center',
              }}
            >
              {/* Col 0: Garmin Active-Leg Magenta Connector Line along Left Rail */}
              <div style={{ position: 'relative', width: '16px', height: '70px', overflow: 'visible' }}>
                {isFromLeg && (
                  <>
                    {/* Horizontal stub from FROM waypoint left edge out to rail */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '5px',
                        top: '33.5px',
                        width: '17px',
                        height: '3px',
                        background: '#f265ff',
                      }}
                    />
                    {/* Vertical magenta line bridging straight down through the 12px row gap into TO waypoint */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '5px',
                        top: '33.5px',
                        width: '3px',
                        height: '49px',
                        background: '#f265ff',
                      }}
                    />
                  </>
                )}
                {isLinkedActiveTo && (
                  <>
                    {/* Vertical magenta line entering from top down to TO waypoint center */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '5px',
                        top: '0px',
                        width: '3px',
                        height: '36.5px',
                        background: '#f265ff',
                      }}
                    />
                    {/* Horizontal arrow shaft + crisp magenta arrowhead pointing right into active TO waypoint */}
                    <svg
                      width="22"
                      height="16"
                      viewBox="0 0 22 16"
                      style={{ position: 'absolute', left: '5px', top: '27px', overflow: 'visible', pointerEvents: 'none' }}
                    >
                      <line x1="0" y1="8" x2="13" y2="8" stroke="#f265ff" stroke-width="3" />
                      <polygon points="10,2 19,8 10,14" fill="#f265ff" />
                    </svg>
                  </>
                )}
                {isDirectToTarget && (
                  <svg
                    width="22"
                    height="16"
                    viewBox="0 0 22 16"
                    style={{ position: 'absolute', left: '3px', top: '27px', overflow: 'visible', pointerEvents: 'none' }}
                  >
                    <line x1="0" y1="8" x2="14" y2="8" stroke="#f265ff" stroke-width="3" />
                    <polygon points="11,2 20,8 11,14" fill="#f265ff" />
                  </svg>
                )}
              </div>

              {/* Col 1: Exact Responsive Trainer Waypoint Pill Button */}
              <button
                type="button"
                style={{
                  width: '100%',
                  minWidth: 0,
                  minHeight: '70px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  background: 'linear-gradient(180deg, #282b30 0%, #16181c 100%)',
                  border: isFocused
                    ? '2px solid #00ffff'
                    : isActive
                      ? '2px solid #f265ff'
                      : '1px solid #353940',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  color: '#ffffff',
                  fontFamily: 'var(--axis-font)',
                }}
                onClick={() => {
                  setSelectedUid(wp.uid);
                  setWptOptsUid(wp.uid);
                }}
              >
                <WaypointSymbolIcon kind={wp.kind} isOrigin={idx === 0} isActive={isActive} size={28} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px' }}>
                    <span
                      style={{
                        fontSize: '22px',
                        fontWeight: 500,
                        lineHeight: 1.05,
                        color: isActive ? '#ff75ff' : '#ffffff',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {wp.ident}
                    </span>
                    {wp.legRole !== 'ENROUTE' && (
                      <span style={{ fontSize: '14px', color: '#aeb4be', textTransform: 'lowercase', flexShrink: 0 }}>
                        {wp.legRole}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: '14.5px',
                      color: '#cfd4dc',
                      lineHeight: 1.15,
                      marginTop: '2px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {wp.name}
                  </div>
                </div>
              </button>

              {/* Col 2: Standalone Floating ALT Button Pill (exact Procedures__GUID-9AB7F172; clean empty slot when unset like 07_fpl.png!) */}
              <button
                type="button"
                style={{
                  width: '100%',
                  minWidth: 0,
                  height: '70px',
                  borderRadius: '10px',
                  background:
                    wp.altitudeConstraintFt !== null
                      ? 'linear-gradient(180deg, #282b30 0%, #16181c 100%)'
                      : 'transparent',
                  border: wp.altitudeConstraintFt !== null ? '1px solid #353940' : '1px solid transparent',
                  color: wp.altitudeConstraintFt !== null ? (isActive ? '#f265ff' : '#00ffff') : 'transparent',
                  fontSize: '19px',
                  fontWeight: 500,
                  fontFamily: 'var(--axis-font)',
                  textDecoration: wp.altitudeConstraintFt !== null ? 'underline' : 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                onClick={() => {
                  const cur = wp.altitudeConstraintFt;
                  const next =
                    cur === null
                      ? Math.max(1500, Math.round((t.indicatedAltFt + 1000) / 500) * 500)
                      : cur >= 1000
                        ? cur - 500
                        : null;
                  onCommand({ type: 'FPL_SET_ALT_CONSTRAINT', uid: wp.uid, altitudeFt: next });
                }}
                title="Tap to set or adjust VNAV altitude constraint"
              >
                {wp.altitudeConstraintFt !== null ? (
                  <span>
                    {wp.altitudeConstraintFt}
                    <span style={{ fontSize: '12px' }}>FT</span>
                  </span>
                ) : (
                  ''
                )}
              </button>

              {/* Col 3: Plain Floating DTK / DIS Text (NO card wrapper — exact 07_fpl.png!) */}
              <div
                style={{
                  textAlign: 'center',
                  lineHeight: 1.15,
                  color: isActive ? '#ff75ff' : '#ffffff',
                  minWidth: 0,
                }}
              >
                {showLegNumbers && wp.dtkDeg !== null ? (
                  <>
                    <div style={{ fontSize: '19px', fontWeight: 500 }}>
                      {String(wp.dtkDeg).padStart(3, '0')}°
                    </div>
                    <div style={{ fontSize: '17px', fontWeight: 500, color: isActive ? '#ff75ff' : '#e6eaf0' }}>
                      {wp.legDistNm !== null ? (
                        <>
                          {wp.legDistNm.toFixed(1)}
                          <span style={{ fontSize: '12px' }}>NM</span>
                        </>
                      ) : (
                        ''
                      )}
                    </div>
                  </>
                ) : null}
              </div>

              {/* Col 4: Configurable Flight Plan Data Field (DIS (CUM) | ETE (CUM) | FUEL REM) */}
              {(() => {
                const showCol4 = showLegNumbers && wp.cumDistNm !== null && (idx > 0 || wp.cumDistNm > 0);
                if (!showCol4 || wp.cumDistNm === null) {
                  return <div style={{ textAlign: 'right', minWidth: 0 }} />;
                }
                const estGs = Math.max(t.groundSpeedKt, 95);
                const cumHours = wp.cumDistNm / estGs;
                const totalMin = Math.round(cumHours * 60);
                const eteStr =
                  totalMin >= 60
                    ? `${Math.floor(totalMin / 60)}+${String(totalMin % 60).padStart(2, '0')}`
                    : `${String(totalMin).padStart(2, '0')}m`;
                const totalFuel = t.engine.fuelLeftGal + t.engine.fuelRightGal;
                const estBurn = Math.max(t.engine.fuelFlowGph, 8.5);
                const fuelRem = totalFuel - cumHours * estBurn;
                const col4Color =
                  fplDataField === 'FUEL' && fuelRem < 8
                    ? '#ffd400'
                    : isActive
                      ? '#ff75ff'
                      : '#ffffff';
                return (
                  <div
                    style={{
                      textAlign: 'right',
                      fontSize: '19px',
                      fontWeight: 500,
                      color: col4Color,
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    {fplDataField === 'CUM' ? (
                      <>
                        {wp.cumDistNm >= 100 ? Math.round(wp.cumDistNm) : wp.cumDistNm.toFixed(1)}
                        <span style={{ fontSize: '12px' }}>NM</span>
                      </>
                    ) : fplDataField === 'ETE' ? (
                      eteStr
                    ) : (
                      <>
                        {Math.max(0, fuelRem).toFixed(1)}
                        <span style={{ fontSize: '11px' }}>GAL</span>
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
            </div>
          );
        })}

        {/* Exact 07_fpl.png Measured "+ Add Waypoint" Button (W=337px, H=66px, aligned with waypoint pills!) */}
        <button
          type="button"
          style={{
            marginLeft: '22px',
            width: 'min(337px, calc(100% - 28px))',
            height: '66px',
            minHeight: '66px',
            borderRadius: '10px',
            background: 'linear-gradient(180deg, #2a2c31 0%, #17191d 100%)',
            border: '1px solid #353940',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            padding: '0 20px',
            color: '#ffffff',
            fontSize: '22px',
            fontWeight: 500,
            fontFamily: 'var(--axis-font)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
          onClick={() => {
            setAddInsertIdx(null);
            setAddTab('KEYPAD');
            setSearchQuery('');
            setAddModalOpen(true);
          }}
        >
          <svg width="26" height="26" viewBox="0 0 26 26" style={{ flexShrink: 0, display: 'block' }}>
            <circle cx="13" cy="13" r="11.5" fill="#ffffff" />
            <path d="M13 7.2 V18.8 M7.2 13 H18.8" stroke="#181a1f" stroke-width="2.8" stroke-linecap="round" />
          </svg>
          <span>Add Waypoint</span>
        </button>
      </div>

      {/* Exact Procedures__...png Bottom VNAV Status Footer (shown only when VNAV altitude constraints exist!) */}
      {hasVnavConstraints && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderTop: '1.5px solid #484c54',
            padding: '6px 10px 4px',
            fontSize: '14px',
            color: '#cfd4dc',
            flexShrink: 0,
          }}
        >
          <span>
            TOD <strong style={{ color: '#ffffff' }}>{fpl.nav.todDistNm !== null ? `${fpl.nav.todDistNm.toFixed(1)}NM` : '--:--'}</strong>
          </span>
          <span>
            VSR <strong style={{ color: '#ffffff' }}>{fpl.nav.vsrFpm !== null ? `${fpl.nav.vsrFpm}FPM` : '----FPM'}</strong>
          </span>
          <span>
            VERT DEV{' '}
            <strong style={{ color: '#ffffff' }}>
              {fpl.nav.vertDevFt !== null && Math.abs(fpl.nav.vertDevFt) < 99999
                ? `${Math.round(fpl.nav.vertDevFt)}FT`
                : '----FT'}
            </strong>
          </span>
          <span>
            FPA <strong style={{ color: '#ffffff' }}>{fpl.nav.fpaDeg.toFixed(2)}°</strong>
          </span>
        </div>
      )}

      {/* Exact Garmin AXIS "<IDENT> Options" Modal (Procedures__GUID-9CB0B247...png, W=382px, right-pane anchored!) */}
      {activeWptOpts && (
        <div class="axis-right-modal-backdrop" onClick={() => setWptOptsUid(null)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '382px', maxHeight: '596px', display: 'flex', flexDirection: 'column', padding: '12px 14px 14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setWptOptsUid(null)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">{activeWptOpts.ident} Options</span>
              <span style={{ width: '26px' }} />
            </div>

            <div class="axis-menu-stack" style={{ overflowY: 'auto', flex: 1 }}>
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    onCommand({ type: 'FPL_DIRECT_TO', waypoint: activeWptOpts });
                    setWptOptsUid(null);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 28 28">
                      <text x="5" y="20" fill="#ffffff" font-size="18" font-weight="700" font-family="sans-serif">D</text>
                      <path d="M3 14 H23 M18 9 L24 14 L18 19" fill="none" stroke="#f265ff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                    <span>Direct To</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    if (activeWptOptsIdx >= 0) onCommand({ type: 'FPL_ACTIVATE_LEG', index: activeWptOptsIdx });
                    setWptOptsUid(null);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 28 28">
                      <path d="M21 7 H9 V20 H22 M17 15 L23 20 L17 25" fill="none" stroke="#f265ff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                    <span>Activate Leg</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    onOpenWptInfo?.(activeWptOpts.ident);
                    setWptOptsUid(null);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <circle cx="11" cy="11" r="6" fill="none" stroke="#ffffff" stroke-width="2" />
                      <path d="M11 2v3M11 17v3M2 11h3M17 11h3" stroke="#ffffff" stroke-width="2" />
                      <circle cx="17.5" cy="17.5" r="4.5" fill="#1e88e5" />
                      <text x="17.5" y="20" text-anchor="middle" fill="#ffffff" font-size="8.5" font-weight="700">i</text>
                    </svg>
                    <span>Waypoint Info</span>
                  </span>
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row focused"
                  onClick={() => {
                    setWptOptsUid(null);
                    setProcSubView('LANDING');
                    setLocalProcOpen(true);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <path d="M6 19 L11 7 C12.5 5 18 5 18 9.5 C18 13.5 14 14 10 14" fill="none" stroke="#f265ff" stroke-width="2.4" stroke-linecap="round" />
                      <polygon points="5,20 8.5,14 11,17.5" fill="#ffffff" />
                    </svg>
                    <span>Load Procedure</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    setWptOptsUid(null);
                    setProcTab('APPROACH');
                    setProcSubView('PICK');
                    setLocalProcOpen(true);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <path d="M8 4 L4 20 H20 L16 4 Z" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round" />
                      <path d="M12 6 V9 M12 12 V15 M12 17.5 V19" stroke="#ffffff" stroke-width="1.8" />
                    </svg>
                    <span>Select Runway</span>
                  </span>
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    setAddInsertIdx(Math.max(0, activeWptOptsIdx));
                    setWptOptsUid(null);
                    setAddTab('KEYPAD');
                    setSearchQuery('');
                    setAddModalOpen(true);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <path d="M12 4 L5 12 H9.5 V20 H14.5 V12 H19 Z" fill="#ffffff" />
                    </svg>
                    <span>Insert Before</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    setAddInsertIdx(activeWptOptsIdx + 1);
                    setWptOptsUid(null);
                    setAddTab('KEYPAD');
                    setSearchQuery('');
                    setAddModalOpen(true);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <path d="M12 20 L5 12 H9.5 V4 H14.5 V12 H19 Z" fill="#ffffff" />
                    </svg>
                    <span>Insert After</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    onCommand({ type: 'FPL_DELETE_WAYPOINT', uid: activeWptOpts.uid });
                    setWptOptsUid(null);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="9.5" fill="#ffffff" />
                      <path d="M8.5 8.5 L15.5 15.5 M15.5 8.5 L8.5 15.5" stroke="#181a1f" stroke-width="2.5" stroke-linecap="round" />
                    </svg>
                    <span>Remove Waypoint</span>
                  </span>
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    onCommand({
                      type: 'FPL_SET_HOLD',
                      uid: activeWptOpts.uid,
                      inboundCourseDeg: activeWptOpts.dtkDeg ?? fpl.nav.dtkDeg ?? 360,
                      turnDirection: 'R',
                      legDistNm: 4.0,
                    });
                    setWptOptsUid(null);
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" viewBox="0 0 24 24">
                      <rect x="4" y="7" width="16" height="10" rx="5" fill="none" stroke="#f265ff" stroke-width="2.2" />
                      <polygon points="15,4.5 19,7 15,9.5" fill="#f265ff" />
                    </svg>
                    <span>Hold at Waypoint (R)</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    onCommand({ type: 'FPL_TOGGLE_OBS' });
                    setWptOptsUid(null);
                  }}
                >
                  <span>OBS Mode</span>
                  <span class={`axis-toggle-pill ${fpl.obsActive ? 'on' : ''}`} />
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    onCommand({ type: 'FPL_TOGGLE_SUSP' });
                    setWptOptsUid(null);
                  }}
                >
                  <span>Suspend Sequencing</span>
                  <span class={`axis-toggle-pill ${fpl.suspended ? 'on' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Exact Garmin AXIS "Add Waypoint" Right-Pane Touchscreen Alphanumeric Keypad + FastFind + Find Submenu */}
      {isAddModalVisible && (
        <div class="axis-right-modal-backdrop top-aligned" onClick={closeAddModal}>
          <div
            class="axis-trainer-modal"
            style={{
              width: '508px',
              minHeight: '554px',
              display: 'flex',
              flexDirection: 'column',
              padding: '10px 12px 12px',
              gap: '8px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
              <button
                type="button"
                class="axis-modal-back-btn"
                onClick={() => {
                  if (addTab === 'FIND') setAddTab('KEYPAD');
                  else closeAddModal();
                }}
              >
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">
                {addTab === 'FIND'
                  ? 'Find Waypoint'
                  : addInsertIdx !== null
                    ? 'Insert Waypoint'
                    : 'Add Waypoint'}
              </span>
              <span style={{ width: '34px' }} />
            </div>

            {addTab === 'KEYPAD' ? (
              <>
                {/* Top Garmin Identifier Readout Bar (Cyan typed text + muted FastFind ghost suffix + ⌫ Backspace) */}
                <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }}>
                  <div
                    style={{
                      flex: 1,
                      height: '52px',
                      background: '#000000',
                      border: '2px solid #00ffff',
                      borderRadius: '8px',
                      padding: '0 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        fontSize: '30px',
                        fontWeight: 600,
                        letterSpacing: '0.08em',
                        fontFamily: 'var(--axis-font)',
                      }}
                    >
                      <span style={{ color: '#00ffff' }}>{searchQuery}</span>
                      <span
                        style={{
                          display: 'inline-block',
                          width: '14px',
                          height: '28px',
                          background: 'rgba(0, 255, 255, 0.85)',
                          marginLeft: '2px',
                          borderRadius: '2px',
                        }}
                      />
                      {fastFindMatch &&
                        searchQuery.length > 0 &&
                        fastFindMatch.ident.toUpperCase().startsWith(searchQuery) && (
                          <span style={{ color: '#5c6674', marginLeft: '1px' }}>
                            {fastFindMatch.ident.slice(searchQuery.length)}
                          </span>
                        )}
                      {searchQuery.length === 0 && (
                        <span style={{ color: '#56606e', fontSize: '18px', letterSpacing: '0.02em', marginLeft: '10px', fontWeight: 500 }}>
                          Enter Identifier
                        </span>
                      )}
                    </div>
                    {fastFindMatch && (
                      <span style={{ fontSize: '13.5px', color: '#cfd4dc', whiteSpace: 'nowrap', marginLeft: '8px' }}>
                        {fastFindMatch.distanceNm.toFixed(1)}NM
                      </span>
                    )}
                  </div>

                  {/* Garmin ⌫ Backspace Key (matches 05_com_tune.png!) */}
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{
                      width: '66px',
                      height: '52px',
                      padding: 0,
                      borderRadius: '8px',
                      background: 'linear-gradient(180deg, #2d3037 0%, #17191e 100%)',
                    }}
                    onClick={() => setSearchQuery((q) => q.slice(0, -1))}
                    title="Backspace"
                  >
                    <svg width="38" height="24" viewBox="0 0 38 24">
                      <path
                        d="M13 3 H34 C35.5 3 36.5 4 36.5 5.5 V18.5 C36.5 20 35.5 21 34 21 H13 L3 12 Z"
                        fill="#ffffff"
                      />
                      <path d="M18 8 L28 16 M28 8 L18 16" stroke="#181a1f" stroke-width="2.6" stroke-linecap="round" />
                    </svg>
                  </button>
                </div>

                {/* Garmin FastFind Live Prediction Strip (1-tap accept!) */}
                <button
                  type="button"
                  disabled={!fastFindMatch}
                  style={{
                    width: '100%',
                    height: '58px',
                    borderRadius: '9px',
                    padding: '6px 12px',
                    background: fastFindMatch
                      ? 'linear-gradient(180deg, #252b34 0%, #15181e 100%)'
                      : 'rgba(18, 20, 24, 0.7)',
                    border: fastFindMatch ? '1.6px solid #00ffff' : '1px solid #2b2f38',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    cursor: fastFindMatch ? 'pointer' : 'default',
                    textAlign: 'left',
                    color: '#ffffff',
                    fontFamily: 'var(--axis-font)',
                  }}
                  onClick={() => {
                    if (fastFindMatch) commitAddWaypoint(fastFindMatch);
                  }}
                >
                  {fastFindMatch ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <WaypointSymbolIcon kind={fastFindMatch.kind} size={26} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                            <span style={{ fontSize: '20px', fontWeight: 600, color: '#00ffff' }}>
                              {fastFindMatch.ident}
                            </span>
                            <span style={{ fontSize: '12px', color: '#8f98a6', fontWeight: 500 }}>FastFind</span>
                          </div>
                          <div
                            style={{
                              fontSize: '14px',
                              color: '#d4d9e1',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {fastFindMatch.name}
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', fontSize: '14px', color: '#cfd4dc', flexShrink: 0, lineHeight: 1.15 }}>
                        <div style={{ color: '#00ffff', fontWeight: 600 }}>{fastFindMatch.distanceNm.toFixed(1)}NM</div>
                        <div>{String(Math.round(fastFindMatch.bearingDeg)).padStart(3, '0')}°</div>
                      </div>
                    </>
                  ) : (
                    <span style={{ fontSize: '15px', color: '#788290', margin: '0 auto' }}>
                      FastFind — Type an identifier or tap Find
                    </span>
                  )}
                </button>

                {/* Runner-up FastFind Quick Chips (when multiple matches exist) */}
                {searchQuery.length > 0 && activeCandidates.length > 1 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                    {activeCandidates.slice(1, 4).map((cand) => (
                      <button
                        key={`${cand.kind}_${cand.ident}_${cand.lat}`}
                        type="button"
                        class="axis-pill-btn"
                        style={{
                          padding: '5px 8px',
                          justifyContent: 'space-between',
                          fontSize: '14px',
                          background: 'linear-gradient(180deg, #242830 0%, #15171c 100%)',
                        }}
                        onClick={() => commitAddWaypoint(cand)}
                      >
                        <span style={{ color: '#00ffff', fontWeight: 600 }}>{cand.ident}</span>
                        <span style={{ color: '#aeb5c0', fontSize: '12px' }}>{cand.distanceNm.toFixed(0)}NM</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Exact Garmin AXIS Touchscreen Alphanumeric Keyboard (4 rows) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px' }}>
                  {[
                    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
                    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
                    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
                    ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
                  ].map((row, rIdx) => (
                    <div
                      key={rIdx}
                      style={{
                        display: 'flex',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      {row.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          style={{
                            width: '43px',
                            height: '48px',
                            borderRadius: '7px',
                            background: 'linear-gradient(180deg, #2d3037 0%, #17191e 100%)',
                            border: '1px solid #3c414b',
                            color: '#ffffff',
                            fontSize: '21px',
                            fontWeight: 500,
                            fontFamily: 'var(--axis-font)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          onClick={() => setSearchQuery((q) => (q.length < 7 ? q + ch : q))}
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>

                {/* Bottom Action Row: Find | Clear | Enter */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.25fr', gap: '10px', marginTop: 'auto', paddingTop: '6px' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{
                      height: '54px',
                      fontSize: '18px',
                      fontWeight: 500,
                      borderRadius: '9px',
                      background: 'linear-gradient(180deg, #2b2e35 0%, #17191e 100%)',
                    }}
                    onClick={() => setAddTab('FIND')}
                  >
                    <svg width="24" height="24" viewBox="0 0 24 24">
                      <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="#ffffff" stroke-width="2.2" />
                      <line x1="15.5" y1="15.5" x2="21" y2="21" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" />
                    </svg>
                    <span>Find</span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{
                      height: '54px',
                      fontSize: '18px',
                      fontWeight: 500,
                      borderRadius: '9px',
                      background: 'linear-gradient(180deg, #2b2e35 0%, #17191e 100%)',
                    }}
                    onClick={() => setSearchQuery('')}
                  >
                    <span>Clear</span>
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn cyan-outline"
                    disabled={!fastFindMatch && searchQuery.trim().length < 2}
                    style={{
                      height: '54px',
                      fontSize: '19px',
                      fontWeight: 500,
                      borderRadius: '9px',
                      color: '#ffffff',
                      opacity: fastFindMatch || searchQuery.trim().length >= 2 ? 1 : 0.45,
                      background: 'linear-gradient(180deg, #2a2f38 0%, #171a20 100%)',
                    }}
                    onClick={() => {
                      if (fastFindMatch) {
                        commitAddWaypoint(fastFindMatch);
                      } else if (searchQuery.trim().length >= 2) {
                        commitAddWaypoint({
                          ident: searchQuery.trim().toUpperCase(),
                          name: searchQuery.trim().toUpperCase(),
                          kind: 'FIX',
                          lat: t.latDeg,
                          lon: t.lonDeg,
                        });
                      }
                    }}
                  >
                    <span>Enter</span>
                  </button>
                </div>
              </>
            ) : (
              /* Garmin AXIS "Find Waypoint" Tabbed Submenu (Nearest | Recent | Flight Plan | Airports | VORs) */
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                <div class="axis-htab-row">
                  {(
                    [
                      ['NEAREST', 'Nearest'],
                      ['RECENT', 'Recent'],
                      ['FPL', 'Flight Plan'],
                      ['AIRPORTS', 'Airports'],
                      ['VORS', 'VORs'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      class={`axis-htab ${findSubTab === id ? 'active' : ''}`}
                      style={{ minHeight: '44px', fontSize: '15px' }}
                      onClick={() => setFindSubTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div
                  class="axis-folder-panel"
                  style={{
                    flex: 1,
                    minHeight: 0,
                    maxHeight: '420px',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '7px',
                  }}
                >
                  {(() => {
                    const list: SearchResultItem[] =
                      findSubTab === 'NEAREST' || findSubTab === 'AIRPORTS'
                        ? localAirportMatches
                        : findSubTab === 'VORS'
                          ? localVorMatches
                          : findSubTab === 'FPL'
                            ? fpl.waypoints.map((w) => ({
                                ident: w.ident,
                                name: w.name,
                                kind: w.kind === 'AIRPORT' ? 'AIRPORT' : 'NAVAID',
                                lat: w.lat,
                                lon: w.lon,
                                elevFt: w.elevFt,
                                distanceNm: w.legDistNm ?? 0,
                                bearingDeg: w.dtkDeg ?? 0,
                              }))
                            : recentIdents
                                .map((id) => localAirportMatches.find((a) => a.ident === id) ?? localVorMatches.find((v) => v.ident === id))
                                .filter((x): x is SearchResultItem => Boolean(x));

                    if (list.length === 0) {
                      return (
                        <div style={{ padding: '24px', textAlign: 'center', color: '#8f98a6', fontSize: '16px' }}>
                          No {findSubTab.toLowerCase()} waypoints available yet.
                        </div>
                      );
                    }
                    return list.map((item) => (
                      <button
                        key={`${item.kind}_${item.ident}_${item.lat}`}
                        type="button"
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          borderRadius: '9px',
                          background: 'linear-gradient(180deg, #272a30 0%, #16181c 100%)',
                          border: '1px solid #353940',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          color: '#ffffff',
                          fontFamily: 'var(--axis-font)',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                        onClick={() => commitAddWaypoint(item)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <WaypointSymbolIcon kind={item.kind} size={26} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '19px', fontWeight: 500, color: '#00ffff' }}>{item.ident}</div>
                            <div
                              style={{
                                fontSize: '13.5px',
                                color: '#cfd4dc',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.name}
                            </div>
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', fontSize: '14px', color: '#cfd4dc', flexShrink: 0 }}>
                          <div style={{ color: '#ffffff', fontWeight: 500 }}>{item.distanceNm.toFixed(1)}NM</div>
                          <div>{String(Math.round(item.bearingDeg)).padStart(3, '0')}°</div>
                        </div>
                      </button>
                    ));
                  })()}
                </div>
              </div>
            )}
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
              <button
                type="button"
                class="axis-modal-back-btn"
                onClick={() => (fplMenuSubPage !== 'MAIN' ? setFplMenuSubPage('MAIN') : closeFplMenu())}
              >
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">
                {fplMenuSubPage === 'CATALOG'
                  ? 'Flight Plan Catalog'
                  : fplMenuSubPage === 'VNAV_DEFAULTS'
                    ? 'VNAV Defaults'
                    : fplMenuSubPage === 'PARALLEL'
                      ? 'Parallel Track'
                      : 'Flight Plan Menu'}
              </span>
              <span style={{ width: '26px' }} />
            </div>

            {fplMenuSubPage === 'VNAV_DEFAULTS' ? (
              /* Exact 077_app_fpl__menu__vnav_defaults.png */
              <div class="axis-menu-stack" style={{ overflowY: 'auto', flex: 1 }}>
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row focused"
                    onClick={() => setVnavTargetFpa((v) => (v <= -5.0 ? -2.0 : Number((v - 0.5).toFixed(2))))}
                  >
                    <span>Target Profile</span>
                    <span class="axis-menu-row-val">{vnavTargetFpa.toFixed(2)}°</span>
                  </button>
                </div>
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setVnavDestDescent((v) => !v)}
                  >
                    <span>Destination Descent</span>
                    <span class={`axis-toggle-pill ${vnavDestDescent ? 'on' : ''}`} />
                  </button>
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setVnavAfeFt((v) => (v >= 3000 ? 500 : v + 500))}
                  >
                    <span>Above Field Elevation</span>
                    <span class="axis-menu-row-val">{vnavAfeFt}FT</span>
                  </button>
                </div>
              </div>
            ) : fplMenuSubPage === 'PARALLEL' ? (
              /* Exact 079_app_fpl__menu__scroll_p2.png Parallel Track Sub-Modal */
              <div class="axis-menu-stack" style={{ overflowY: 'auto', flex: 1 }}>
                <div class="axis-menu-group">
                  <button
                    type="button"
                    class="axis-menu-row focused"
                    onClick={() => setParallelDir((d) => (d === 'L' ? 'R' : 'L'))}
                  >
                    <span>Direction</span>
                    <span class="axis-menu-row-val">{parallelDir === 'L' ? 'Left' : 'Right'}</span>
                  </button>
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() => setParallelDistNm((d) => (d >= 10 ? 1.0 : d + 1.0))}
                  >
                    <span>Offset Distance</span>
                    <span class="axis-menu-row-val">{parallelDistNm.toFixed(1)}NM</span>
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '4px' }}>
                  <button
                    type="button"
                    class="axis-pill-btn"
                    onClick={() => {
                      setParallelActive(false);
                      setFplMenuSubPage('MAIN');
                    }}
                  >
                    Cancel Offset
                  </button>
                  <button
                    type="button"
                    class="axis-pill-btn selected"
                    onClick={() => {
                      setParallelActive(true);
                      closeFplMenu();
                    }}
                  >
                    Activate
                  </button>
                </div>
              </div>
            ) : fplMenuSubPage === 'CATALOG' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, overflowY: 'auto' }}>
                {fplCatalog.length === 0 ? (
                  <div class="axis-card" style={{ padding: '14px', fontSize: '14px', color: '#aeb5c0', textAlign: 'center' }}>
                    No stored flight plans yet. Build a route and tap &ldquo;Store Flight Plan&rdquo; to save it here.
                  </div>
                ) : (
                  fplCatalog.map((entry) => (
                    <div
                      key={entry.id}
                      class="axis-card"
                      style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px 12px' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <span style={{ fontSize: '17px', fontWeight: 600, color: '#00ffff' }}>{entry.name}</span>
                        <span style={{ fontSize: '12px', color: '#9ea5b0' }}>{entry.waypoints.length} WPTs</span>
                      </div>
                      <div style={{ fontSize: '12.5px', color: '#cfd4dc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {entry.waypoints.map((w) => w.ident).join(' → ')}
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          class="axis-pill-btn cyan-outline"
                          style={{ flex: 1, height: '36px', fontSize: '13px', fontWeight: 600 }}
                          onClick={() => {
                            onCommand({ type: 'FPL_CLEAR' });
                            for (const wp of entry.waypoints) {
                              onCommand({ type: 'FPL_APPEND_WAYPOINT', waypoint: wp });
                            }
                            closeFplMenu();
                          }}
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          class="axis-pill-btn"
                          style={{ flex: 1, height: '36px', fontSize: '13px' }}
                          onClick={() => {
                            onCommand({ type: 'FPL_CLEAR' });
                            for (const wp of [...entry.waypoints].reverse()) {
                              onCommand({ type: 'FPL_APPEND_WAYPOINT', waypoint: wp });
                            }
                            closeFplMenu();
                          }}
                        >
                          Invert &amp; Load
                        </button>
                        <button
                          type="button"
                          class="axis-pill-btn"
                          style={{ width: '38px', height: '36px', padding: 0, fontSize: '13px', color: '#ff6b6b' }}
                          onClick={() => saveCatalogList(fplCatalog.filter((c) => c.id !== entry.id))}
                          title="Delete saved route"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
            <div class="axis-menu-stack" style={{ overflowY: 'auto', flex: 1 }}>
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
                  style={{ opacity: fpl.waypoints.length < 2 ? 0.5 : 1 }}
                  onClick={() => {
                    if (fpl.waypoints.length >= 2) {
                      const first = fpl.waypoints[0].ident;
                      const last = fpl.waypoints[fpl.waypoints.length - 1].ident;
                      const name = `${first} / ${last}`;
                      const wpts: FplWaypointInput[] = fpl.waypoints.map((w) => ({
                        ident: w.ident,
                        name: w.name,
                        kind: w.kind,
                        lat: w.lat,
                        lon: w.lon,
                        elevFt: w.elevFt,
                      }));
                      const next = [
                        { id: `${Date.now()}`, name, waypoints: wpts, savedAtMs: Date.now() },
                        ...fplCatalog.filter((c) => c.name !== name),
                      ].slice(0, 15);
                      saveCatalogList(next);
                      setFplMenuSubPage('CATALOG');
                    }
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <rect x="4" y="3" width="16" height="18" rx="2" fill="none" stroke="#9aa1ad" stroke-width="1.8" />
                      <rect x="8" y="3" width="8" height="6" fill="#9aa1ad" />
                    </svg>
                    <span>Store Flight Plan</span>
                  </span>
                </button>
                <button type="button" class="axis-menu-row" onClick={() => setFplMenuSubPage('CATALOG')}>
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <rect x="5" y="3" width="14" height="18" rx="2" fill="#d0d6df" />
                      <line x1="8" y1="3" x2="8" y2="21" stroke="#181a1f" stroke-width="1.8" />
                    </svg>
                    <span>Flight Plan Catalog</span>
                  </span>
                  {fplCatalog.length > 0 && <span class="axis-menu-row-val">{fplCatalog.length}</span>}
                </button>
              </div>

              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => setInsetType((cur) => (cur === 'Map' ? 'VSD' : cur === 'VSD' ? 'None' : 'Map'))}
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
                  onClick={() => setFplMenuSubPage('VNAV_DEFAULTS')}
                >
                  <span class="axis-menu-row-left">
                    <svg class="axis-menu-row-icon" width="28" height="28" viewBox="0 0 24 24">
                      <path d="M2 10h6l6 7h8" fill="none" stroke="#00e5ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                      <path d="M5 7l7 1 3-2 1 1-2 2 2 2-1 1-3-1-7-2z" fill="#e4e8f0" />
                      <circle cx="8" cy="17.5" r="3" fill="none" stroke="#cfd6e0" stroke-width="1.6" stroke-dasharray="2 1.2" />
                    </svg>
                    <span>VNAV Defaults</span>
                  </span>
                  <span class="axis-menu-row-val">{vnavTargetFpa.toFixed(1)}°</span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() =>
                    setFplDataField((f) => (f === 'CUM' ? 'ETE' : f === 'ETE' ? 'FUEL' : 'CUM'))
                  }
                >
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <path d="M5 19l2-6L16 4l4 4-9 9-6 2z" fill="#3aa8ff" />
                    </svg>
                    <span>Edit Data Fields</span>
                  </span>
                  <span class="axis-menu-row-val">
                    {fplDataField === 'CUM' ? 'DIS (CUM)' : fplDataField === 'ETE' ? 'ETE (CUM)' : 'FUEL REM'}
                  </span>
                </button>
              </div>

              {/* Exact 079_app_fpl__menu__scroll_p2.png Hold at Present Position + Parallel Track */}
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    const activeWp = fpl.waypoints[Math.max(0, fpl.activeLegIndex)] ?? fpl.waypoints[0];
                    if (activeWp) {
                      onCommand({
                        type: 'FPL_SET_HOLD',
                        uid: activeWp.uid,
                        inboundCourseDeg: Math.round(((t.headingMagDeg % 360) + 360) % 360) || 360,
                        turnDirection: 'R',
                        legDistNm: 4.0,
                      });
                    } else {
                      onCommand({
                        type: 'FPL_APPEND_WAYPOINT',
                        waypoint: { ident: 'P.POS', name: 'Present Position', kind: 'USER', lat: t.latDeg, lon: t.lonDeg },
                      });
                    }
                    closeFplMenu();
                  }}
                >
                  <span class="axis-menu-row-left">
                    <svg width="20" height="20" viewBox="0 0 24 24">
                      <rect x="3" y="7" width="18" height="10" rx="5" fill="none" stroke="#00e5ff" stroke-width="2" />
                      <polygon points="15,4.5 19,7 15,9.5" fill="#00e5ff" />
                    </svg>
                    <span>Hold at Present Position</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => setFplMenuSubPage('PARALLEL')}
                >
                  <span class="axis-menu-row-left">
                    <span style={{ fontWeight: 700, color: '#ffffff', width: '20px', textAlign: 'center' }}>-P</span>
                    <span>Parallel Track</span>
                  </span>
                  <span class="axis-menu-row-val">{parallelActive ? `${parallelDir} ${parallelDistNm.toFixed(0)}NM` : 'Off'}</span>
                </button>
              </div>

              {/* Scrollable Flight Plan Controls (Procedures, OBS, Suspend, WT G1000 NXi Sync) */}
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    closeFplMenu();
                    setProcSubView('LANDING');
                    setLocalProcOpen(true);
                  }}
                >
                  <span>Procedures</span>
                  <span class="axis-menu-row-val">PROC</span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onCommand({ type: 'FPL_TOGGLE_OBS' })}
                >
                  <span>OBS Mode</span>
                  <span class={`axis-toggle-pill ${fpl.obsActive ? 'on' : ''}`} />
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => onCommand({ type: 'FPL_TOGGLE_SUSP' })}
                >
                  <span>Suspend Leg</span>
                  <span class={`axis-toggle-pill ${fpl.suspended ? 'on' : ''}`} />
                </button>
                {state.wtSync?.connected && (
                  <button
                    type="button"
                    class="axis-menu-row"
                    onClick={() =>
                      onCommand({ type: 'WT_SET_SYNC_MODE', mode: wtActive ? 'standalone' : 'auto' })
                    }
                  >
                    <span>WT G1000 NXi Sync</span>
                    <span class={`axis-toggle-pill ${wtActive ? 'on' : ''}`} />
                  </button>
                )}
              </div>
            </div>
            )}
          </div>
        </div>
      )}

      {/* Exact 09_procedures.png Procedures Modal (W=383, H=359, top=98) */}
      {procModalOpen && (
        <div class="axis-right-modal-backdrop proc-aligned" onClick={closeProcModal}>
          <div
            class="axis-trainer-modal"
            style={{ width: '383px', minHeight: '348px', display: 'flex', flexDirection: 'column', padding: '10px 14px 12px' }}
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
                      padding: '9px 14px',
                      textAlign: 'center',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '2px',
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
                              VISUAL RWY{' '}
                              {(() => {
                                const raw = String(vr.designation || '');
                                const m = raw.match(/^(\d+\.\d+)([LRC]?)$/i);
                                if (m) {
                                  const deg = parseFloat(m[1]);
                                  const rwyNum = Math.round(deg / 10) || 36;
                                  return `${String(rwyNum > 36 ? rwyNum - 36 : rwyNum).padStart(2, '0')}${m[2].toUpperCase()}`;
                                }
                                return raw;
                              })()}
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
  const [subTab, setSubTab] = useState<'INFO' | 'FREQ' | 'RWY' | 'WX' | 'NOTAM' | 'DIR' | 'CHARTS'>('INFO');
  const [showRawMetar, setShowRawMetar] = useState(false);
  const [localMenuOpen, setLocalMenuOpen] = useState(false);

  const menuOpen = localMenuOpen || externalMenuOpen;
  const closeMenu = () => {
    setLocalMenuOpen(false);
    onExternalMenuClose?.();
  };

  const t = state.telemetry;
  const searchResults = useNavSearch(world.httpBase, query, t.latDeg, t.lonDeg);

  const activeApt =
    selectedApt ??
    world.navdata.airports.find((a) => a.type !== 'heliport' && a.runways.length > 0) ??
    world.navdata.airports.find((a) => a.type !== 'heliport') ??
    null;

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
        <div class="axis-trainer-modal" style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 10px', flexShrink: 0 }}>
          <AxisTouchKeyboard
            value={query}
            maxLength={6}
            compact={true}
            showFind={true}
            subText={
              searchResults.length > 0
                ? `${searchResults[0].ident} · ${searchResults[0].name}`
                : query.length > 0
                  ? 'No matches found'
                  : 'Enter Airport / VOR Ident'
            }
            onChange={(next) => setQuery(next.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onFind={() => {
              if (searchResults[0]?.airport) {
                setSelectedApt(searchResults[0].airport);
                setQuery('');
                setSearchOpen(false);
              }
            }}
            onEnter={() => {
              if (searchResults[0]?.airport) {
                setSelectedApt(searchResults[0].airport);
                setQuery('');
                setSearchOpen(false);
              } else {
                setSearchOpen(false);
              }
            }}
          />
          {query.length > 0 && searchResults.length > 0 && (
            <div
              class="axis-card"
              style={{ maxHeight: '110px', overflowY: 'auto', padding: '4px', display: 'flex', flexDirection: 'column', gap: '3px' }}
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
                    <span style={{ fontSize: '11px', color: '#cfd4dc' }}>NM</span>{' '}
                    {['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((brg + 180) % 360) / 45) % 8]} of{' '}
                    {activeApt.ident}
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
              <div style={{ fontSize: '13px', color: '#9ea5b0' }}>
                Tap COM 1 or COM 2 to load Standby ({activeApt.ident})
              </div>
              {[
                { label: 'Tower', mhz: activeApt.towerMhz },
                { label: 'CTAF / Unicom', mhz: activeApt.ctafMhz },
                { label: 'ATIS / AWOS', mhz: activeApt.atisMhz },
              ]
                .filter((f) => f.mhz !== null)
                .map((f) => (
                  <div
                    key={f.label}
                    class="axis-card"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 10px',
                      color: '#ffffff',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '14.5px', fontWeight: 500 }}>{f.label}</div>
                      <div style={{ fontSize: '19px', fontWeight: 600, color: 'var(--axis-cyan)' }}>
                        {f.mhz!.toFixed(3)}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        class="axis-pill-btn cyan-outline"
                        style={{ height: '38px', padding: '0 10px', fontSize: '12.5px', fontWeight: 600 }}
                        onClick={() =>
                          onCommand({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: Math.round(f.mhz! * 1000) })
                        }
                      >
                        COM 1
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '38px', padding: '0 10px', fontSize: '12.5px', fontWeight: 600 }}
                        onClick={() =>
                          onCommand({ type: 'COM_SET_STANDBY', radio: 2, freqKhz: Math.round(f.mhz! * 1000) })
                        }
                      >
                        COM 2
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {subTab === 'RWY' && activeApt && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', overflowY: 'auto' }}>
              {activeApt.runways.length === 0 && (
                <div class="axis-card" style={{ padding: '12px', fontSize: '13.5px', color: '#cfd4dc' }}>
                  No published runway geometry on file for {activeApt.ident} (Elev {activeApt.elevFt} FT MSL).
                </div>
              )}
              {activeApt.runways.map((rwy, i) => {
                // Exact 064_app_wpt__tab_rwy.png Runway Orientation + Live Wind Vector Diagram + Twin End Cards!
                const rwyHdg = rwy.leHeadingDeg || (Number(rwy.leIdent.replace(/\D/g, '')) || 36) * 10;
                const windDir = aptMetar?.windDirDeg ?? t.windDirTrueDeg;
                const windSpd = aptMetar?.windSpdKt ?? t.windSpeedKt;
                const windGust = aptMetar?.windGustKt ?? null;
                const diffRad = ((windDir - rwyHdg) * Math.PI) / 180;
                const hwLe = Math.round(windSpd * Math.cos(diffRad));
                const xwLe = Math.round(windSpd * Math.sin(diffRad));
                const hwHe = -hwLe;
                const xwHe = -xwLe;
                const rwyRad = ((rwyHdg - 90) * Math.PI) / 180;
                const rx1 = 44 - Math.cos(rwyRad) * 24;
                const ry1 = 28 - Math.sin(rwyRad) * 24;
                const rx2 = 44 + Math.cos(rwyRad) * 24;
                const ry2 = 28 + Math.sin(rwyRad) * 24;
                const windFlowRad = (((windDir + 180) - 90) * Math.PI) / 180;
                const wx1 = 44 - Math.cos(windFlowRad) * 14;
                const wy1 = 28 - Math.sin(windFlowRad) * 14;
                const wx2 = 44 + Math.cos(windFlowRad) * 14;
                const wy2 = 28 + Math.sin(windFlowRad) * 14;
                return (
                  <div
                    key={i}
                    style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingBottom: '8px', borderBottom: '1px solid #262c36' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{ fontSize: '15px', color: '#cfd4dc', fontWeight: 500 }}>
                          Runway {rwy.leIdent}/{rwy.heIdent}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>Dimensions</div>
                        <div style={{ fontSize: '16px', color: '#ffffff', fontWeight: 600 }}>
                          {rwy.lengthFt} × {rwy.widthFt}<span style={{ fontSize: '11px' }}>FT</span>
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#9ea5b0', marginTop: '2px' }}>Surface</div>
                        <div style={{ fontSize: '14.5px', color: '#ffffff' }}>{rwy.surface}</div>
                      </div>
                      {/* Live Runway + Wind Arrow Mini Diagram */}
                      <svg width="88" height="56" viewBox="0 0 88 56" style={{ flexShrink: 0 }}>
                        <line x1={rx1} y1={ry1} x2={rx2} y2={ry2} stroke="#8f98a6" stroke-width="5" stroke-linecap="butt" />
                        <line x1={rx1} y1={ry1} x2={rx2} y2={ry2} stroke="#ffffff" stroke-width="1" stroke-dasharray="3 3" />
                        {windSpd >= 2 && (
                          <>
                            <line x1={wx1} y1={wy1} x2={wx2} y2={wy2} stroke="#ffffff" stroke-width="2" />
                            <circle cx={wx2} cy={wy2} r="2.6" fill="#00ffff" />
                          </>
                        )}
                        <text x={rx1} y={ry1 < 28 ? ry1 - 4 : ry1 + 10} fill="#ffffff" font-size="9.5" font-weight="600" text-anchor="middle">
                          {rwy.leIdent}
                        </text>
                        <text x={rx2} y={ry2 < 28 ? ry2 - 4 : ry2 + 10} fill="#ffffff" font-size="9.5" font-weight="600" text-anchor="middle">
                          {rwy.heIdent}
                        </text>
                      </svg>
                    </div>
                    {/* Twin Runway End Headwind/Tailwind + Crosswind Cards (Exact 064_app_wpt__tab_rwy.png!) */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      {[
                        { ident: rwy.leIdent, hw: hwLe, xw: xwLe },
                        { ident: rwy.heIdent, hw: hwHe, xw: xwHe },
                      ].map((end) => (
                        <div
                          key={end.ident}
                          class="axis-card"
                          style={{ padding: '7px 8px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '2px' }}
                        >
                          <div style={{ fontSize: '15.5px', fontWeight: 500, color: '#ffffff' }}>Runway {end.ident}</div>
                          {windSpd >= 2 ? (
                            <div style={{ fontSize: '12px', fontWeight: 600 }}>
                              <span style={{ color: end.hw >= 0 ? '#27db27' : '#ffd000' }}>
                                {end.hw >= 0 ? '↓' : '↑'} {Math.abs(end.hw)}
                                {windGust ? `G${Math.round(Math.abs(windGust * Math.cos(diffRad)))}` : ''}KT
                              </span>{' '}
                              <span style={{ color: Math.abs(end.xw) >= 12 ? '#ffd000' : '#cfd4dc' }}>
                                {end.xw >= 0 ? '←' : '→'} {Math.abs(end.xw)}KT
                              </span>
                            </div>
                          ) : (
                            <div style={{ fontSize: '12px', color: '#9ea5b0' }}>Calm Wind</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {subTab === 'WX' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
              {aptMetar ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '11.5px', color: '#9ea5b0' }}>METAR</div>
                      <div style={{ fontSize: '16px', fontWeight: 600, color: '#ffffff' }}>
                        {aptMetar.icao} {activeApt && aptMetar.icao !== activeApt.ident ? `(${dist.toFixed(1)}NM)` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '13px', fontWeight: 700 }}>
                      <span
                        style={{
                          width: '9px',
                          height: '9px',
                          borderRadius: '50%',
                          background:
                            aptMetar.flightCategory === 'VFR'
                              ? '#27db27'
                              : aptMetar.flightCategory === 'MVFR'
                                ? '#2986ff'
                                : aptMetar.flightCategory === 'IFR'
                                  ? '#ff3b30'
                                  : '#f265ff',
                        }}
                      />
                      <span style={{ color: '#ffffff' }}>{aptMetar.flightCategory}</span>
                    </div>
                  </div>

                  {!showRawMetar ? (
                    /* Exact 065_app_wpt__tab_wx.png Decoded METAR Key-Value Table! */
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13.5px', padding: '2px 0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#9ea5b0' }}>Winds</span>
                        <span style={{ color: '#ffffff', fontWeight: 500 }}>
                          {aptMetar.windSpdKt !== null
                            ? `${String(aptMetar.windDirDeg ?? 0).padStart(3, '0')}° @ ${aptMetar.windSpdKt}${aptMetar.windGustKt ? `G${aptMetar.windGustKt}` : ''}KT`
                            : 'Calm'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#9ea5b0' }}>Visibility</span>
                        <span style={{ color: '#ffffff', fontWeight: 500 }}>{aptMetar.visibSm ? `${aptMetar.visibSm}SM` : '10SM'}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#9ea5b0' }}>Temperature</span>
                        <span style={{ color: '#ffffff', fontWeight: 500 }}>
                          {aptMetar.tempC !== null ? `${aptMetar.tempC}°C (${Math.round(aptMetar.tempC * 1.8 + 32)}°F)` : '--'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#9ea5b0' }}>Dew Point</span>
                        <span style={{ color: '#ffffff', fontWeight: 500 }}>
                          {aptMetar.dewpC !== null ? `${aptMetar.dewpC}°C (${Math.round(aptMetar.dewpC * 1.8 + 32)}°F)` : '--'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#9ea5b0' }}>Altimeter</span>
                        <span style={{ color: '#ffffff', fontWeight: 500 }}>
                          {aptMetar.altimInHg !== null ? `${aptMetar.altimInHg.toFixed(2)}IN` : '--'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div class="axis-card" style={{ fontFamily: 'monospace', fontSize: '12.5px', color: '#d8e4f2', lineHeight: 1.45 }}>
                      {aptMetar.rawOb}
                    </div>
                  )}

                  {/* Exact 065_app_wpt__tab_wx.png View Raw / View Decoded Toggle Button */}
                  <button
                    type="button"
                    class="axis-pill-btn"
                    style={{ height: '42px', fontSize: '15.5px', fontWeight: 500 }}
                    onClick={() => setShowRawMetar((v) => !v)}
                  >
                    {showRawMetar ? 'View Decoded' : 'View Raw'}
                  </button>

                  {aptMetar.tafRaw && (
                    <div style={{ marginTop: '4px' }}>
                      <div style={{ fontSize: '12px', color: '#9ea5b0', marginBottom: '4px' }}>TAF</div>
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

          {(subTab === 'NOTAM' || subTab === 'DIR' || subTab === 'CHARTS') && activeApt && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 500 }}>
                {subTab === 'NOTAM'
                  ? `NOTAMs — ${activeApt.ident}`
                  : subTab === 'DIR'
                    ? `Airport Directory — ${activeApt.ident}`
                    : `Airport Diagram — ${activeApt.ident}`}
              </div>
              {subTab === 'CHARTS' ? (
                <div class="axis-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '12px' }}>
                  <svg width="210" height="160" viewBox="0 0 210 160">
                    <rect x="0" y="0" width="210" height="160" fill="#090c12" rx="6" />
                    {(activeApt.runways.length > 0 ? activeApt.runways : [{ leIdent: '36', heIdent: '18', leHeadingDeg: 360, lengthFt: 4500, widthFt: 75 }]).map((rwy, idx) => {
                      const rad = (((rwy.leHeadingDeg || 360) - 90) * Math.PI) / 180;
                      const half = Math.min(62, Math.max(30, (rwy.lengthFt || 4000) / 110));
                      const x1 = 105 - Math.cos(rad) * half;
                      const y1 = 80 - Math.sin(rad) * half;
                      const x2 = 105 + Math.cos(rad) * half;
                      const y2 = 80 + Math.sin(rad) * half;
                      return (
                        <g key={idx}>
                          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8f98a6" stroke-width="9" />
                          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffffff" stroke-width="1.2" stroke-dasharray="4 4" />
                          <text x={x1} y={y1 - 6} fill="#00ffff" font-size="11" font-weight="700" text-anchor="middle">{rwy.leIdent}</text>
                          <text x={x2} y={y2 + 12} fill="#00ffff" font-size="11" font-weight="700" text-anchor="middle">{rwy.heIdent}</text>
                        </g>
                      );
                    })}
                  </svg>
                  <div style={{ fontSize: '12px', color: '#9ea5b0' }}>
                    Elev {activeApt.elevFt} FT · Longest RWY {activeApt.longestRunwayFt} FT · {activeApt.towered ? 'Towered' : 'Non-Towered'}
                  </div>
                </div>
              ) : (
                <div class="axis-card" style={{ fontSize: '13.5px', color: '#cfd4dc', lineHeight: 1.45 }}>
                  {subTab === 'NOTAM'
                    ? 'No active TFR or runway closure NOTAMs on file for this airport (Sources: FIS-B).'
                    : `${activeApt.name} · ${activeApt.towered ? 'Towered' : 'Non-Towered'} · Longest Runway ${activeApt.longestRunwayFt} FT · Elevation ${activeApt.elevFt} FT MSL.`}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right-Side Vertical Icon Tabs (Exact 067/069 Trainer 7 Tabs: Info, Frequency, Runway, Weather, NOTAMs, Directory, Charts!) */}
        <div class="axis-vtab-rail" style={{ width: '90px', overflowY: 'auto' }}>
          {(
            [
              ['INFO', 'Info'],
              ['FREQ', 'Frequency'],
              ['RWY', 'Runway'],
              ['WX', 'Weather'],
              ['NOTAM', 'NOTAMs'],
              ['DIR', 'Directory'],
              ['CHARTS', 'Charts'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              class={`axis-vtab ${subTab === id ? 'active' : ''}`}
              style={{ flex: '0 0 auto', minHeight: '52px', fontSize: '14px', gap: '3px' }}
              onClick={() => setSubTab(id)}
            >
              {id === 'INFO' && (
                <svg width="28" height="28" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="6" fill="none" stroke="#ffffff" stroke-width="2" />
                  <path d="M11 2v3M11 17v3M2 11h3M17 11h3" stroke="#ffffff" stroke-width="2" />
                  <circle cx="17" cy="17" r="4.5" fill="#1e88e5" />
                  <text x="17" y="19.6" text-anchor="middle" fill="#ffffff" font-size="8" font-weight="700">
                    i
                  </text>
                </svg>
              )}
              {id === 'FREQ' && (
                <svg width="30" height="24" viewBox="0 0 28 20">
                  <path d="M3 10h6M5 7c1.5 1.5 1.5 4.5 0 6M22 10l-9-5v3l-4 2 4 2v3z" fill="#ffffff" />
                </svg>
              )}
              {id === 'RWY' && (
                <svg width="28" height="28" viewBox="0 0 24 24">
                  <path d="M8 3 L4 21 M16 3 L20 21" stroke="#cfd4dc" stroke-width="2" />
                  <path d="M12 5v3M12 11v3M12 17v3" stroke="#ffffff" stroke-width="2" />
                </svg>
              )}
              {id === 'WX' && (
                <svg width="28" height="26" viewBox="0 0 24 22">
                  <circle cx="15" cy="7" r="4" fill="#ffd43b" />
                  <path d="M5 17h12a3.5 3.5 0 0 0 0-7 4.5 4.5 0 0 0-8.5-1A3.5 3.5 0 0 0 5 17z" fill="#e6eaf0" />
                </svg>
              )}
              {id === 'NOTAM' && (
                <svg width="28" height="28" viewBox="0 0 24 24">
                  <polygon points="12,3 22,20 2,20" fill="#d0d6df" />
                  <rect x="11" y="9" width="2" height="6" fill="#141619" />
                  <circle cx="12" cy="17.5" r="1.2" fill="#141619" />
                </svg>
              )}
              {id === 'DIR' && (
                <svg width="28" height="28" viewBox="0 0 24 24">
                  <circle cx="9" cy="15" r="4" fill="none" stroke="#d0d6df" stroke-width="2" />
                  <path d="M12 12 L19 5 M16 5h3v3" fill="none" stroke="#d0d6df" stroke-width="2" />
                </svg>
              )}
              {id === 'CHARTS' && (
                <svg width="26" height="26" viewBox="0 0 24 24">
                  <rect x="4" y="3" width="16" height="18" rx="1.8" fill="none" stroke="#d0d6df" stroke-width="2" />
                  <path d="M8 8 H16 M8 12 H16 M8 16 H13" stroke="#d0d6df" stroke-width="1.8" stroke-linecap="round" />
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

            <div class="axis-menu-stack" style={{ overflowY: 'auto', flex: 1 }}>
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

  // Load persisted recent Direct-To waypoints (recomputing live bearing/distance!)
  const storedRecents = useMemo(() => {
    try {
      const raw = window.localStorage?.getItem('axis_recent_wpts_v1');
      if (!raw) return [];
      const arr = JSON.parse(raw) as Array<{
        ident: string;
        name: string;
        kind: FplWaypointInput['kind'];
        lat: number;
        lon: number;
        elevFt?: number;
        towered?: boolean;
      }>;
      if (!Array.isArray(arr)) return [];
      const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
      return arr.slice(0, 12).map((w) => {
        const dLat = (w.lat - t.latDeg) * 60;
        const dLon = (w.lon - t.lonDeg) * 60 * cosLat;
        const distNm = Number(Math.hypot(dLat, dLon).toFixed(1));
        const brgDeg = Math.round(((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360);
        return {
          ...w,
          distNm,
          brgDeg,
          city: w.elevFt !== undefined ? `Elev ${w.elevFt} FT` : '',
        };
      });
    } catch {
      return [];
    }
  }, [t.latDeg, t.lonDeg]);

  // Merge user-defined waypoints into Direct-To search results so saved pins are 1-tap navigable
  const matchingUserWpts = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return [];
    try {
      const raw = window.localStorage?.getItem('axis_user_wpts_v1');
      if (!raw) return [];
      const arr = JSON.parse(raw) as Array<{ ident: string; name: string; lat: number; lon: number; elevFt?: number }>;
      if (!Array.isArray(arr)) return [];
      const cosLat = Math.max(0.2, Math.cos((t.latDeg * Math.PI) / 180));
      return arr
        .filter((u) => u.ident.toUpperCase().includes(q) || u.name.toUpperCase().includes(q))
        .map((u) => {
          const dLat = (u.lat - t.latDeg) * 60;
          const dLon = (u.lon - t.lonDeg) * 60 * cosLat;
          return {
            ident: u.ident,
            name: u.name,
            kind: 'USER' as const,
            lat: u.lat,
            lon: u.lon,
            elevFt: u.elevFt,
            distNm: Number(Math.hypot(dLat, dLon).toFixed(1)),
            brgDeg: Math.round(((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360),
            city: 'User Waypoint',
          };
        });
    } catch {
      return [];
    }
  }, [query, t.latDeg, t.lonDeg]);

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
      : tab === 'RECENT' && storedRecents.length > 0
        ? storedRecents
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
        : [
            ...matchingUserWpts,
            ...searchResults.map((r) => ({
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
            })),
          ];

  const target = selected ?? candidates[0] ?? null;
  const computedBrg = target?.brgDeg !== undefined ? Math.round(target.brgDeg) : 0;
  const displayCourseDeg =
    courseStr.trim() !== '' && Number.isFinite(Number(courseStr))
      ? ((Math.round(Number(courseStr)) % 360) + 360) % 360
      : computedBrg;

  const activateDirectTo = () => {
    if (!target) return;
    try {
      const prevRaw = window.localStorage?.getItem('axis_recent_wpts_v1');
      const prev = prevRaw ? (JSON.parse(prevRaw) as Array<{ ident: string }>) : [];
      const next = [
        {
          ident: target.ident,
          name: target.name,
          kind: target.kind,
          lat: target.lat,
          lon: target.lon,
          elevFt: target.elevFt,
          towered: target.towered,
        },
        ...prev.filter((w) => w.ident !== target.ident),
      ].slice(0, 12);
      window.localStorage?.setItem('axis_recent_wpts_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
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
    <div class="axis-right-modal-backdrop top-aligned" style={{ paddingTop: '108px' }} onClick={onClose}>
      <div
        class="axis-trainer-modal"
        style={{ width: '484px', height: '546px', display: 'flex', flexDirection: 'column', padding: '10px 14px 12px' }}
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
        <div class="axis-htab-row" style={{ maxWidth: '372px' }}>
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
            <AxisTouchKeyboard
              value={query}
              maxLength={6}
              compact={true}
              showFind={true}
              subText={
                target
                  ? `${target.ident} · ${target.name}`
                  : query.length > 0
                    ? 'No matches found'
                    : 'Enter Waypoint Ident'
              }
              onChange={(next) => {
                setQuery(next.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                setSelected(null);
              }}
              onFind={() => setPickerOpen(false)}
              onEnter={() => setPickerOpen(false)}
            />
          )}

          {courseEditOpen && (
            /* Exact 046_direct_to__course_to.png Garmin AXIS Numeric Circular Pad + Reciprocal Radial! */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', background: '#111419', border: '1px solid #353b45', borderRadius: '8px', padding: '8px 10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div
                  style={{
                    background: '#00f0ff',
                    color: '#000000',
                    borderRadius: '3px',
                    padding: '2px 10px',
                    fontSize: '20px',
                    fontWeight: 700,
                    letterSpacing: '0.05em',
                  }}
                >
                  {(courseStr || String(displayCourseDeg).padStart(3, '0')).padEnd(3, '_')}°
                </div>
                <span style={{ fontSize: '12.5px', color: '#cfd4dc', fontWeight: 500 }}>
                  Radial <strong style={{ color: '#ffffff' }}>R-{String((displayCourseDeg + 180) % 360 || 360).padStart(3, '0')}</strong>
                </span>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '32px', padding: '0 8px', display: 'flex', alignItems: 'center' }}
                  onClick={() => setCourseStr((p) => p.slice(0, -1))}
                  title="Backspace"
                >
                  <GarminBackspaceIcon />
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '5px' }}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    class="axis-circle-key"
                    style={{ width: '36px', height: '36px', fontSize: '15px', margin: '0 auto' }}
                    onClick={() => setCourseStr((p) => (p.length >= 3 ? d : p + d))}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ padding: '4px 8px', fontSize: '11.5px' }}
                  onClick={() => {
                    const rec = ((displayCourseDeg + 180) % 360) || 360;
                    setCourseStr(String(rec).padStart(3, '0'));
                  }}
                  title="Invert between inbound Course and outbound Radial"
                >
                Course / Radial
                </button>
                <button
                  type="button"
                  class="axis-pill-btn cyan-outline"
                  style={{ padding: '4px 10px', marginLeft: 'auto', display: 'flex', alignItems: 'center' }}
                  onClick={() => setCourseEditOpen(false)}
                >
                  <GarminEnterIcon />
                </button>
              </div>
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
                  highlightTarget={
                    target
                      ? {
                          kind: target.kind === 'AIRPORT' ? 'AIRPORT' : target.kind === 'NAVAID' ? 'NAVAID' : 'POINT',
                          lat: target.lat,
                          lon: target.lon,
                          label: target.ident,
                        }
                      : null
                  }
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
