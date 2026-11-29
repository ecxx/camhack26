import { describe, expect, it } from 'vitest';
import type { PigeonRow } from '../../../api/contract';
import { chaseOutlook, chaserKmh } from '../helpers';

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

describe('chaserKmh (bug N2: the sheet ignored hunger)', () => {
  const H = 3_600_000;
  const now = 1_000 * H;
  const bird = (fedAgoH: number, personality: PigeonRow['personality'] = 'loyal'): PigeonRow => ({
    id: 'p1',
    owner_id: 'u1',
    name: 'Nessie',
    personality,
    base_speed_kmh: 80,
    fed_at: now - fedAgoH * H,
    source: 'starter',
    parent_id: null,
    skin: null,
    egg_id: null,
    lure_id: null,
    created_at: '2026-01-01T00:00:00Z',
  });

  it('a fed chaser gets the urgency only: 80 x 1.25', () => {
    expect(chaserKmh(bird(1), now)).toBeCloseTo(100);
  });
  it('a starving chaser is 25% slower', () => {
    expect(chaserKmh(bird(48), now)).toBeCloseTo(75);
  });
  it('the personality counts (lazy x0.9)', () => {
    expect(chaserKmh(bird(1, 'lazy'), now)).toBeCloseTo(90);
  });
  it('the drone counts when the caller passes it, and hunger does not', () => {
    expect(chaserKmh(bird(48), now, ['gov_drone'])).toBeCloseTo(300);
  });
  it('the field case: a starving chaser at a 33 km gap is not "can catch up"', () => {
    // The old chip used 80 x 1.25 = 100 and said "catch". The real chaser does 75 km/h.
    expect(chaseOutlook(33, 300, 80, 100)).toBe('catch');
    expect(chaseOutlook(33, 300, 80, chaserKmh(bird(48), now))).toBe('stop');
  });
});
