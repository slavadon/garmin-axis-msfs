import { describe, expect, it } from 'vitest';
import type { WorldAirport } from '@axis/protocol';
import { evaluateSmartGlideAirports } from './smartGlideEngine.js';

const mkApt = (ident: string, lat: number, lon: number, elevFt: number, rwyFt: number): WorldAirport => ({
  ident,
  name: ident,
  type: 'medium',
  towered: rwyFt >= 5000,
  lat,
  lon,
  elevFt,
  longestRunwayFt: rwyFt,
  ctafMhz: 122.725,
  towerMhz: null,
  atisMhz: null,
  runways: [],
});

describe('SmartGlideEngine', () => {
  it('ranks reachable airports above unreachable ones and accounts for headwind/tailwind', () => {
    const airports = [
      mkApt('FAR', 48.5, -122.16, 200, 8000), // ~20 NM north (unreachable from 5000 ft)
      mkApt('NEAR', 48.22, -122.16, 150, 5000), // ~3.6 NM north (easily reachable!)
      mkApt('SOUTH', 48.10, -122.16, 150, 5000), // ~3.6 NM south
    ];

    // Strong 25 kt north wind (headwind going north, tailwind going south!)
    const ranked = evaluateSmartGlideAirports({
      acLat: 48.16,
      acLon: -122.16,
      acAltFt: 4500,
      bestGlideKt: 68,
      glideRatio: 9.0,
      windDirTrueDeg: 360,
      windSpeedKt: 25,
      airports,
    });

    expect(ranked[0].airport.ident).toBe('SOUTH'); // Tailwind makes SOUTH have much higher altitude margin!
    expect(ranked[0].reachable).toBe(true);
    expect(ranked[0].marginFt).toBeGreaterThan(ranked[1].marginFt);
    expect(ranked.find((r) => r.airport.ident === 'FAR')?.reachable).toBe(false);
  });
});
