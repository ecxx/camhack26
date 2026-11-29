import { describe, expect, it } from 'vitest';
import {
  ContractError,
  flightFromRow,
  flightMetaFromRow,
  flightRecFromRow,
  flightToInsert,
  insertExtraFromMeta,
  pigeonSpecFromRow,
  toVirtualMs,
  type FlightRow,
  type PigeonRow,
} from '../contract';

const timeline = [
  { durMs: 3_600_000, kmPerMs: 0.00002, state: 'flying' as const, startKm: 0 },
  { durMs: 600_000, kmPerMs: 0, state: 'stalled' as const, startKm: 72, label: 'Greggs', event: 'greggs' as const },
];

const base: FlightRow = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'delivery',
  conversation_id: '22222222-2222-4222-8222-222222222222',
  message_id: '33333333-3333-4333-8333-333333333333',
  parent_flight_id: null,
  pigeon_id: '44444444-4444-4444-8444-444444444444',
  from_user: '55555555-5555-4555-8555-555555555555',
  to_user: '66666666-6666-4666-8666-666666666666',
  created_by: '55555555-5555-4555-8555-555555555555',
  origin_lat: 52.2053,
  origin_lng: 0.1218,
  dest_lat: 55.9533,
  dest_lng: -3.1883,
  path: [
    [0.1218, 52.2053],
    [-1.5, 54.0],
    [-3.1883, 55.9533],
  ],
  timeline,
  departs_at: 1_800_000_000_000,
  arrives_at: 1_800_004_200_000,
  outcome: 'delivered',
  payload_mult: 0.5,
  rain_mm: 1.25,
  damage: 0.25,
  seed: 'seed-1',
  distance_km: 500.5,
  caught_at: null,
  catch_km: null,
  upgrades: [],
  created_at: '2026-11-28T10:00:00Z',
};

/** row -> flight -> insert, with the meta of the row. */
function roundTrip(row: FlightRow) {
  const rec = flightRecFromRow(row);
  return flightToInsert(rec.flight, insertExtraFromMeta(rec.meta));
}

// The insert omits `upgrades` when it is empty (the app works before migration 0010).
const { created_at: _createdAt, upgrades: _upgrades, ...rowWithoutCreatedAt } = base;

describe('flightFromRow', () => {
  it('maps every snake_case column to the camelCase engine field', () => {
    const f = flightFromRow(base);
    expect(f).toEqual({
      id: base.id,
      kind: 'delivery',
      pigeonId: base.pigeon_id,
      seed: 'seed-1',
      path: base.path,
      timeline,
      departsAt: 1_800_000_000_000,
      arrivesAt: 1_800_004_200_000,
      outcome: 'delivered',
      distanceKm: 500.5,
      payloadMult: 0.5,
      rainMm: 1.25,
      damage: 0.25,
    });
  });

  it('omits optional fields when the columns are null', () => {
    const f = flightFromRow(base);
    expect('caughtAt' in f).toBe(false);
    expect('catchKm' in f).toBe(false);
    expect('parentFlightId' in f).toBe(false);
  });

  it('removes the emoji from labels that were stored before the icon change', () => {
    const old = [timeline[0], { ...timeline[1], label: String.fromCodePoint(0x1f35e) + ' Toddler with bread over York' }];
    const f = flightFromRow({ ...base, timeline: old });
    expect(f.timeline[1].label).toBe('Toddler with bread over York');
    expect(f.timeline[0]).toBe(old[0]);
  });

  it('reads bigint columns that arrive as strings', () => {
    const f = flightFromRow({ ...base, departs_at: '1800000000000' as unknown as number });
    expect(f.departsAt).toBe(1_800_000_000_000);
  });

  it('accepts a tracker row (no message_id, created_by, conversation_id)', () => {
    const { message_id: _m, created_by: _c, conversation_id: _v, created_at: _t, ...core } = base;
    expect(flightFromRow(core).id).toBe(base.id);
  });

  it('maps meta columns and builds [lng, lat] points', () => {
    expect(flightMetaFromRow(base)).toEqual({
      conversationId: base.conversation_id,
      messageId: base.message_id,
      fromUser: base.from_user,
      toUser: base.to_user,
      createdBy: base.created_by,
      origin: [0.1218, 52.2053],
      dest: [-3.1883, 55.9533],
    });
  });
});

describe('flightToInsert round trip', () => {
  it('preserves every column of a delivery', () => {
    expect(roundTrip(base)).toEqual(rowWithoutCreatedAt);
  });

  it('preserves a caught intercept flight and a parent link', () => {
    const row: FlightRow = {
      ...base,
      kind: 'intercept',
      parent_flight_id: '77777777-7777-4777-8777-777777777777',
      caught_at: 1_800_001_000_000,
      catch_km: 42.5,
    };
    const { created_at: _c, upgrades: _u, ...expected } = row;
    expect(roundTrip(row)).toEqual(expected);
  });

  it('maps an escaped intercept (caught_at null) back to null', () => {
    const row: FlightRow = { ...base, kind: 'intercept', parent_flight_id: base.id.replace('1', '8') };
    const f = flightFromRow(row);
    expect(f.caughtAt).toBeUndefined();
    const out = flightToInsert(f, insertExtraFromMeta(flightMetaFromRow(row)));
    expect(out.caught_at).toBeNull();
    expect(out.catch_km).toBeNull();
  });

  it('preserves a wild flight with no pigeon and no users on the sender side', () => {
    const row: FlightRow = { ...base, kind: 'wild', pigeon_id: null, from_user: null, message_id: null, conversation_id: null };
    expect(roundTrip(row).pigeon_id).toBeNull();
    expect(roundTrip(row).from_user).toBeNull();
    expect(roundTrip(row).conversation_id).toBeNull();
  });

  it('preserves a lost flight and a return flight with a parent', () => {
    const row: FlightRow = {
      ...base,
      kind: 'return',
      outcome: 'lost',
      parent_flight_id: '99999999-9999-4999-8999-999999999999',
      message_id: null,
    };
    const out = roundTrip(row);
    expect(out.outcome).toBe('lost');
    expect(out.parent_flight_id).toBe(row.parent_flight_id);
    expect(out.message_id).toBeNull();
  });

  it('does not set created_by unless the caller gives it', () => {
    const f = flightFromRow(base);
    expect('created_by' in flightToInsert(f)).toBe(false);
    expect(flightToInsert(f, { createdBy: 'abc' }).created_by).toBe('abc');
  });

  it('derives origin and dest from the path ends when extra has none', () => {
    const out = flightToInsert(flightFromRow(base));
    expect([out.origin_lng, out.origin_lat]).toEqual(base.path[0]);
    expect([out.dest_lng, out.dest_lat]).toEqual(base.path[2]);
  });

  it('rounds fractional virtual ms (bigint columns reject fractions)', () => {
    const f = { ...flightFromRow(base), departsAt: 1_800_000_000_000.6, arrivesAt: 1_800_004_200_000.4 };
    const out = flightToInsert(f);
    expect(out.departs_at).toBe(1_800_000_000_001);
    expect(out.arrives_at).toBe(1_800_004_200_000);
    expect(toVirtualMs(2.5)).toBe(3);
  });
});

describe('flightToInsert checks', () => {
  const ok = flightFromRow(base);

  it('rejects a wild flight with a pigeon', () => {
    expect(() => flightToInsert({ ...ok, kind: 'wild' })).toThrow(ContractError);
  });

  it('rejects a delivery without a pigeon', () => {
    expect(() => flightToInsert({ ...ok, pigeonId: null })).toThrow(ContractError);
  });

  it('rejects caughtAt on a non-intercept flight', () => {
    expect(() => flightToInsert({ ...ok, caughtAt: 1 })).toThrow(ContractError);
  });

  it('rejects arrivesAt before departsAt', () => {
    expect(() => flightToInsert({ ...ok, arrivesAt: ok.departsAt - 1 })).toThrow(ContractError);
  });

  it('rejects an empty path', () => {
    expect(() => flightToInsert({ ...ok, path: [] })).toThrow(ContractError);
  });
});

describe('pigeonSpecFromRow', () => {
  it('maps snake_case to PigeonSpec', () => {
    const row: PigeonRow = {
      id: 'p1',
      owner_id: 'u1',
      name: 'Pip',
      personality: 'loyal',
      base_speed_kmh: 80,
      fed_at: 1000,
      source: 'starter',
      parent_id: null,
      skin: null,
      egg_id: null,
      lure_id: null,
      created_at: '2026-11-28T10:00:00Z',
    };
    expect(pigeonSpecFromRow(row)).toEqual({ id: 'p1', personality: 'loyal', baseSpeedKmh: 80, fedAt: 1000 });
  });
});


describe('newId', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('gives a v4 UUID', async () => {
    const { newId } = await import('../contract');
    expect(newId()).toMatch(UUID_V4);
  });

  it('gives a v4 UUID without crypto.randomUUID (plain HTTP on a LAN address)', async () => {
    const { newId } = await import('../contract');
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const ids = new Set(Array.from({ length: 200 }, () => newId()));
      expect(ids.size).toBe(200);
      for (const id of ids) expect(id).toMatch(UUID_V4);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });
});
