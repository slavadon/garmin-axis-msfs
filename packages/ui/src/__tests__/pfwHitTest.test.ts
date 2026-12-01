import { describe, expect, it } from 'vitest';
import { hitTestPfw } from '../pfw/PfwCanvas.js';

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
});
