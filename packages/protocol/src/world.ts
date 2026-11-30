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

export interface NearbyWorldNavdata {
  ready: boolean;
  airports: WorldAirport[];
  navaids: WorldNavaid[];
}
