import { describe, expect, it } from 'vitest';
import { carriedMessageId, planSwap } from '../contract';
import { swapSeed } from '../plan';
import { makeRng, reversePath, type Flight } from '../../engine';
import { NYC, T0, flight } from '../../engine/__tests__/helpers';

/** Mirror pair with ids whose swap roll is below (low) or at least (high) 0.15. */
function mirror(low: boolean): { a: Flight; b: Flight } {
  for (let i = 0; i < 1000; i++) {
    const a = flight({ id: `f-a-${i}`, seed: 'swap-a', departsAt: T0 });
    const bId = `f-b-${i}`;
    if ((makeRng(swapSeed(a.id, bId), 'swap').next() < 0.15) !== low) continue;
    return { a, b: { ...a, id: bId, path: reversePath(a.path) } };
  }
  throw new Error('no ids');
}

describe('planSwap', () => {
  it('returns a canonical flight_swaps row for a crossing with a low roll', () => {
    const { a, b } = mirror(true);
    const row = planSwap(b, [a], [])!;
    expect(row).not.toBeNull();
    expect(row.flight_a < row.flight_b).toBe(true);
    expect([row.flight_a, row.flight_b].sort()).toEqual([a.id, b.id].sort());
    expect(row.at).toBeGreaterThan(a.departsAt);
    expect(row.at).toBeLessThan(a.arrivesAt);
    expect(row.near_label.length).toBeGreaterThan(0);
  });

  it('gives the same row for the pair in any order', () => {
    const { a, b } = mirror(true);
    expect(planSwap(a, [b], [])).toEqual(planSwap(b, [a], []));
  });

  it('returns null for a high roll', () => {
    const { a, b } = mirror(false);
    expect(planSwap(a, [b], [])).toBeNull();
  });

  it('returns null with no others, or only far flights, or a return flight', () => {
    const { a, b } = mirror(true);
    expect(planSwap(a, [], [])).toBeNull();
    expect(planSwap(a, [flight({ id: 'far', origin: NYC, dest: [-73, 41], departsAt: T0 })], [])).toBeNull();
    expect(planSwap(a, [{ ...b, kind: 'return' }], [])).toBeNull();
    expect(planSwap({ ...a, kind: 'return' }, [b], [])).toBeNull();
  });
});

describe('carriedMessageId', () => {
  const rec = { message_id: 'm1', arrives_at: 1000 };
  const other = { message_id: 'm2' };
  it('carries the other message when the swap is before the arrival', () => {
    expect(carriedMessageId(rec, { at: 999 }, other)).toBe('m2');
  });
  it('carries the own message with no swap', () => {
    expect(carriedMessageId(rec, null, other)).toBe('m1');
  });
  it('carries the own message when the swap is at or after the arrival', () => {
    expect(carriedMessageId(rec, { at: 1000 }, other)).toBe('m1');
    expect(carriedMessageId(rec, { at: 1500 }, other)).toBe('m1');
  });
});
