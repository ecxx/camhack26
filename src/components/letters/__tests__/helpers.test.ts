import { describe, expect, it } from 'vitest';
import { chaseOutlook } from '../helpers';

describe('chaseOutlook', () => {
  it('stop when the chaser is not faster', () => {
    expect(chaseOutlook(10, 100, 80, 80)).toBe('stop');
    expect(chaseOutlook(10, 100, 100, 80)).toBe('stop');
  });
  it('catch when the chaser closes the gap before the target lands', () => {
    // 20 km gap at 25 km/h closing: 0.8 h. Target needs 100 / 80 = 1.25 h.
    expect(chaseOutlook(20, 100, 80, 105)).toBe('catch');
  });
  it('far when the target lands first (the field case)', () => {
    // 375 km gap, 100 km/h vs 80 km/h: 18.75 h to catch. About 1.2 h left.
    expect(chaseOutlook(375, 100, 80, 100)).toBe('far');
  });
});
