import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorldAirspace, WorldFix, WorldRunway } from '@axis/protocol';

export interface FaaSurveyRunway extends WorldRunway {
  centerLat: number;
  centerLon: number;
}

interface BucketData {
  airspaces: WorldAirspace[];
  fixes: WorldFix[];
  runways?: FaaSurveyRunway[];
}

interface GeoJsonFeature {
  properties?: Record<string, unknown>;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
}

const FAA_AIRSPACE_URL =
  'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Class_Airspace/FeatureServer/0/query';
const FAA_FIXES_URL =
  'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/DesignatedPoints/FeatureServer/0/query';
const FAA_RUNWAYS_URL =
  'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Runways/FeatureServer/0/query';

function extractSurveyRunway(
  designator: string,
  lengthFt: number,
  widthFt: number,
  ring: Array<[number, number]>
): FaaSurveyRunway | null {
  // Need at least 4 distinct corners of a runway rectangle (GeoJSON closes ring with 5th point == 1st)
  const pts = ring.length >= 5 ? ring.slice(0, 4) : ring.slice(0, 4);
  if (pts.length < 4) return null;

  const avgLat = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) * 0.25;
  const avgLon = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) * 0.25;
  const cosLat = Math.max(0.2, Math.cos((avgLat * Math.PI) / 180));

  const distFt = (a: [number, number], b: [number, number]) =>
    Math.hypot((b[1] - a[1]) * 60 * 6076.115, (b[0] - a[0]) * 60 * cosLat * 6076.115);

  const d01 = distFt(pts[0], pts[1]);
  const d12 = distFt(pts[1], pts[2]);

  // The two shorter opposite edges are the runway thresholds; their midpoints give exact centerline endpoints!
  let endA: { lat: number; lon: number };
  let endB: { lat: number; lon: number };
  let geomLenFt: number;
  let geomWidFt: number;
  if (d01 < d12) {
    // 0-1 and 2-3 are threshold edges
    endA = { lat: (pts[0][1] + pts[1][1]) * 0.5, lon: (pts[0][0] + pts[1][0]) * 0.5 };
    endB = { lat: (pts[2][1] + pts[3][1]) * 0.5, lon: (pts[2][0] + pts[3][0]) * 0.5 };
    geomWidFt = d01;
    geomLenFt = d12;
  } else {
    // 1-2 and 3-0 are threshold edges
    endA = { lat: (pts[1][1] + pts[2][1]) * 0.5, lon: (pts[1][0] + pts[2][0]) * 0.5 };
    endB = { lat: (pts[3][1] + pts[0][1]) * 0.5, lon: (pts[3][0] + pts[0][0]) * 0.5 };
    geomWidFt = d12;
    geomLenFt = d01;
  }

  if (geomLenFt < 400) return null;

  const parts = designator.split('/').map((s) => s.trim());
  const id1 = parts[0] || '';
  const id2 = parts[1] || '';
  if (!id1 || id1.startsWith('H')) return null; // skip helipads

  const brgAB =
    ((Math.atan2((endB.lon - endA.lon) * cosLat, endB.lat - endA.lat) * 180) / Math.PI + 360) % 360;
  const num1 = parseInt(id1.replace(/[^0-9]/g, ''), 10);
  const expectedDeg = Number.isFinite(num1) ? (num1 * 10) % 360 : brgAB;
  const diffAB = Math.abs((((brgAB - expectedDeg + 540) % 360) - 180));

  // Choose leEnd so heading from le -> he aligns with leIdent (e.g. RWY 16 -> ~160-180 deg!)
  const leEnd = diffAB <= 90 ? endA : endB;
  const heEnd = diffAB <= 90 ? endB : endA;
  const leHdg =
    ((Math.atan2((heEnd.lon - leEnd.lon) * cosLat, heEnd.lat - leEnd.lat) * 180) / Math.PI + 360) % 360;

  return {
    leIdent: id1,
    heIdent: id2,
    lengthFt: Math.round(lengthFt > 200 ? lengthFt : geomLenFt),
    widthFt: Math.round(widthFt > 20 ? widthFt : geomWidFt),
    surface: 'ASP',
    leLat: leEnd.lat,
    leLon: leEnd.lon,
    heLat: heEnd.lat,
    heLon: heEnd.lon,
    leHeadingDeg: Math.round(leHdg),
    centerLat: avgLat,
    centerLon: avgLon,
  };
}

function parseAirspaceClass(raw: unknown): WorldAirspace['airspaceClass'] | null {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'B' || s === 'C' || s === 'D' || s === 'E') return s;
  return null;
}

function simplifyRing(ring: Array<[number, number]>, maxPts = 64): Array<[number, number]> {
  if (ring.length <= maxPts) return ring;
  const step = ring.length / maxPts;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < maxPts; i++) {
    out.push(ring[Math.floor(i * step)]);
  }
  out.push(ring[ring.length - 1]);
  return out;
}

function extractRings(geom: GeoJsonFeature['geometry']): Array<Array<[number, number]>> {
  if (!geom || !geom.coordinates) return [];
  const rings: Array<Array<[number, number]>> = [];
  if (geom.type === 'Polygon') {
    const poly = geom.coordinates as Array<Array<[number, number]>>;
    if (poly[0] && poly[0].length >= 3) rings.push(simplifyRing(poly[0]));
  } else if (geom.type === 'MultiPolygon') {
    const multi = geom.coordinates as Array<Array<Array<[number, number]>>>;
    for (const poly of multi) {
      if (poly[0] && poly[0].length >= 3) rings.push(simplifyRing(poly[0]));
    }
  }
  return rings;
}

function ringCentroid(ring: Array<[number, number]>): { lat: number; lon: number } {
  let sumLat = 0;
  let sumLon = 0;
  for (const [lon, lat] of ring) {
    sumLon += lon;
    sumLat += lat;
  }
  const n = Math.max(1, ring.length);
  return { lat: sumLat / n, lon: sumLon / n };
}

/**
 * Fetches and caches official public-domain FAA Class B/C/D/E Airspace polygons
 * and 5-letter IFR Designated Points (fixes/waypoints) in 1-degree spatial buckets.
 */
export class AirspaceFixesService {
  private readonly cacheDir: string;
  private readonly memCache = new Map<string, BucketData>();
  private readonly inflight = new Map<string, Promise<BucketData>>();

  constructor(cacheDir = path.join(os.homedir(), '.axis-cache', 'faa')) {
    this.cacheDir = cacheDir;
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  public async queryNearby(
    lat: number,
    lon: number,
    radiusNm: number
  ): Promise<{ airspaces: WorldAirspace[]; fixes: WorldFix[]; runways: FaaSurveyRunway[] }> {
    const dLat = Math.max(0.5, Math.min(2.0, radiusNm / 60));
    const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const dLon = Math.max(0.5, Math.min(2.5, radiusNm / (60 * cosLat)));

    const minLa = Math.floor(lat - dLat);
    const maxLa = Math.floor(lat + dLat);
    const minLo = Math.floor(lon - dLon);
    const maxLo = Math.floor(lon + dLon);

    const keys: Array<{ la: number; lo: number; key: string }> = [];
    for (let la = minLa; la <= maxLa; la++) {
      for (let lo = minLo; lo <= maxLo; lo++) {
        keys.push({ la, lo, key: `${la}_${lo}` });
      }
    }

    // Cap bucket fetches per request to 9 buckets max
    const buckets = await Promise.all(keys.slice(0, 9).map((k) => this.getBucket(k.la, k.lo, k.key)));

    const airspaceById = new Map<string, WorldAirspace>();
    const fixByIdent = new Map<string, WorldFix>();
    const runways: FaaSurveyRunway[] = [];

    for (const b of buckets) {
      for (const a of b.airspaces) {
        airspaceById.set(a.id, a);
      }
      for (const f of b.fixes) {
        const distLat = (f.lat - lat) * 60;
        const distLon = (f.lon - lon) * 60 * cosLat;
        if (Math.hypot(distLat, distLon) <= radiusNm * 1.15) {
          fixByIdent.set(f.ident, f);
        }
      }
      for (const r of b.runways ?? []) {
        const distLat = (r.centerLat - lat) * 60;
        const distLon = (r.centerLon - lon) * 60 * cosLat;
        if (Math.hypot(distLat, distLon) <= Math.min(25, radiusNm * 1.15)) {
          runways.push(r);
        }
      }
    }

    return {
      airspaces: Array.from(airspaceById.values()).slice(0, 120),
      fixes: Array.from(fixByIdent.values()).slice(0, 120),
      runways,
    };
  }

  private async getBucket(la: number, lo: number, key: string): Promise<BucketData> {
    const cached = this.memCache.get(key);
    if (cached) return cached;

    const existing = this.inflight.get(key);
    if (existing) return existing;

    const p = this.loadBucket(la, lo, key).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, p);
    return p;
  }

  private async loadBucket(la: number, lo: number, key: string): Promise<BucketData> {
    const diskPath = path.join(this.cacheDir, `faa_v2_${key}.json`);
    if (fs.existsSync(diskPath)) {
      try {
        const stat = fs.statSync(diskPath);
        if (Date.now() - stat.mtimeMs < 28 * 24 * 3600 * 1000) {
          const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8')) as BucketData;
          this.memCache.set(key, parsed);
          return parsed;
        }
      } catch {
        // Re-fetch on corrupt cache
      }
    }

    const env = `${lo},${la},${lo + 1},${la + 1}`;
    const airUrl =
      `${FAA_AIRSPACE_URL}?geometry=${encodeURIComponent(env)}&geometryType=esriGeometryEnvelope&inSR=4326` +
      `&spatialRel=esriSpatialRelIntersects&outFields=OBJECTID,IDENT,NAME,CLASS,LOWER_VAL,UPPER_VAL` +
      `&returnGeometry=true&outSR=4326&f=geojson&resultRecordCount=120`;

    const fixUrl =
      `${FAA_FIXES_URL}?geometry=${encodeURIComponent(env)}&geometryType=esriGeometryEnvelope&inSR=4326` +
      `&spatialRel=esriSpatialRelIntersects&outFields=IDENT,TYPE_CODE&returnGeometry=true&outSR=4326&f=geojson&resultRecordCount=150`;

    const rwyUrl =
      `${FAA_RUNWAYS_URL}?geometry=${encodeURIComponent(env)}&geometryType=esriGeometryEnvelope&inSR=4326` +
      `&spatialRel=esriSpatialRelIntersects&outFields=DESIGNATOR,LENGTH,WIDTH` +
      `&returnGeometry=true&outSR=4326&f=geojson&resultRecordCount=250`;

    const airspaces: WorldAirspace[] = [];
    const fixes: WorldFix[] = [];
    const runways: FaaSurveyRunway[] = [];

    await Promise.all([
      fetch(airUrl, { signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok ? (r.json() as Promise<{ features?: GeoJsonFeature[] }>) : null))
        .then((geo) => {
          if (!geo?.features) return;
          for (const feat of geo.features) {
            const props = feat.properties ?? {};
            const cls = parseAirspaceClass(props.CLASS);
            if (!cls) continue;
            const rings = extractRings(feat.geometry);
            if (rings.length === 0) continue;
            const c = ringCentroid(rings[0]);
            airspaces.push({
              id: `${props.OBJECTID ?? ''}_${props.IDENT ?? ''}_${cls}_${props.LOWER_VAL ?? 0}`,
              ident: String(props.IDENT ?? ''),
              name: String(props.NAME ?? ''),
              airspaceClass: cls,
              lowerFt: Number(props.LOWER_VAL) || 0,
              upperFt: Number(props.UPPER_VAL) || 10000,
              centerLat: c.lat,
              centerLon: c.lon,
              rings,
            });
          }
        })
        .catch(() => {
          // Graceful fallback outside FAA coverage / offline
        }),
      fetch(fixUrl, { signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok ? (r.json() as Promise<{ features?: GeoJsonFeature[] }>) : null))
        .then((geo) => {
          if (!geo?.features) return;
          for (const feat of geo.features) {
            const props = feat.properties ?? {};
            const ident = String(props.IDENT ?? '').trim();
            if (!ident || ident.length !== 5 || !/^[A-Z]{5}$/.test(ident)) continue;
            const coords = feat.geometry?.coordinates as [number, number] | undefined;
            if (!coords || coords.length < 2) continue;
            fixes.push({
              ident,
              lon: coords[0],
              lat: coords[1],
              type: String(props.TYPE_CODE ?? 'RP'),
            });
          }
        })
        .catch(() => {
          // Graceful fallback
        }),
      fetch(rwyUrl, { signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok ? (r.json() as Promise<{ features?: GeoJsonFeature[] }>) : null))
        .then((geo) => {
          if (!geo?.features) return;
          for (const feat of geo.features) {
            const props = feat.properties ?? {};
            const rings = extractRings(feat.geometry);
            if (rings.length === 0) continue;
            const rwy = extractSurveyRunway(
              String(props.DESIGNATOR ?? ''),
              Number(props.LENGTH) || 0,
              Number(props.WIDTH) || 0,
              rings[0]
            );
            if (rwy) runways.push(rwy);
          }
        })
        .catch(() => {
          // Graceful fallback outside FAA coverage
        }),
    ]);

    const result: BucketData = { airspaces, fixes, runways };
    this.memCache.set(key, result);
    try {
      fs.writeFileSync(diskPath, JSON.stringify(result), 'utf8');
    } catch {
      // Ignore write error
    }
    return result;
  }
}
