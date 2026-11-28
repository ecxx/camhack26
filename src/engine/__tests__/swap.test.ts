import { describe, expect, it } from 'vitest';
import { closestApproach, detectSwap, effectiveEnd, makeRng, reversePath, type Flight } from '..';
import { NYC, T0, flight } from './helpers';

const MIN = 60_000;

// A and its mirror B: same timeline, reversed path. They meet at the middle of the route.
function pair(gapMs = 0): { a: Flight; b: Flight } {
  const a = flight({ id: 'bbbb', seed: 'swap-a', departsAt: T0 });
  const b: Flight = {
    ...a,
    id: 'aaaa',
    path: reversePath(a.path),
    departsAt: T0 + gapMs,
    arrivesAt: a.arrivesAt + gapMs,
  };
  return { a, b };
}

/** A seed string whose swap roll is below (low) or at least (high) 0.15. */
function seedWithRoll(low: boolean): string {
  for (let i = 0; i < 1000; i++) {
    const s = `roll-${i}`;
    if ((makeRng(s, 'swap').next() < 0.15) === low) return s;
  }
  throw new Error('no seed');
}

describe('closestApproach', () => {
  it('finds a crossing of two opposite flights', () => {
    const { a, b } = pair();
    const ca = closestApproach(a, b)!;
    expect(ca.distanceKm).toBeLessThan(3);
    expect(ca.at).toBeGreaterThan(a.departsAt);
    expect(ca.at).toBeLessThan(a.arrivesAt);
  });

  it('returns null when the time windows do not overlap', () => {
    const { a, b } = pair(a_len() + 60 * MIN);
    expect(closestApproach(a, b)).toBeNull();
  });

  it('returns null when the bounding boxes are far apart', () => {
    const a = flight({ id: 'a', departsAt: T0 });
    const far = flight({ id: 'b', origin: NYC, dest: [-73, 41], departsAt: T0 });
    expect(closestApproach(a, far)).toBeNull();
  });

  it('does not see a crossing after the effective end', () => {
    const { a, b } = pair();
    const full = closestApproach(a, b)!;
    const early = closestApproach(a, b, { a: full.at - 20 * MIN })!;
    expect(early.at).toBeLessThanOrEqual(full.at - 20 * MIN);
    expect(early.distanceKm).toBeGreaterThan(3);
  });
});

function a_len(): number {
  const f = flight({ id: 'x', seed: 'swap-a', departsAt: T0 });
  return f.arrivesAt - f.departsAt;
}

describe('detectSwap', () => {
  it('swaps when close and the roll is below 0.15', () => {
    const { a, b } = pair();
    const s = detectSwap(a, b, seedWithRoll(true))!;
    expect(s).not.toBeNull();
    expect(s.distanceKm).toBeLessThan(3);
    expect(s.at).toBeGreaterThan(a.departsAt);
    expect(s.at).toBeLessThan(a.arrivesAt);
  });

  it('puts the pair in canonical order, in any argument order', () => {
    const { a, b } = pair();
    const seed = seedWithRoll(true);
    const s1 = detectSwap(a, b, seed)!;
    const s2 = detectSwap(b, a, seed)!;
    expect(s1.flightA < s1.flightB).toBe(true);
    expect(s2.flightA).toBe(s1.flightA);
    expect(s2.flightB).toBe(s1.flightB);
    expect(s2.at).toBe(s1.at);
  });

  it('does not swap when the roll is 0.15 or more', () => {
    const { a, b } = pair();
    expect(detectSwap(a, b, seedWithRoll(false))).toBeNull();
  });

  it('is deterministic', () => {
    const { a, b } = pair();
    const seed = seedWithRoll(true);
    expect(detectSwap(a, b, seed)).toEqual(detectSwap(a, b, seed));
  });

  it('does not swap flights that stay apart', () => {
    const a = flight({ id: 'a', departsAt: T0 });
    const far = flight({ id: 'b', origin: NYC, dest: [-73, 41], departsAt: T0 });
    expect(detectSwap(a, far, seedWithRoll(true))).toBeNull();
  });

  it('skips a flight that has an interceptor', () => {
    const { a, b } = pair();
    const chaser: Flight = { ...flight({ id: 'c', kind: 'intercept', departsAt: T0 + MIN }), parentFlightId: a.id, caughtAt: null };
    expect(detectSwap(a, b, seedWithRoll(true), [chaser])).toBeNull();
  });

  it('skips a flight that a chaser caught before the closest approach', () => {
    const { a, b } = pair();
    const mid = closestApproach(a, b)!.at;
    const chaser: Flight = { ...flight({ id: 'c', kind: 'intercept', departsAt: T0 }), parentFlightId: b.id, caughtAt: mid - 10 * MIN };
    expect(effectiveEnd(b, [chaser])).toBe(mid - 10 * MIN);
    expect(detectSwap(a, b, seedWithRoll(true), [chaser])).toBeNull();
  });

  it('skips a lost flight that is gone before the closest approach', () => {
    const { a, b } = pair();
    const mid = closestApproach(a, b)!.at;
    const lost: Flight = { ...b, outcome: 'lost', arrivesAt: mid - 5 * MIN };
    expect(detectSwap(a, lost, seedWithRoll(true))).toBeNull();
  });

  it('gives the town near the swap point', () => {
    const { a, b } = pair();
    const towns = [{ name: 'Peterborough', lat: 52.57, lng: -0.24 }];
    const s = detectSwap(a, b, seedWithRoll(true), [], [{ name: 'Nowhere', lat: 0, lng: 0 }, ...towns]);
    expect(s).not.toBeNull();
    expect(typeof s!.nearLabel).toBe('string');
    expect(s!.nearLabel.length).toBeGreaterThan(0);
  });
});
