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

export interface MetarReport {
  icao: string;
  rawOb: string;
  flightCategory: 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | 'UNK';
  tempC: number | null;
  dewpC: number | null;
  windDirDeg: number | null;
  windSpdKt: number | null;
  windGustKt: number | null;
  visibSm: string | null;
  altimInHg: number | null;
  obsTime: string | null;
  tafRaw?: string | null;
}

export interface TrafficTarget {
  id: string;
  callsign: string;
  lat: number;
  lon: number;
  altFt: number;
  relAltHundreds: number; // e.g., +3 means +03 (300 ft above ownship)
  trackDeg: number;
  gsKt: number;
  vsFpm: number;
  threat: 'OTHER' | 'PROXIMITY' | 'TA';
  distNm: number;
  brgDeg: number;
}

export interface NearbyWorldNavdata {
  ready: boolean;
  airports: WorldAirport[];
  navaids: WorldNavaid[];
  fixes: WorldFix[];
  airspaces: WorldAirspace[];
}
