import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Flight } from '../../engine';
import type { PigeonRow } from '../contract';
import { setClientForTests } from '../internal';
import { fakeClient, filterValue, pgError } from './fakeSupabase';

// derivePigeonStatus is a U1 function. Control it here to test the fallback and the flight pick.
const derive = vi.hoisted(() => ({ impl: null as null | ((id: string, f: readonly Flight[], t: number) => string) }));
vi.mock('../contract', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../contract')>();
  return {
    ...orig,
    derivePigeonStatus: (id: string, f: readonly Flight[], t: number) => {
      if (!derive.impl) throw new Error('not implemented: derivePigeonStatus (owner U1)');
      return derive.impl(id, f, t);
    },
  };
});

const { createStarterFlock, getPigeons, pickStarterPigeons, pigeonStatuses, renamePigeon, PERSONALITY_LIST } = await import(
  '../pigeons'
);

const UID = 'user-1';

const pigeon = (id: string, over: Partial<PigeonRow> = {}): PigeonRow => ({
  id,
  owner_id: UID,
  name: id,
  personality: 'loyal',
  base_speed_kmh: 80,
  fed_at: 0,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '2026-11-28T10:00:00Z',
  ...over,
});

const flight = (id: string, pigeonId: string | null, departsAt: number): Flight => ({
  id,
  kind: 'delivery',
  pigeonId,
  seed: id,
  path: [
    [0, 0],
    [1, 1],
  ],
  timeline: [],
  departsAt,
  arrivesAt: departsAt + 100,
  outcome: 'delivered',
  distanceKm: 10,
  payloadMult: 1,
  rainMm: 0,
  damage: 0,
});

afterEach(() => {
  setClientForTests(undefined);
  derive.impl = null;
});

describe('createStarterFlock', () => {
  it('does not insert when the user already has pigeons', async () => {
    const existing = [pigeon('p1'), pigeon('p2')];
    const fake = fakeClient((call) => {
      if (call.op === 'select') {
        expect(filterValue(call, 'owner_id')).toBe(UID);
        return { data: existing, error: null };
      }
      throw new Error('unexpected write');
    }, UID);
    setClientForTests(fake.client);
    await expect(createStarterFlock()).resolves.toEqual(existing);
    expect(fake.calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('inserts 2 starter pigeons with different personalities', async () => {
    const fake = fakeClient((call) => {
      if (call.op === 'select') return { data: [], error: null };
      return { data: (call.payload as PigeonRow[]).map((r) => ({ ...pigeon(r.id), ...r })), error: null };
    }, UID);
    setClientForTests(fake.client);
    const out = await createStarterFlock();
    const insert = fake.calls.find((c) => c.op === 'insert')!;
    const rows = insert.payload as PigeonRow[];
    expect(rows).toHaveLength(2);
    expect(rows[0].personality).not.toBe(rows[1].personality);
    expect(rows[0].name).not.toBe(rows[1].name);
    for (const r of rows) {
      expect(r.owner_id).toBe(UID);
      expect(r.base_speed_kmh).toBe(80);
      expect(r.source).toBe('starter');
      expect(Number.isInteger(r.fed_at)).toBe(true);
    }
    expect(insert.returning).toBe(true);
    expect(out).toHaveLength(2);
  });

  it('maps the cap refusal to forbidden', async () => {
    const fake = fakeClient((call) =>
      call.op === 'select' ? { data: [], error: null } : { data: null, error: pgError('23514', 'pigeon cap reached') },
    );
    setClientForTests(fake.client);
    await expect(createStarterFlock()).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('needs a session', async () => {
    setClientForTests(fakeClient(() => ({ data: [], error: null }), null).client);
    await expect(createStarterFlock()).rejects.toMatchObject({ code: 'not_signed_in' });
  });
});

describe('getPigeons', () => {
  it('reads pigeons of any owner by id, once for each distinct id', async () => {
    const other = pigeon('p9', { owner_id: 'someone-else' });
    const fake = fakeClient((call) => {
      expect(call.table).toBe('pigeons');
      expect(filterValue(call, 'owner_id')).toBeUndefined();
      expect(filterValue(call, 'id', 'in')).toEqual(['p1', 'p9']);
      return { data: [pigeon('p1'), other], error: null };
    }, UID);
    setClientForTests(fake.client);
    await expect(getPigeons(['p9', 'p1', 'p9', ''])).resolves.toEqual([pigeon('p1'), other]);
  });

  it('makes no request for an empty list', async () => {
    const fake = fakeClient(() => {
      throw new Error('unexpected request');
    }, UID);
    setClientForTests(fake.client);
    await expect(getPigeons([])).resolves.toEqual([]);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('pickStarterPigeons', () => {
  it('always gives two different personalities and names', () => {
    for (const v of [0, 0.25, 0.5, 0.75, 0.9999]) {
      const [a, b] = pickStarterPigeons(() => v);
      expect(a.personality).not.toBe(b.personality);
      expect(a.name).not.toBe(b.name);
      expect(PERSONALITY_LIST).toContain(a.personality);
      expect(PERSONALITY_LIST).toContain(b.personality);
    }
  });
});

describe('pigeonStatuses', () => {
  it('uses the real derivePigeonStatus (U1) by default', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const out = pigeonStatuses([pigeon('p1'), pigeon('p2')], [flight('f1', 'p1', 0)], 50);
    expect(out[0]).toMatchObject({ status: 'outbound', flightId: 'f1' });
    expect(out[1]).toMatchObject({ status: 'home', flightId: null });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a caught target pigeon is waiting from the catch (interceptor flies another pigeon)', () => {
    const target = { ...flight('t', 'p1', 0), arrivesAt: 10_000 };
    const chaser = { ...flight('c', 'p9', 100), kind: 'intercept' as const, parentFlightId: 't', caughtAt: 400, arrivesAt: 10_000 };
    const [atCatch] = pigeonStatuses([pigeon('p1')], [target, chaser], 500);
    expect(atCatch).toMatchObject({ status: 'waiting', flightId: 't' });
  });

  it('passes only the flights of each pigeon and picks the newest departed flight', () => {
    const seen: Record<string, string[]> = {};
    derive.impl = (id, f) => {
      seen[id] = f.map((x) => x.id);
      return id === 'p1' ? 'outbound' : 'home';
    };
    const flights = [flight('old', 'p1', 0), flight('cur', 'p1', 500), flight('future', 'p1', 5000), flight('w', null, 0)];
    const out = pigeonStatuses([pigeon('p1'), pigeon('p2')], flights, 1000, (id, f, t) => derive.impl!(id, f, t) as never);
    expect(seen).toEqual({ p1: ['old', 'cur', 'future'], p2: [] });
    expect(out[0]).toMatchObject({ status: 'outbound', flightId: 'cur' });
    expect(out[1]).toMatchObject({ status: 'home', flightId: null });
  });
});

describe('renamePigeon', () => {
  it('throws forbidden when RLS hides the row', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }), UID);
    setClientForTests(fake.client);
    await expect(renamePigeon('p1', 'Dave')).rejects.toMatchObject({ code: 'forbidden' });
    expect(fake.calls[0]).toMatchObject({ op: 'update', payload: { name: 'Dave' }, single: 'maybe' });
  });

  it('rejects an empty name', async () => {
    setClientForTests(fakeClient(() => ({ data: null, error: null })).client);
    await expect(renamePigeon('p1', '   ')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('returns the updated row', async () => {
    setClientForTests(fakeClient(() => ({ data: pigeon('p1', { name: 'Dave' }), error: null })).client);
    await expect(renamePigeon('p1', ' Dave ')).resolves.toMatchObject({ name: 'Dave' });
  });
});
