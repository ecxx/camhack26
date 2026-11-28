import { describe, expect, it } from 'vitest';
import { MAX_CHARS, payloadMult } from '../payload';

describe('payloadMult', () => {
  it('endpoints', () => {
    expect(payloadMult(0)).toBe(1);
    expect(payloadMult(40)).toBe(1);
    expect(payloadMult(280)).toBeCloseTo(0.65, 12);
    expect(payloadMult(1000)).toBeCloseTo(0.65, 12);
    expect(MAX_CHARS).toBe(280);
  });

  it('is linear across 40..280 with no dead zone', () => {
    expect(payloadMult(160)).toBeCloseTo(1 - 0.35 * 0.5, 12);
    expect(payloadMult(279)).toBeGreaterThan(payloadMult(280));
    let prev = 1;
    for (let c = 40; c <= 280; c++) {
      const m = payloadMult(c);
      expect(m).toBeLessThanOrEqual(prev);
      prev = m;
    }
  });
});
