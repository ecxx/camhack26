import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRng, reversePath, type Flight } from '../../engine';
import { T0, flight } from '../../engine/__tests__/helpers';
import { flightToInsert, type FlightRec, type FlightRow } from '../contract';
import { setClientForTests } from '../internal';
import { swapSeed } from '../plan';
import { mergeSwaps, storeSwaps, swapCandidates } from '../swaps';
import { fakeClient, pgError } from './fakeSupabase';

const NOW = T0 + 3_600_000;
vi.mock('../../clock', async (orig) => ({ ...(await orig<typeof import('../../clock')>()), now: () => NOW }));

const CONV = 'conv-1';
const rec = (f: Flight, messageId: string, from = 'u1', to = 'u2'): FlightRec => ({
  flight: f,
  meta: { conversationId: CONV, messageId, fromUser: from, toUser: to, createdBy: from, origin: f.path[0], dest: f.path[f.path.length - 1] },
});
const row = (r: FlightRec): FlightRow => ({
  ...(flightToInsert(r.flight, {
    conversationId: CONV,
    messageId: r.meta.messageId,
    fromUser: r.meta.fromUser,
    toUser: r.meta.toUser,
  }) as FlightRow),
  created_by: r.meta.createdBy,
  created_at: '',
});

/** Mirror pair with ids whose swap roll is below 0.15. */
function mirror(): { a: Flight; b: Flight } {
  for (let i = 0; i < 1000; i++) {
    const a = flight({ id: `f-a-${i}`, seed: 'swap-a', departsAt: T0 });
    const bId = `f-b-${i}`;
    if (makeRng(swapSeed(a.id, bId), 'swap').next() >= 0.15) continue;
    return { a, b: { ...a, id: bId, path: reversePath(a.path) } };
  }
  throw new Error('no ids');
}

describe('swapCandidates (the others filter)', () => {
  const nf = rec(flight({ id: 'new', departsAt: NOW }), 'm-new');
  const other = (id: string, over: Partial<Flight> = {}, messageId = `m-${id}`) =>
    rec({ ...flight({ id, departsAt: T0 }), ...over }, messageId);
  const ids = (recs: FlightRec[], swapped: string[] = []) =>
    swapCandidates(nf, [nf, ...recs], new Set(swapped), NOW).map((f) => f.id);

  it('keeps a delivery in the air', () => {
    expect(ids([other('a')])).toEqual(['a']);
  });
  it('removes the new flight and flights of the same message (siblings, intercepts of one unsend)', () => {
    expect(ids([other('sib', {}, 'm-new'), other('sib2', { kind: 'intercept' }, 'm-new')])).toEqual([]);
  });
  it('removes flights that have a swap row', () => {
    expect(ids([other('a'), other('b')], ['a'])).toEqual(['b']);
  });
  it('removes flights that are not in the air at now()', () => {
    expect(ids([other('landed', { arrivesAt: NOW - 1 }), other('future', { departsAt: NOW + 1 })])).toEqual([]);
  });
  it('removes kinds other than delivery and intercept', () => {
    expect(ids([other('r', { kind: 'return' }), other('w', { kind: 'wild' }), other('i', { kind: 'intercept' })])).toEqual(['i']);
  });
});

describe('mergeSwaps', () => {
  it('converts at to a number and skips known pairs', () => {
    const prev = mergeSwaps([], [{ flight_a: 'a', flight_b: 'b', at: '5' as unknown as number, near_label: 'x' }]);
    expect(prev[0].at).toBe(5);
    expect(mergeSwaps(prev, [{ flight_a: 'a', flight_b: 'b', at: 5, near_label: 'x' }])).toBe(prev);
  });
});

describe('storeSwaps', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    setClientForTests(undefined);
    vi.restoreAllMocks();
  });

  function setup(insertError: unknown) {
    const { a, b } = mirror();
    const ra = rec(a, 'm-a', 'u1', 'u2');
    const rb = rec(b, 'm-b', 'u2', 'u1');
    const fake = fakeClient((call) => {
      if (call.table === 'flights') return { data: [row(ra), row(rb)], error: null };
      if (call.table === 'flight_swaps' && call.op === 'insert') return { data: null, error: insertError };
      return { data: [], error: null };
    });
    setClientForTests(fake.client);
    return { ...fake, ra, rb };
  }

  it('inserts the planned row', async () => {
    const { calls, rb } = setup(null);
    await storeSwaps([rb]);
    const ins = calls.filter((c) => c.table === 'flight_swaps' && c.op === 'insert');
    expect(ins).toHaveLength(1);
    const p = ins[0].payload as { flight_a: string; flight_b: string };
    expect(p.flight_a < p.flight_b).toBe(true);
  });

  it('ignores 23505 on insert (no error, nothing logged)', async () => {
    const { calls, rb } = setup(pgError('23505'));
    await expect(storeSwaps([rb])).resolves.toBeUndefined();
    expect(calls.some((c) => c.table === 'flight_swaps' && c.op === 'insert')).toBe(true);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('logs and swallows another error', async () => {
    const { rb } = setup(pgError('42501'));
    await expect(storeSwaps([rb])).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it('does not plan for a flight that has a swap row', async () => {
    const { a, b } = mirror();
    const ra = rec(a, 'm-a');
    const rb = rec(b, 'm-b', 'u2', 'u1');
    const fake = fakeClient((call) => {
      if (call.table === 'flights') return { data: [row(ra), row(rb)], error: null };
      if (call.table === 'flight_swaps' && call.op === 'select') return { data: [{ flight_a: a.id, flight_b: 'zzz', at: 1, near_label: '' }], error: null };
      return { data: [], error: null };
    });
    setClientForTests(fake.client);
    await storeSwaps([rb]);
    expect(fake.calls.some((c) => c.op === 'insert')).toBe(false);
  });
});
