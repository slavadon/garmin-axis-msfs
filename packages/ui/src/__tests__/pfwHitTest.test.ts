import { describe, expect, it } from 'vitest';
import { hitTestPfw, projectHeadingUpNm } from '../pfw/PfwCanvas.js';
import { pointInAirspacePolygon } from '../mfw/VsdCanvas.js';

describe('PfwCanvas direct-touch hitTestPfw', () => {
  it('maps Split PFD (566x640) interactive boxes accurately', () => {
    expect(hitTestPfw(283, 18, 566, 640)).toBe('AFCS_FMA');
    expect(hitTestPfw(75, 60, 566, 640)).toBe('IAS_BUG');
    expect(hitTestPfw(484, 60, 566, 640)).toBe('ALT_BUG');
    expect(hitTestPfw(484, 376, 566, 640)).toBe('BARO');
    expect(hitTestPfw(198, 342, 566, 640)).toBe('HDG_PILL');
    expect(hitTestPfw(368, 342, 566, 640)).toBe('DTK_PILL');
    expect(hitTestPfw(283, 509, 566, 640)).toBe('HSI_CENTER');
    expect(hitTestPfw(283, 217, 566, 640)).toBeNull();
  });

  it('maps Full-Screen PFD (1132x640) centered instrument cluster accurately', () => {
    const cx = 566;
    expect(hitTestPfw(cx, 18, 1132, 640)).toBe('AFCS_FMA');
    // IAS header is left of centered 650px band (cx - 325 + 31 = 272..376)
    expect(hitTestPfw(320, 60, 1132, 640)).toBe('IAS_BUG');
    // ALT header & BARO are right of centered 650px band (cx + 325 - 4 - 28 - 102 = 757..859)
    expect(hitTestPfw(805, 60, 1132, 640)).toBe('ALT_BUG');
    expect(hitTestPfw(805, 376, 1132, 640)).toBe('BARO');
    expect(hitTestPfw(cx - 85, 342, 1132, 640)).toBe('HDG_PILL');
    expect(hitTestPfw(cx + 85, 342, 1132, 640)).toBe('DTK_PILL');
    expect(hitTestPfw(cx, 509, 1132, 640)).toBe('HSI_CENTER');
    // Far left/right SVT sky/terrain area returns null
    expect(hitTestPfw(80, 300, 1132, 640)).toBeNull();
    expect(hitTestPfw(1050, 300, 1132, 640)).toBeNull();
  });

  it('maps narrow iPad 1024x768 Split PFD (445x640) without overlap', () => {
    const cx = 222.5;
    expect(hitTestPfw(cx, 18, 445, 640)).toBe('AFCS_FMA');
    expect(hitTestPfw(50, 60, 445, 640)).toBe('IAS_BUG');
    expect(hitTestPfw(375, 60, 445, 640)).toBe('ALT_BUG');
    expect(hitTestPfw(375, 376, 445, 640)).toBe('BARO');
    expect(hitTestPfw(cx - 60, 372, 445, 640)).toBe('HDG_PILL');
    expect(hitTestPfw(cx + 60, 372, 445, 640)).toBe('DTK_PILL');
    expect(hitTestPfw(cx, 509, 445, 640)).toBe('HSI_CENTER');
  });

  it('projects Heading-Up HSI map targets ahead (-y) and right (+x) across all headings', () => {
    // Heading 090 (East): a waypoint 1 NM due East is dead ahead (x=0, y=-10)
    const eastTarget = projectHeadingUpNm(0, 1 / 60, 0, 0, 90, 10);
    expect(eastTarget.x).toBeCloseTo(0, 3);
    expect(eastTarget.y).toBeCloseTo(-10, 3);

    // Heading 090 (East): a waypoint 1 NM due South is directly to our right (x=+10, y=0)
    const southTarget = projectHeadingUpNm(-1 / 60, 0, 0, 0, 90, 10);
    expect(southTarget.x).toBeCloseTo(10, 3);
    expect(southTarget.y).toBeCloseTo(0, 3);

    // Heading 180 (South): a waypoint 1 NM due South is dead ahead (x=0, y=-10)
    const southAhead = projectHeadingUpNm(-1 / 60, 0, 0, 0, 180, 10);
    expect(southAhead.x).toBeCloseTo(0, 3);
    expect(southAhead.y).toBeCloseTo(-10, 3);
  });

  it('accurately detects points inside and outside airspace polygons for VSD shelves', () => {
    // Simple Class D square around KPAE (~47.9N, -122.28W)
    const kpaeSquare: Array<[number, number]> = [
      [-122.35, 47.85],
      [-122.20, 47.85],
      [-122.20, 47.95],
      [-122.35, 47.95],
    ];
    expect(pointInAirspacePolygon(-122.28, 47.90, kpaeSquare)).toBe(true);
    expect(pointInAirspacePolygon(-122.10, 47.90, kpaeSquare)).toBe(false);
    expect(pointInAirspacePolygon(-122.28, 48.05, kpaeSquare)).toBe(false);
  });
});
