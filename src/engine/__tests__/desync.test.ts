import { describe, expect, it } from 'vitest';
import { desyncScore, kendallTauDistance } from '../desync';

describe('kendall tau', () => {
  it('0 for in-order, n(n-1)/2 for reversed', () => {
    expect(kendallTauDistance([1, 2, 3, 4])).toBe(0);
    expect(kendallTauDistance([4, 3, 2, 1])).toBe(6);
    expect(kendallTauDistance([])).toBe(0);
  });

  it('counts a single overtake', () => {
    expect(kendallTauDistance([2, 1, 3])).toBe(1);
  });

  it('desyncScore orders by arrival', () => {
    // reply (sent later) lands before the question
    expect(
      desyncScore([
        { id: 'q', sentAt: 100, arrivesAt: 900 },
        { id: 'r', sentAt: 200, arrivesAt: 500 },
      ]),
    ).toBe(1);
  });
});
