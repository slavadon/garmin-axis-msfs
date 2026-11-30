import type { MetarReport } from '@axis/protocol';

interface CachedWeather {
  expiresAt: number;
  reports: MetarReport[];
}

interface AwcMetarJson {
  icaoId?: string;
  rawOb?: string;
  fltCat?: string;
  temp?: number | null;
  dewp?: number | null;
  wdir?: number | string | null;
  wspd?: number | null;
  wgst?: number | null;
  visib?: number | string | null;
  altim?: number | null;
  reportTime?: string | null;
}

interface AwcTafJson {
  icaoId?: string;
  rawTAF?: string;
}

/**
 * Live NOAA Aviation Weather Center METAR + TAF service (aviationweather.gov API)
 * with 5-minute TTL caching and zero API-key requirement.
 */
export class WeatherService {
  private readonly cache = new Map<string, CachedWeather>();

  public async getWeather(idsRaw: string[]): Promise<MetarReport[]> {
    const ids = [...new Set(idsRaw.map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9]{3,4}$/.test(s)))].slice(
      0,
      10
    );
    if (ids.length === 0) return [];

    const key = ids.join(',');
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.reports;
    }

    try {
      const [metarRes, tafRes] = await Promise.all([
        fetch(`https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(key)}&format=json`, {
          signal: AbortSignal.timeout(7000),
          headers: { 'User-Agent': 'Garmin-AXIS-MSFS-Bridge/0.1' },
        }),
        fetch(`https://aviationweather.gov/api/data/taf?ids=${encodeURIComponent(key)}&format=json`, {
          signal: AbortSignal.timeout(7000),
          headers: { 'User-Agent': 'Garmin-AXIS-MSFS-Bridge/0.1' },
        }).catch(() => null),
      ]);

      const metarJson = metarRes.ok ? ((await metarRes.json()) as AwcMetarJson[]) : [];
      const tafJson = tafRes && tafRes.ok ? ((await tafRes.json()) as AwcTafJson[]) : [];
      const tafMap = new Map<string, string>();
      for (const t of tafJson) {
        if (t.icaoId && t.rawTAF) tafMap.set(t.icaoId.toUpperCase(), t.rawTAF);
      }

      const reports: MetarReport[] = metarJson
        .filter((m) => m.icaoId && m.rawOb)
        .map((m) => {
          const icao = m.icaoId!.toUpperCase();
          const catRaw = (m.fltCat ?? '').toUpperCase();
          const flightCategory: MetarReport['flightCategory'] =
            catRaw === 'VFR' || catRaw === 'MVFR' || catRaw === 'IFR' || catRaw === 'LIFR'
              ? catRaw
              : 'UNK';
          // AWC returns altim in hPa/mb (e.g. 1013.2) -> convert to inHg!
          const altimInHg =
            typeof m.altim === 'number' && m.altim > 800
              ? Number((m.altim * 0.029529983).toFixed(2))
              : typeof m.altim === 'number'
                ? Number(m.altim.toFixed(2))
                : null;
          return {
            icao,
            rawOb: m.rawOb!,
            flightCategory,
            tempC: typeof m.temp === 'number' ? m.temp : null,
            dewpC: typeof m.dewp === 'number' ? m.dewp : null,
            windDirDeg: typeof m.wdir === 'number' ? m.wdir : null,
            windSpdKt: typeof m.wspd === 'number' ? m.wspd : null,
            windGustKt: typeof m.wgst === 'number' ? m.wgst : null,
            visibSm: m.visib !== undefined && m.visib !== null ? String(m.visib) : null,
            altimInHg,
            obsTime: m.reportTime ?? null,
            tafRaw: tafMap.get(icao) ?? null,
          };
        });

      this.cache.set(key, { expiresAt: Date.now() + 5 * 60_000, reports });
      return reports;
    } catch {
      return hit?.reports ?? [];
    }
  }
}
