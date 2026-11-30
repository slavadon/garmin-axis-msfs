export interface TerrainGridData {
  centerLat: number;
  centerLon: number;
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
  rows: number;
  cols: number;
  /** Row-major elevation in feet MSL (row 0 = latMax north -> row rows-1 = latMin south) */
  elevFt: number[];
  source: 'terrarium' | 'fallback';
}

export interface WorldRunway {
  leIdent: string;
  heIdent: string;
  lengthFt: number;
  widthFt: number;
  surface: string;
  leLat: number;
  leLon: number;
  heLat: number;
  heLon: number;
  leHeadingDeg: number;
}

export interface WorldAirport {
  ident: string;
  name: string;
  type: 'large' | 'medium' | 'small' | 'heliport';
  towered: boolean;
  lat: number;
  lon: number;
  elevFt: number;
  longestRunwayFt: number;
  ctafMhz: number | null;
  towerMhz: number | null;
  atisMhz: number | null;
  runways: WorldRunway[];
  distanceNm?: number;
  bearingDeg?: number;
}

export interface WorldNavaid {
  ident: string;
  name: string;
  type: 'VOR' | 'VORTAC' | 'VOR-DME' | 'NDB' | 'DME';
  lat: number;
  lon: number;
  freqKhz: number;
  distanceNm?: number;
  bearingDeg?: number;
}

export interface WorldFix {
  ident: string;
  lat: number;
  lon: number;
  type: string;
}

export interface WorldAirspace {
  id: string;
  ident: string;
  name: string;
  airspaceClass: 'B' | 'C' | 'D' | 'E' | 'SUA';
  lowerFt: number;
  upperFt: number;
  centerLat: number;
  centerLon: number;
  /** Array of polygon rings; each ring is array of [lon, lat] pairs */
  rings: Array<Array<[number, number]>>;
}

export interface NearbyWorldNavdata {
  ready: boolean;
  airports: WorldAirport[];
  navaids: WorldNavaid[];
  fixes: WorldFix[];
  airspaces: WorldAirspace[];
}
