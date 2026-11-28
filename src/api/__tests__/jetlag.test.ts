import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { offsetHoursBetween } from '../../engine';
import { flightRecFromRow, type FlightRow, type UserRow } from '../contract';
import { setClientForTests } from '../internal';
import { pigeonJetLagged } from '../jetlag';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

const H = 3_600_000;
const T0 = Date.UTC(2026, 10, 28, 9, 0, 0);
const PIGEON = 'p1';

const TZ: Record<string, string> = { cam: 'Europe/London', edi: 'Europe/London', nyc: 'America/New_York' };
const userRow = (id: string): UserRow =>
  ({ id, username: id, home_lat: 0, home_lng: 0, home_label: id, tz: TZ[id] }) as UserRow;

function row(id: string, from: string, to: string, arrivesAt: number, over: Partial<FlightRow> = {}): FlightRow {
  return {
    id,
    kind: 'delivery',
    conversation_id: 'c1',
    message_id: 'm1',
    parent_flight_id: null,
    pigeon_id: PIGEON,
    from_user: from,
    to_user: to,
    created_by: from,
    origin_lat: 52.2,
    origin_lng: 0.12,
    dest_lat: 55.9,
    dest_lng: -3.19,
    path: [
      [0.12, 52.2],
      [-3.19, 55.9],
    ],
    timeline: [],
    departs_at: arrivesAt - 5 * H,
    arrives_at: arrivesAt,
    outcome: 'delivered',
    payload_mult: 1,
    rain_mm: 0,
    damage: 0,
    seed: id,
    distance_km: 500,
    caught_at: null,
    catch_km: null,
    upgrades: [],
    created_at: '2026-11-28T09:00:00Z',
    ...over,
  };
}

/** A fake DB: `deliveries` answers the delivery query (filtered like the server), `intercepts` the child query. */
function setup(opts: { deliveries?: FlightRow[]; intercepts?: FlightRow[]; fail?: 'flights' | 'users' } = {}) {
  const fake = fakeClient((call: FakeCall): FakeResult => {
    if (call.table === 'flights') {
      if (opts.fail === 'flights') return { data: null, error: pgError('500', 'boom') };
      if (filterValue(call, 'kind') === 'intercept') return { data: opts.intercepts ?? [], error: null };
      const until = filterValue(call, 'arrives_at', 'lte') as number;
      const rows = (opts.deliveries ?? []).filter((r) => r.arrives_at <= until);
      return { data: rows, error: null };
    }
    if (call.table === 'users') {
      if (opts.fail === 'users') return { data: null, error: pgError('500', 'boom') };
      const ids = filterValue(call, 'id', 'in') as string[];
      return { data: ids.filter((id) => TZ[id]).map(userRow), error: null };
    }
    return { data: null, error: null };
  }, 'cam');
  setClientForTests(fake.client);
  return fake;
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  setClientForTests(undefined);
  vi.restoreAllMocks();
});

describe('pigeonJetLagged', () => {
  it('is false when the pigeon has no flights', async () => {
    const { calls } = setup();
    expect(await pigeonJetLagged(PIGEON, T0)).toBe(false);
    // No delivery: no interceptor or user request.
    expect(calls.map((c) => c.table)).toEqual(['flights']);
  });

  it('is false after a UK-only flight', async () => {
    setup({ deliveries: [row('uk', 'cam', 'edi', T0)] });
    expect(await pigeonJetLagged(PIGEON, T0 + H)).toBe(false);
  });

  it('is true after a New York flight until jetlag_until, then false', async () => {
    const hours = offsetHoursBetween(TZ.cam, TZ.nyc, T0);
    expect(hours).toBe(5);
    const until = T0 + 2 * H * hours;
    const { calls } = setup({ deliveries: [row('ny', 'cam', 'nyc', T0)] });
    expect(await pigeonJetLagged(PIGEON, T0 + H)).toBe(true);
    expect(await pigeonJetLagged(PIGEON, until - 1)).toBe(true);
    expect(await pigeonJetLagged(PIGEON, until)).toBe(false);
    const q = calls.find((c) => c.table === 'flights')!;
    expect(filterValue(q, 'pigeon_id')).toBe(PIGEON);
    expect(filterValue(q, 'kind')).toBe('delivery');
    expect(filterValue(q, 'outcome')).toBe('delivered');
  });

  it('uses the known flights (the parent of a return) when the DB does not show them', async () => {
    setup();
    const parent = flightRecFromRow(row('ny', 'cam', 'nyc', T0));
    expect(await pigeonJetLagged(PIGEON, T0 + H, [parent])).toBe(true);
  });

  it('is false when the New York delivery was intercepted', async () => {
    const chaser = row('chase', 'cam', 'nyc', T0 - H, {
      kind: 'intercept',
      message_id: 'sys',
      parent_flight_id: 'ny',
      pigeon_id: 'p2',
      caught_at: T0 - 2 * H,
      catch_km: 100,
    });
    setup({ deliveries: [row('ny', 'cam', 'nyc', T0)], intercepts: [chaser] });
    expect(await pigeonJetLagged(PIGEON, T0 + H)).toBe(false);
  });

  it('is false (and does not reject) when a request fails', async () => {
    setup({ deliveries: [row('ny', 'cam', 'nyc', T0)], fail: 'flights' });
    await expect(pigeonJetLagged(PIGEON, T0 + H)).resolves.toBe(false);
    setup({ deliveries: [row('ny', 'cam', 'nyc', T0)], fail: 'users' });
    await expect(pigeonJetLagged(PIGEON, T0 + H)).resolves.toBe(false);
    setClientForTests(null);
    await expect(pigeonJetLagged(PIGEON, T0 + H)).resolves.toBe(false);
  });
});
