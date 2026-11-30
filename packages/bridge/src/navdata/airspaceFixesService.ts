import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorldAirspace, WorldFix } from '@axis/protocol';

interface BucketData {
  airspaces: WorldAirspace[];
  fixes: WorldFix[];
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
  ): Promise<{ airspaces: WorldAirspace[]; fixes: WorldFix[] }> {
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
    }

    return {
      airspaces: Array.from(airspaceById.values()).slice(0, 120),
      fixes: Array.from(fixByIdent.values()).slice(0, 120),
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
    const diskPath = path.join(this.cacheDir, `faa_${key}.json`);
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

    const airspaces: WorldAirspace[] = [];
    const fixes: WorldFix[] = [];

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
    ]);

    const result: BucketData = { airspaces, fixes };
    this.memCache.set(key, result);
    try {
      fs.writeFileSync(diskPath, JSON.stringify(result), 'utf8');
    } catch {
      // Ignore write error
    }
    return result;
  }
}
