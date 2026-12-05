import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildQrMatrix,
  computeCurrentAiracCycle,
  NavigraphChartsService,
  projectLatLonToChartPixel,
} from './navigraphChartsService.js';

describe('NavigraphChartsService & AIRAC Helpers', () => {
  it('computes exact official ICAO 28-day AIRAC cycles across year boundaries', () => {
    expect(computeCurrentAiracCycle(new Date('2025-01-23T12:00:00Z')).cycle).toBe('2501');
    expect(computeCurrentAiracCycle(new Date('2026-01-22T12:00:00Z')).cycle).toBe('2601');
    expect(computeCurrentAiracCycle(new Date('2026-11-26T12:00:00Z')).cycle).toBe('2612');
    expect(computeCurrentAiracCycle(new Date('2026-12-05T12:00:00Z')).cycle).toBe('2612');
    expect(computeCurrentAiracCycle(new Date('2026-12-24T12:00:00Z')).cycle).toBe('2613');
  });

  it('projects WGS84 lat/lon onto Navigraph planview pixel coordinates (SW=(x1,y1), NE=(x2,y2), top-left origin)', () => {
    const planview = {
      pixels: { x1: 100, y1: 1100, x2: 900, y2: 300 },
      latlng: { lng1: -122.6, lat1: 48.3, lng2: -122.2, lat2: 48.7 },
    };

    // SW corner -> (100, 1100)
    const sw = projectLatLonToChartPixel(48.3, -122.6, planview);
    expect(sw).not.toBeNull();
    expect(sw!.x).toBeCloseTo(100, 3);
    expect(sw!.y).toBeCloseTo(1100, 3);
    expect(sw!.inBounds).toBe(true);

    // NE corner -> (900, 300)
    const ne = projectLatLonToChartPixel(48.7, -122.2, planview);
    expect(ne!.x).toBeCloseTo(900, 3);
    expect(ne!.y).toBeCloseTo(300, 3);
    expect(ne!.inBounds).toBe(true);

    // Center midpoint -> (500, 700)
    const mid = projectLatLonToChartPixel(48.5, -122.4, planview);
    expect(mid!.x).toBeCloseTo(500, 3);
    expect(mid!.y).toBeCloseTo(700, 3);
    expect(mid!.inBounds).toBe(true);

    // Way outside chart -> inBounds false
    const outside = projectLatLonToChartPixel(47.0, -122.4, planview);
    expect(outside!.inBounds).toBe(false);
  });

  it('builds a valid square scannable QR code matrix for Navigraph verification URIs', () => {
    const m = buildQrMatrix('https://navigraph.com/code?user_code=ABCD-EFGH');
    expect(m.length).toBeGreaterThanOrEqual(21);
    expect(m.every((row) => row.length === m.length)).toBe(true);
    const darkCount = m.flat().filter(Boolean).length;
    expect(darkCount).toBeGreaterThan(50);
    expect(darkCount).toBeLessThan(m.length * m.length);
  });

  it('persists Navigraph API client credentials cleanly in isolated session directory', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axis-ng-test-'));
    try {
      const svc = new NavigraphChartsService(tmpDir);
      const before = svc.getStatus();
      expect(before.airacCycle).toMatch(/^\d{4}$/);

      const after = svc.setCredentials('test-client-id', 'test-client-secret');
      expect(after.configured).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, 'navigraph-session.json'))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
