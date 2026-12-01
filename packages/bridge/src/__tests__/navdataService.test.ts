import { describe, it, expect } from 'vitest';
import { NavdataService } from '../navdata/navdataService.js';
import type { NavAirport } from '../navdata/navdataService.js';

describe('NavdataService.queryNearby local airport retention', () => {
  it('never evicts local small airports (<= 15 NM) when radiusNm > 25 and many distant large airports exist', () => {
    const svc = new NavdataService();
    const internal = svc as unknown as {
      ready: boolean;
      airportCells: Map<string, NavAirport[]>;
      navaidCells: Map<string, unknown[]>;
    };
    internal.ready = true;

    const addAirport = (apt: NavAirport) => {
      const key = `${Math.floor(apt.lat)},${Math.floor(apt.lon)}`;
      const arr = internal.airportCells.get(key) ?? [];
      arr.push(apt);
      internal.airportCells.set(key, arr);
    };

    // Aircraft sitting on runway at KAWO (small airport)
    addAirport({
      ident: 'KAWO',
      name: 'Arlington Municipal Airport',
      type: 'small',
      lat: 48.1608,
      lon: -122.159,
      elevFt: 142,
      towered: false,
      longestRunwayFt: 5332,
      ctafMhz: 122.725,
      towerMhz: null,
      atisMhz: 135.625,
      runways: [
        {
          leIdent: '16',
          heIdent: '34',
          lengthFt: 5332,
          widthFt: 100,
          surface: 'ASPH',
          leLat: 48.168,
          leLon: -122.159,
          heLat: 48.153,
          heLon: -122.159,
          leHeadingDeg: 162,
        },
      ],
    });

    // Inject 100 distant "large" airports 25..65 NM away that previously evicted KAWO when maxAirports=75
    for (let i = 0; i < 100; i++) {
      const lat = 47.2 + (i % 10) * 0.05;
      const lon = -122.5 + Math.floor(i / 10) * 0.08;
      addAirport({
        ident: `KL${String(i).padStart(2, '0')}`,
        name: `Distant Hub ${i}`,
        type: 'large',
        lat,
        lon,
        elevFt: 400,
        towered: true,
        longestRunwayFt: 9500,
        ctafMhz: null,
        towerMhz: 119.9,
        atisMhz: 118.0,
        runways: [],
      });
    }

    const res = svc.queryNearby(48.1555, -122.1562, 75, 75, 45);
    expect(res.airports.length).toBe(75);
    expect(res.airports[0]?.ident).toBe('KAWO');
    expect(res.airports[0]?.runways.length).toBe(1);
  });
});
