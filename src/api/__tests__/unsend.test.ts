import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathLengthKm, type Flight, type LngLat } from '../../engine';
import {
  ContractError,
  UNSEND_CUTOFF_MS,
  type FlightInsert,
  type FlightRow,
  type MessageRow,
  type PigeonRow,
  type PlanInterceptInput,
  type UserRow,
} from '../contract';
import { resetFlightStoreForTests } from '../flights';
import { setClientForTests } from '../internal';
import { fallbackCanIntercept, fallbackPlanInterceptFlight, setPlannersForTests } from '../planFallback';
import { UNSEND_BODY, unsendMessage } from '../unsend';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

const ME = 'me-1';
const BOB = 'bob-2';
const CONV = 'conv-1';
const HOUR = 3_600_000;

const PATH: LngLat[] = [
  [0, 52],
  [0.5, 52],
  [1, 52],
  [1.5, 52],
];
const KM = pathLengthKm(PATH);

const original: MessageRow = {
  id: 'm1',
  conversation_id: CONV,
  sender_id: ME,
  body: 'regret',
  reply_to: null,
  sent_at: 0,
  sender_tz: 'Europe/London',
  is_system: false,
};

const me: UserRow = {
  id: ME,
  username: 'me',
  home_lat: 52,
  home_lng: 0,
  home_label: 'here',
  tz: 'Europe/London',
  created_at: '',
};

const pigeon = (id: string, owner = ME): PigeonRow => ({
  id,
  owner_id: owner,
  name: id,
  personality: 'loyal',
  base_speed_kmh: 80,
  fed_at: 0,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '',
});

/** A delivery that flies 50 km in 1 h, stalls 10 h, then flies the rest. */
function targetRow(over: Partial<FlightRow> = {}, base = 4e12): FlightRow {
  const speed = 50 / HOUR;
  const restMs = Math.round((KM - 50) / speed);
  return {
    id: 'f-target',
    kind: 'delivery',
    conversation_id: CONV,
    message_id: 'm1',
    parent_flight_id: null,
    pigeon_id: 'p-busy',
    from_user: ME,
    to_user: BOB,
    created_by: ME,
    origin_lat: 52,
    origin_lng: 0,
    dest_lat: 52,
    dest_lng: 1.5,
    path: PATH,
    timeline: [
      { durMs: HOUR, kmPerMs: speed, state: 'flying', startKm: 0 },
      { durMs: 10 * HOUR, kmPerMs: 0, state: 'stalled', startKm: 50 },
      { durMs: restMs, kmPerMs: speed, state: 'flying', startKm: 50 },
    ],
    departs_at: base,
    arrives_at: base + 11 * HOUR + restMs,
    outcome: 'delivered',
    payload_mult: 1,
    rain_mm: 0,
    damage: 0,
    seed: 'f-target',
    distance_km: KM,
    caught_at: null,
    catch_km: null,
    created_at: '',
    ...over,
  };
}

const asDb = (ins: FlightInsert): FlightRow => ({ ...(ins as FlightRow), created_by: ME, created_at: '' });

const chaserOf = (input: PlanInterceptInput): Flight => ({
  id: input.id,
  kind: 'intercept',
  pigeonId: input.pigeon.id,
  seed: input.id,
  path: input.target.path,
  timeline: [{ durMs: HOUR, kmPerMs: KM / HOUR, state: 'flying', startKm: 0 }],
  departsAt: input.departsAt,
  arrivesAt: input.departsAt + HOUR,
  outcome: 'delivered',
  distanceKm: KM,
  payloadMult: 1,
  rainMm: 0,
  damage: 0,
  caughtAt: input.departsAt + HOUR / 2,
  catchKm: 50,
  parentFlightId: input.target.id,
});

function setup(opts: { target?: FlightRow; children?: FlightRow[]; message?: MessageRow; flightsInsert?: (c: FakeCall) => FakeResult; swaps?: unknown[] } = {}) {
  const target = opts.target ?? targetRow();
  const fake = fakeClient((call) => {
    if (call.table === 'messages' && call.op === 'select') return { data: opts.message ?? original, error: null };
    if (call.table === 'messages' && call.op === 'insert') return { data: call.payload, error: null };
    if (call.table === 'flight_swaps') return { data: opts.swaps ?? [], error: null };
    if (call.table === 'users') return { data: me, error: null };
    if (call.table === 'pigeons') return { data: [pigeon('p-free')], error: null };
    if (call.table === 'flights' && call.op === 'insert') {
      if (opts.flightsInsert) return opts.flightsInsert(call);
      return { data: (call.payload as FlightInsert[]).map(asDb), error: null };
    }
    if (call.table === 'flights' && filterValue(call, 'id', 'in')) return { data: [target], error: null };
    if (call.table === 'flights' && filterValue(call, 'parent_flight_id', 'in')) return { data: opts.children ?? [], error: null };
    if (call.table === 'flights') return { data: [], error: null };
    return { data: null, error: null };
  }, ME);
  setClientForTests(fake.client);
  const plan = vi.fn(async (input: PlanInterceptInput) => chaserOf(input));
  const can = vi.fn(() => true);
  setPlannersForTests({ planInterceptFlight: plan, canIntercept: can });
  return { ...fake, plan, can };
}

const input = { messageId: 'm1', targets: [{ deliveryFlightId: 'f-target', pigeonId: 'p-free' }] };

beforeEach(() => {
  resetFlightStoreForTests();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  setClientForTests(undefined);
  setPlannersForTests(undefined);
  vi.restoreAllMocks();
});

describe('unsendMessage', () => {
  it('inserts one system message, then the intercept flight with the right meta', async () => {
    const { calls, plan } = setup();
    const res = await unsendMessage(input);

    const writes = calls.filter((c) => c.op === 'insert');
    expect(writes.map((c) => c.table)).toEqual(['messages', 'flights']);
    const sys = writes[0].payload as MessageRow;
    expect(sys).toMatchObject({
      conversation_id: CONV,
      sender_id: ME,
      body: UNSEND_BODY,
      reply_to: 'm1',
      is_system: true,
      sender_tz: 'Europe/London',
    });
    expect(UNSEND_BODY).toBe('please ignore my last message');
    expect(Number.isInteger(sys.sent_at)).toBe(true);

    const rows = writes[1].payload as FlightInsert[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'intercept',
      parent_flight_id: 'f-target',
      message_id: sys.id,
      conversation_id: CONV,
      from_user: ME,
      to_user: BOB,
      pigeon_id: 'p-free',
    });
    expect(rows[0].caught_at).toEqual(expect.any(Number));
    expect(plan.mock.calls[0][0].target.id).toBe('f-target');
    expect(res.systemMessage).toEqual(sys);
    expect(res.intercepts[0].flight.parentFlightId).toBe('f-target');
  });

  it('is refused when a target has a flight_swaps row, before any insert', async () => {
    const { calls } = setup({ swaps: [{ flight_a: 'f-target', flight_b: 'z', at: 1, near_label: 'x' }] });
    await expect(unsendMessage(input)).rejects.toMatchObject({ code: 'invalid' });
    expect(calls.filter((c) => c.op === 'insert')).toHaveLength(0);
  });

  it('is refused when canIntercept is false, before any insert', async () => {
    const { calls, can } = setup();
    can.mockReturnValue(false);
    const err = await unsendMessage(input).catch((e) => e);
    expect(err).toBeInstanceOf(ContractError);
    expect(err.code).toBe('invalid');
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('is refused for a message of another sender, a second interceptor, or a pigeon that is not mine', async () => {
    setup({ message: { ...original, sender_id: BOB } });
    await expect(unsendMessage(input)).rejects.toMatchObject({ code: 'forbidden' });

    setup({ children: [targetRow({ id: 'chase', kind: 'intercept', parent_flight_id: 'f-target' })] });
    await expect(unsendMessage(input)).rejects.toMatchObject({ code: 'invalid' });

    const { calls } = setup();
    await expect(
      unsendMessage({ messageId: 'm1', targets: [{ deliveryFlightId: 'f-target', pigeonId: 'p-other' }] }),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('a failed plan writes nothing: no system message without a chaser (task 9)', async () => {
    const { calls, plan } = setup();
    plan.mockRejectedValueOnce(new Error('no weather'));
    const err = await unsendMessage(input).catch((e) => e);
    expect(err).toBeInstanceOf(ContractError);
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('plans the chaser before the first insert', async () => {
    const { calls, plan } = setup();
    let insertsAtPlan = -1;
    plan.mockImplementationOnce(async (i: PlanInterceptInput) => {
      insertsAtPlan = calls.filter((c) => c.op === 'insert').length;
      return chaserOf(i);
    });
    await unsendMessage(input);
    expect(insertsAtPlan).toBe(0);
  });

  it('a failed flight insert keeps the system message id in cause', async () => {
    setup({ flightsInsert: () => ({ data: null, error: pgError('42501', 'rls') }) });
    const err = await unsendMessage(input).catch((e) => e);
    expect(err.code).toBe('forbidden');
    expect(err.cause).toMatchObject({ systemMessageId: expect.any(String) });
  });
});

describe('fallback planners (TEMPORARY)', () => {
  it('fallbackCanIntercept: not lost, not landed, not inside the cutoff', () => {
    const t = targetRow({}, 0);
    const flight = {
      id: t.id,
      kind: t.kind,
      pigeonId: t.pigeon_id,
      seed: t.seed,
      path: t.path,
      timeline: t.timeline,
      departsAt: t.departs_at,
      arrivesAt: t.arrives_at,
      outcome: t.outcome,
      distanceKm: t.distance_km,
      payloadMult: 1,
      rainMm: 0,
      damage: 0,
    } satisfies Flight;
    expect(fallbackCanIntercept(flight, HOUR)).toBe(true);
    expect(fallbackCanIntercept(flight, flight.arrivesAt - UNSEND_CUTOFF_MS)).toBe(false);
    expect(fallbackCanIntercept({ ...flight, outcome: 'lost' }, HOUR)).toBe(false);
  });

  it('fallbackPlanInterceptFlight: same path, parent set, catches a stalled target', async () => {
    const t = targetRow({}, 0);
    const target: Flight = {
      id: t.id,
      kind: 'delivery',
      pigeonId: t.pigeon_id,
      seed: t.seed,
      path: t.path,
      timeline: t.timeline,
      departsAt: t.departs_at,
      arrivesAt: t.arrives_at,
      outcome: 'delivered',
      distanceKm: t.distance_km,
      payloadMult: 1,
      rainMm: 0,
      damage: 0,
    };
    const chaser = await fallbackPlanInterceptFlight({
      id: 'chase-1',
      target,
      pigeon: { id: 'p-free', personality: 'loyal', baseSpeedKmh: 80, fedAt: HOUR },
      departsAt: HOUR,
    });
    expect(chaser).toMatchObject({ id: 'chase-1', kind: 'intercept', parentFlightId: 'f-target', path: PATH });
    expect(chaser.caughtAt).toEqual(expect.any(Number));
    expect(chaser.caughtAt!).toBeLessThan(target.arrivesAt);
    expect(chaser.catchKm).toBeCloseTo(50, 0);
  });
});
