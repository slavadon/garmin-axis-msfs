export type WaypointKind = 'AIRPORT' | 'NAVAID' | 'FIX' | 'USER' | 'RWY';
export type LegRole = 'ENROUTE' | 'IAF' | 'IF' | 'FAF' | 'MAP' | 'MAHP';
export type CdiPhase = 'ENR' | 'TERM' | 'LNAV' | 'LPV';

export interface FplWaypointInput {
  ident: string;
  name: string;
  kind: WaypointKind;
  lat: number;
  lon: number;
  elevFt?: number;
  altitudeConstraintFt?: number | null;
  legRole?: LegRole;
}

export interface FplWaypoint extends FplWaypointInput {
  uid: string;
  altitudeConstraintFt: number | null;
  legRole: LegRole;
  dtkDeg: number | null;
  legDistNm: number | null;
  cumDistNm: number | null;
  eteSec: number | null;
  etaMs: number | null;
  /** Optional WT G1000 NXi segment/leg mapping when synced with in-sim G1000 */
  wtSegIndex?: number;
  wtLegIndex?: number;
  wtIcao?: string;
}

export interface WtProcedureTransition {
  index: number;
  name: string;
}

export interface WtProcedureEntry {
  index: number;
  name: string;
  runway?: string;
  transitions: WtProcedureTransition[];
  runwayTransitions?: WtProcedureTransition[];
}

export interface WtProcedureCatalog {
  airportIdent: string;
  source: 'wtg1000' | 'fallback';
  departures: WtProcedureEntry[];
  arrivals: WtProcedureEntry[];
  approaches: WtProcedureEntry[];
  visualRunways: Array<{ designation: string; direction: number; designator: number }>;
}

export interface ActiveNavGuidance {
  activeIdent: string | null;
  fromIdent: string | null;
  dtkDeg: number | null;
  brgDeg: number | null;
  disNm: number | null;
  xtkNm: number; // + right of course, - left of course
  cdiDeflection: number; // -1..+1 normalized to RNP full-scale deflection
  rnpNm: number;
  cdiPhase: CdiPhase;
  toFrom: 'TO' | 'FROM' | 'NONE';
  eteSec: number | null;
  etaMs: number | null;
  // VNAV / Vertical Guidance
  nextConstraintIdent: string | null;
  nextConstraintAltFt: number | null;
  todDistNm: number | null;
  vsrFpm: number | null;
  vertDevFt: number | null; // + above path, - below path
  vdiDeflection: number | null; // -1..+1 normalized to ±500 ft (or ±250 ft on final)
  fpaDeg: number;
}

export type HoldEntryType = 'DIRECT' | 'TEARDROP' | 'PARALLEL';

export interface FplHoldSpec {
  waypointUid: string;
  ident: string;
  lat: number;
  lon: number;
  inboundCourseDeg: number;
  turnDirection: 'R' | 'L';
  legDistNm: number;
  entryType: HoldEntryType;
  active: boolean;
}

export interface FlightPlanState {
  waypoints: FplWaypoint[];
  activeLegIndex: number; // -1 none; 0..n-1 index of TO waypoint
  isDirectTo: boolean;
  directToOrigin: { lat: number; lon: number } | null;
  obsActive: boolean;
  obsCourseDeg: number;
  suspended: boolean;
  activeProcedureName: string | null;
  hold: FplHoldSpec | null;
  nav: ActiveNavGuidance;
}

export function createEmptyFlightPlan(): FlightPlanState {
  return {
    waypoints: [],
    activeLegIndex: -1,
    isDirectTo: false,
    directToOrigin: null,
    obsActive: false,
    obsCourseDeg: 360,
    suspended: false,
    activeProcedureName: null,
    hold: null,
    nav: {
      activeIdent: null,
      fromIdent: null,
      dtkDeg: null,
      brgDeg: null,
      disNm: null,
      xtkNm: 0,
      cdiDeflection: 0,
      rnpNm: 2.0,
      cdiPhase: 'ENR',
      toFrom: 'NONE',
      eteSec: null,
      etaMs: null,
      nextConstraintIdent: null,
      nextConstraintAltFt: null,
      todDistNm: null,
      vsrFpm: null,
      vertDevFt: null,
      vdiDeflection: null,
      fpaDeg: -3.0,
    },
  };
}
