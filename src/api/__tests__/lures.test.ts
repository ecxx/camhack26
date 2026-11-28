import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Flight } from '../../engine';
import { BREADCRUMB_COST_SEEDS, type LureRow } from '../contract';
import { resetSessionStoreForTests, setClientForTests, setSessionProfile } from '../internal';
import { WILD_NAMES, lureState, scatterBreadcrumbs, wildPigeonInsert, wildPigeonName } from '../lures';
import { fakeClient, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

vi.mock('../contract', async (orig) => {
  const m = await orig<typeof import('../contract')>();
  return {
    ...m,
    planWildFlight: async (i: { id: string; departsAt: number }) => ({
      id: i.id,
      kind: 'wild',
      pigeonId: null,
      parentFlightId: null,
      departsAt: i.departsAt,
      arrivesAt: i.departsAt + 3_600_000,
      outcome: 'delivered',
      distanceKm: 40,
      path: [
        [0, 0],
        [0.5, 0.5],
      ],
      segments: [],
      speedKmh: 80,
      seed: 1,
    }),
  };
});

const UID = 'user-1';
const flight = (over: Partial<Flight> = {}) =>
  ({ id: 'f1', kind: 'wild', departsAt: 1000, arrivesAt: 5000, outcome: 'delivered', path: [[0, 0], [1, 1]], segments: [], distanceKm: 10, ...over }) as unknown as Flight;
const lure: LureRow = { id: 'lure-abc', user_id: UID, placed_at: 1000, flight_id: 'f1' };

afterEach(() => {
  setClientForTests(undefined);
  resetSessionStoreForTests();
});

describe('wildPigeonName', () => {
  it('is deterministic and from the list within 24 characters', () => {
    for (const id of ['a', 'b', 'lure-abc', crypto.randomUUID()]) {
      expect(wildPigeonName(id)).toBe(wildPigeonName(id));
      expect(WILD_NAMES).toContain(wildPigeonName(id));
    }
    for (const n of WILD_NAMES) expect(n.length).toBeLessThanOrEqual(24);
  });
});

describe('lureState', () => {
  it('is out before arrival and when the flight is unknown', () => {
    expect(lureState(null, 9999)).toBe('out');
    expect(lureState(flight(), 4999)).toBe('out');
  });
  it('is arrived or lost after arrival', () => {
    expect(lureState(flight(), 5000)).toBe('arrived');
    expect(lureState(flight({ outcome: 'lost' }), 5000)).toBe('lost');
  });
});

describe('wildPigeonInsert', () => {
  it('builds a wild pigeon row', () => {
    const row = wildPigeonInsert(lure, flight(), UID);
    expect(row).toMatchObject({
      owner_id: UID,
      source: 'wild',
      lure_id: 'lure-abc',
      fed_at: 5000,
      name: wildPigeonName('lure-abc'),
      base_speed_kmh: 80,
    });
    expect(row.id).toBeTruthy();
  });
});

describe('scatterBreadcrumbs', () => {
  const profile = { id: UID, username: 'u', home_lat: 52, home_lng: 0, home_label: 'x', tz: 'UTC', created_at: 'x' };
  function setup(balance: number, handler: (c: FakeCall) => FakeResult = (c) => ({ data: c.op === 'insert' && c.table === 'flights' ? [{}] : null, error: null })) {
    const order: string[] = [];
    const fake = fakeClient((c) => {
      if (c.op === 'insert') order.push(c.table);
      return handler(c);
    }, UID);
    const rpc = vi.fn(async () => ({ data: balance, error: null }));
    setClientForTests(Object.assign(fake.client, { rpc }));
    setSessionProfile(UID, profile);
    return { order, fake };
  }

  it('inserts seed_spend, then flights, then lures', async () => {
    const { order, fake } = setup(BREADCRUMB_COST_SEEDS, (c) => {
      if (c.op === 'insert' && c.table === 'flights') {
        const row = c.payload as Array<Record<string, unknown>>;
        return { data: row, error: null };
      }
      return { data: null, error: null };
    });
    const { lure: l, flight: f } = await scatterBreadcrumbs();
    expect(order).toEqual(['seed_spend', 'flights', 'lures']);
    expect(l.id).toBe(f.flight.id);
    const lureCall = fake.calls.find((c) => c.table === 'lures')!;
    expect(lureCall.payload).toMatchObject({ id: l.id, user_id: UID, flight_id: l.id, placed_at: l.placed_at });
  });

  it('inserts nothing when the balance is too low', async () => {
    const { order } = setup(BREADCRUMB_COST_SEEDS - 1);
    await expect(scatterBreadcrumbs()).rejects.toMatchObject({ code: 'invalid' });
    expect(order).toEqual([]);
  });

  it('treats 23505 on the lure insert as success', async () => {
    const { order } = setup(BREADCRUMB_COST_SEEDS, (c) => {
      if (c.table === 'flights') return { data: c.payload, error: null };
      if (c.table === 'lures') return { data: null, error: pgError('23505') };
      return { data: null, error: null };
    });
    await expect(scatterBreadcrumbs()).resolves.toBeTruthy();
    expect(order).toEqual(['seed_spend', 'flights', 'lures']);
  });
});
