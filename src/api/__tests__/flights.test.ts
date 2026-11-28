import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flightRecFromRow, type FlightInsert, type FlightRec, type FlightRow } from '../contract';
import { createFlight, createFlights, isCompleteFlightRow, matchWinners, mergeFlights, resetFlightStoreForTests } from '../flights';
import { setClientForTests } from '../internal';
import { fakeClient, filterValue, pgError, type FakeCall } from './fakeSupabase';

const UID = 'aaaaaaaa-0000-4000-8000-000000000001';

function row(id: string, over: Partial<FlightRow> = {}): FlightRow {
  return {
    id,
    kind: 'delivery',
    conversation_id: 'conv-1',
    message_id: 'msg-1',
    parent_flight_id: null,
    pigeon_id: 'pigeon-1',
    from_user: UID,
    to_user: 'bbbbbbbb-0000-4000-8000-000000000002',
    created_by: UID,
    origin_lat: 52.2,
    origin_lng: 0.12,
    dest_lat: 55.95,
    dest_lng: -3.19,
    path: [
      [0.12, 52.2],
      [-3.19, 55.95],
    ],
    timeline: [{ durMs: 1000, kmPerMs: 0.001, state: 'flying', startKm: 0 }],
    departs_at: 1_000,
    arrives_at: 2_000,
    outcome: 'delivered',
    payload_mult: 1,
    rain_mm: 0,
    damage: 0,
    seed: id,
    distance_km: 500,
    caught_at: null,
    catch_km: null,
    upgrades: [],
    created_at: '2026-11-28T10:00:00Z',
    ...over,
  };
}

const rec = (id: string, departs: number): FlightRec => flightRecFromRow(row(id, { departs_at: departs, arrives_at: departs + 10 }));

/** The DB returns float4 values: a little different from what the client computed. */
const asDb = (ins: FlightInsert): FlightRow => ({
  ...(ins as FlightRow),
  created_by: UID,
  upgrades: [],
  created_at: '2026-11-28T10:00:00Z',
  distance_km: Math.fround(ins.distance_km),
});

beforeEach(() => resetFlightStoreForTests());
afterEach(() => setClientForTests(undefined));

describe('mergeFlights', () => {
  it('adds new rows, sorts by departsAt, ignores known ids', () => {
    const a = rec('a', 300);
    const b = rec('b', 100);
    const existing = mergeFlights([], [a, b]);
    expect(existing.map((r) => r.flight.id)).toEqual(['b', 'a']);
    const dupA = rec('a', 999); // same id, other values: the stored copy wins
    const c = rec('c', 200);
    const merged = mergeFlights(existing, [dupA, c]);
    expect(merged.map((r) => r.flight.id)).toEqual(['b', 'c', 'a']);
    expect(merged.find((r) => r.flight.id === 'a')).toBe(a);
  });

  it('returns the same array when nothing is new', () => {
    const list = mergeFlights([], [rec('a', 1), rec('b', 2)]);
    expect(mergeFlights(list, [rec('a', 1)])).toBe(list);
    expect(mergeFlights(list, [])).toBe(list);
  });

  it('breaks a departsAt tie by id and dedupes inside the incoming list', () => {
    const merged = mergeFlights([], [rec('z', 5), rec('m', 5), rec('m', 5)]);
    expect(merged.map((r) => r.flight.id)).toEqual(['m', 'z']);
  });
});

describe('isCompleteFlightRow', () => {
  it('needs parsed jsonb columns', () => {
    expect(isCompleteFlightRow(row('a'))).toBe(true);
    expect(isCompleteFlightRow({ ...row('a'), path: '[[0,0]]' })).toBe(false);
    expect(isCompleteFlightRow({ id: 'a' })).toBe(false);
    expect(isCompleteFlightRow(null)).toBe(false);
  });
});

describe('matchWinners', () => {
  it('matches by id or by (parent_flight_id, kind)', () => {
    const ins1 = { ...row('new-1', { kind: 'return', parent_flight_id: 'p1' }) } as FlightInsert;
    const ins2 = { ...row('same-id') } as FlightInsert;
    const ins3 = { ...row('new-3', { kind: 'return', parent_flight_id: 'p3' }) } as FlightInsert;
    const found = [
      row('winner-1', { kind: 'return', parent_flight_id: 'p1' }),
      row('same-id'),
      row('other', { kind: 'intercept', parent_flight_id: 'p3' }), // other kind: no match
    ];
    const m = matchWinners([ins1, ins2, ins3], found);
    expect(m.get('new-1')?.id).toBe('winner-1');
    expect(m.get('same-id')?.id).toBe('same-id');
    expect(m.has('new-3')).toBe(false);
  });
});

describe('createFlights', () => {
  const item = (id: string, over: Partial<FlightRow> = {}) => {
    const r = flightRecFromRow(row(id, over));
    return { flight: r.flight, extra: { ...r.meta, createdBy: undefined } };
  };

  it('inserts in one request and returns the DB rows in input order', async () => {
    const fake = fakeClient((call) => {
      if (call.op === 'insert') {
        const rows = (call.payload as FlightInsert[]).map(asDb).reverse(); // DB order differs
        return { data: rows, error: null };
      }
      return { data: [], error: null };
    }, UID);
    setClientForTests(fake.client);
    const out = await createFlights([item('f1', { distance_km: 123.456789 }), item('f2')]);
    expect(fake.calls.filter((c) => c.op === 'insert')).toHaveLength(1);
    expect((fake.calls[0].payload as unknown[]).length).toBe(2);
    expect(fake.calls[0].returning).toBe(true);
    expect(out.map((r) => r.flight.id)).toEqual(['f1', 'f2']);
    expect(out[0].flight.distanceKm).toBe(Math.fround(123.456789)); // the read-back value, not the local one
  });

  it('on 23505 selects the winner by (parent_flight_id, kind) and returns it', async () => {
    const winner = row('winner', { kind: 'return', parent_flight_id: 'parent-1', pigeon_id: 'pigeon-1', seed: 'theirs' });
    const fake = fakeClient((call: FakeCall) => {
      if (call.op === 'insert') return { data: null, error: pgError('23505', 'duplicate key value violates unique constraint "flights_parent_kind_uq"') };
      if (filterValue(call, 'id', 'in')) return { data: [], error: null };
      if (filterValue(call, 'parent_flight_id', 'in')) return { data: [winner], error: null };
      return { data: [], error: null };
    }, UID);
    setClientForTests(fake.client);
    const out = await createFlight(item('mine', { kind: 'return', parent_flight_id: 'parent-1', message_id: null }).flight, {
      toUser: UID,
    });
    expect(out.flight.id).toBe('winner');
    expect(out.flight.seed).toBe('theirs');
    expect(fake.calls.filter((c) => c.op === 'insert')).toHaveLength(1);
  });

  it('on 23505 inserts again the rows that had no winner', async () => {
    const winner = row('winner', { kind: 'return', parent_flight_id: 'p1' });
    let inserts = 0;
    const fake = fakeClient((call) => {
      if (call.op === 'insert') {
        inserts++;
        if (inserts === 1) return { data: null, error: pgError('23505') };
        return { data: (call.payload as FlightInsert[]).map(asDb), error: null };
      }
      if (filterValue(call, 'parent_flight_id', 'in')) return { data: [winner], error: null };
      return { data: [], error: null };
    }, UID);
    setClientForTests(fake.client);
    const out = await createFlights([
      item('mine', { kind: 'return', parent_flight_id: 'p1', message_id: null }),
      item('fresh', { kind: 'return', parent_flight_id: 'p2', message_id: null }),
    ]);
    const insertCalls = fake.calls.filter((c) => c.op === 'insert');
    expect(insertCalls).toHaveLength(2);
    expect((insertCalls[1].payload as FlightInsert[]).map((r) => r.id)).toEqual(['fresh']);
    expect(out.map((r) => r.flight.id)).toEqual(['winner', 'fresh']);
  });

  it('throws conflict when no winner is visible', async () => {
    const fake = fakeClient((call) =>
      call.op === 'insert' ? { data: null, error: pgError('23505') } : { data: [], error: null },
    );
    setClientForTests(fake.client);
    await expect(createFlights([item('x')])).rejects.toMatchObject({ code: 'conflict' });
  });

  it('maps an RLS refusal to forbidden', async () => {
    const fake = fakeClient(() => ({ data: null, error: pgError('42501') }));
    setClientForTests(fake.client);
    await expect(createFlights([item('x')])).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('throws invalid before any request for a bad flight', async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    setClientForTests(fake.client);
    const bad = item('x');
    bad.flight = { ...bad.flight, arrivesAt: bad.flight.departsAt - 1 };
    await expect(createFlights([bad])).rejects.toMatchObject({ code: 'invalid' });
    expect(fake.calls).toHaveLength(0);
  });

  it('throws offline without a client and returns [] for no items', async () => {
    setClientForTests(null);
    await expect(createFlights([item('x')])).rejects.toMatchObject({ code: 'offline' });
    await expect(createFlights([])).resolves.toEqual([]);
  });
});
