import { describe, expect, it } from 'vitest';
import { solveCatch } from '../catch';
import { kmAt } from '../position';
import { makeRng } from '../rng';
import { buildFlight } from '../timeline';
import type { Flight, Personality } from '../types';
import { CAMBRIDGE, EDINBURGH, T0 } from './helpers';

const PERS: Personality[] = ['lazy', 'showoff', 'loyal', 'chaotic'];

/** Reference: step at 1 s and take the first time the chaser is at/after the target. */
function bruteForce(target: Flight, chaser: Flight, stepMs = 1000): number | null {
  const end = Math.min(target.arrivesAt, chaser.arrivesAt);
  for (let t = chaser.departsAt; t < end; t += stepMs) {
    if (kmAt(chaser, t).km >= kmAt(target, t).km) return t;
  }
  return null;
}

function pair(i: number) {
  const r = makeRng(`pair${i}`);
  const target = buildFlight({
    id: `target${i}`,
    kind: 'delivery',
    pigeon: { id: 'a', personality: r.pick(PERS), baseSpeedKmh: r.range(60, 90), fedAt: T0 },
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt: T0,
    eventMult: r.range(1, 4),
    chars: r.int(0, 280),
  });
  const delay = r.range(0, 0.9) * (target.arrivesAt - target.departsAt);
  const chaser = buildFlight({
    id: `chaser${i}`,
    kind: 'intercept',
    pigeon: { id: 'b', personality: r.pick(PERS), baseSpeedKmh: r.range(60, 90), fedAt: T0 },
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    path: target.path,
    departsAt: T0 + delay,
    speedMult: 1.25,
    eventMult: r.range(0, 3),
  });
  return { target, chaser };
}

describe('solveCatch', () => {
  it('agrees with 1s brute-force stepping on random pairs', () => {
    let caught = 0;
    let escaped = 0;
    for (let i = 0; i < 250; i++) {
      const { target, chaser } = pair(i);
      const exact = solveCatch(target, chaser);
      const brute = bruteForce(target, chaser);
      if (brute == null) {
        // Allow the exact solve to find a catch within the last stepping interval.
        if (exact) expect(exact.t).toBeGreaterThan(Math.min(target.arrivesAt, chaser.arrivesAt) - 1000);
        escaped++;
      } else {
        expect(exact).not.toBeNull();
        expect(exact!.t).toBeGreaterThan(brute - 1000 - 1e-6);
        expect(exact!.t).toBeLessThanOrEqual(brute + 1e-6);
        // chaser and target really are at the same km
        expect(Math.abs(kmAt(chaser, exact!.t).km - kmAt(target, exact!.t).km)).toBeLessThan(1e-3);
        caught++;
      }
    }
    // the sample must exercise both outcomes
    expect(caught).toBeGreaterThan(20);
    expect(escaped).toBeGreaterThan(5);
  });

  it('returns null when the target is already gone before the chaser departs', () => {
    const target = buildFlight({
      id: 't',
      kind: 'delivery',
      pigeon: { id: 'a', personality: 'loyal', baseSpeedKmh: 80, fedAt: T0 },
      origin: CAMBRIDGE,
      dest: EDINBURGH,
      departsAt: T0,
    });
    const chaser = buildFlight({
      id: 'c',
      kind: 'intercept',
      pigeon: { id: 'b', personality: 'loyal', baseSpeedKmh: 80, fedAt: T0 },
      origin: CAMBRIDGE,
      dest: EDINBURGH,
      path: target.path,
      departsAt: target.arrivesAt + 1000,
    });
    expect(solveCatch(target, chaser)).toBeNull();
  });

  it('a chaser leaving with the target at 1.25x speed catches it', () => {
    const base = pair(0);
    const target = base.target;
    const chaser = buildFlight({
      id: 'c',
      kind: 'intercept',
      pigeon: { id: 'b', personality: 'loyal', baseSpeedKmh: 120, fedAt: T0 },
      origin: CAMBRIDGE,
      dest: EDINBURGH,
      path: target.path,
      departsAt: T0 + 60_000,
      eventMult: 0,
    });
    const hit = solveCatch(target, chaser);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeLessThan(target.arrivesAt);
  });
});
