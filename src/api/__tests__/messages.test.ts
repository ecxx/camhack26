import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Flight } from '../../engine';
import {
  ContractError,
  flightRecFromRow,
  type FlightInsert,
  type FlightRow,
  type MessageRow,
  type PigeonRow,
  type PlanDeliveryInput,
  type UserRow,
  type ViewerMessage,
} from '../contract';
import { resetFlightStoreForTests } from '../flights';
import { setClientForTests } from '../internal';
import { pigeonJetLagged } from '../jetlag';
import { pigeonUpgrades } from '../upgrades';
import { planFlightImpl } from '../plan';
import { failedMessageId, retryDeliveries, sameViewerMessages, sendMessage, validateBody } from '../messages';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

// Replace only the planner. contract.ts re-exports sendMessage from messages.ts (a circular import),
// so a mock of '../contract' does not reach messages.ts. Mock the implementation in '../plan' instead.
vi.mock('../plan', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../plan')>();
  return { ...mod, planFlightImpl: vi.fn(mod.planFlightImpl) };
});
const planFlightMock = vi.mocked(planFlightImpl);
// The jet lag check is tested in jetlag.test.ts. Here it only gives an answer.
vi.mock('../jetlag', () => ({ pigeonJetLagged: vi.fn(async () => false) }));
const jetLagMock = vi.mocked(pigeonJetLagged);
// The upgrade lookup is tested in upgrades.test.ts. Here it only gives an answer.
vi.mock('../upgrades', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../upgrades')>();
  return { ...mod, pigeonUpgrades: vi.fn(async () => [] as string[]) };
});
const upgradesMock = vi.mocked(pigeonUpgrades);

const ME = 'me-1';
const BOB = 'bob-2';
const CAROL = 'carol-3';
const CONV = 'conv-1';

const user = (id: string, lng: number, lat: number): UserRow => ({
  id,
  username: id,
  home_lat: lat,
  home_lng: lng,
  home_label: id,
  tz: id === ME ? 'Europe/London' : 'UTC',
  created_at: '',
});
const USERS = [user(ME, 0.12, 52.2), user(BOB, -3.19, 55.95), user(CAROL, -2.59, 51.45)];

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

const plannedFlight = (input: PlanDeliveryInput): Flight => ({
  id: input.id,
  kind: 'delivery',
  pigeonId: input.pigeon.id,
  seed: input.id,
  path: [input.origin, input.dest],
  timeline: [{ durMs: 3_600_000, kmPerMs: 0.0001, state: 'flying', startKm: 0 }],
  departsAt: input.departsAt,
  arrivesAt: input.departsAt + 3_600_000,
  outcome: 'delivered',
  distanceKm: 360,
  payloadMult: 1,
  rainMm: 0,
  damage: 0,
});

const asDb = (ins: FlightInsert): FlightRow => ({ ...(ins as FlightRow), created_by: ME, created_at: '' });

interface Opts {
  members?: string[];
  pigeons?: PigeonRow[];
  flightsInsert?: (call: FakeCall) => FakeResult;
  existingDeliveries?: FlightRow[];
  message?: MessageRow | null;
}

function setup(opts: Opts = {}) {
  const members = opts.members ?? [ME, BOB, CAROL];
  const pigeons = opts.pigeons ?? [pigeon('p1'), pigeon('p2'), pigeon('p3')];
  const fake = fakeClient((call) => {
    if (call.table === 'conversation_members') {
      return { data: members.map((user_id) => ({ conversation_id: CONV, user_id })), error: null };
    }
    if (call.table === 'pigeons') {
      const ids = filterValue(call, 'id', 'in') as string[];
      return { data: pigeons.filter((p) => ids.includes(p.id)), error: null };
    }
    if (call.table === 'users') return { data: USERS.filter((u) => members.includes(u.id)), error: null };
    if (call.table === 'messages' && call.op === 'insert') return { data: call.payload, error: null };
    if (call.table === 'messages' && call.op === 'select') return { data: opts.message ?? null, error: null };
    if (call.table === 'flights' && call.op === 'insert') {
      if (opts.flightsInsert) return opts.flightsInsert(call);
      return { data: (call.payload as FlightInsert[]).map(asDb), error: null };
    }
    if (call.table === 'flights' && filterValue(call, 'message_id')) return { data: opts.existingDeliveries ?? [], error: null };
    if (call.table === 'flights') return { data: [], error: null };
    return { data: null, error: null };
  }, ME);
  setClientForTests(fake.client);
  const plan = vi.fn(async (input: PlanDeliveryInput) => plannedFlight(input));
  planFlightMock.mockImplementation(plan);
  return { ...fake, plan };
}

beforeEach(() => {
  resetFlightStoreForTests();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  setClientForTests(undefined);
  planFlightMock.mockReset();
  jetLagMock.mockClear();
  vi.restoreAllMocks();
});

describe('validateBody', () => {
  it('accepts 1 to 280 characters (code points), refuses blank', () => {
    expect(() => validateBody('hi')).not.toThrow();
    expect(() => validateBody('🐦'.repeat(280))).not.toThrow();
    expect(() => validateBody('a'.repeat(281))).toThrow(ContractError);
    expect(() => validateBody('')).toThrow(ContractError);
    expect(() => validateBody('   ')).toThrow(ContractError);
  });
});

describe('sendMessage', () => {
  it('inserts the message, then ONE flight insert with one delivery per other member', async () => {
    const { calls, plan } = setup();
    const res = await sendMessage({
      conversationId: CONV,
      body: 'hello',
      replyTo: 'm0',
      pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' },
    });

    const writes = calls.filter((c) => c.op === 'insert');
    expect(writes.map((c) => c.table)).toEqual(['messages', 'flights']);
    const msg = writes[0].payload as MessageRow;
    expect(msg).toMatchObject({
      conversation_id: CONV,
      sender_id: ME,
      body: 'hello',
      reply_to: 'm0',
      sender_tz: 'Europe/London',
      is_system: false,
    });
    expect(Number.isInteger(msg.sent_at)).toBe(true);
    expect(writes[0].returning).toBe(true);

    const rows = writes[1].payload as FlightInsert[];
    expect(rows).toHaveLength(2);
    for (const [to, pid] of [
      [BOB, 'p1'],
      [CAROL, 'p2'],
    ]) {
      const r = rows.find((x) => x.to_user === to)!;
      expect(r).toMatchObject({
        kind: 'delivery',
        message_id: msg.id,
        conversation_id: CONV,
        from_user: ME,
        pigeon_id: pid,
        origin_lng: 0.12,
        origin_lat: 52.2,
      });
    }
    expect(rows.find((x) => x.to_user === BOB)).toMatchObject({ dest_lng: -3.19, dest_lat: 55.95 });

    // The planner got the id before planning, the chars and my home.
    expect(plan).toHaveBeenCalledTimes(2);
    expect(plan.mock.calls[0][0]).toMatchObject({ chars: 5, origin: [0.12, 52.2] });
    expect(rows.map((r) => r.id).sort()).toEqual(plan.mock.calls.map((c) => c[0].id).sort());

    expect(res.message).toEqual(msg);
    expect(res.flights.map((f) => f.meta.toUser).sort()).toEqual([BOB, CAROL].sort());
  });

  it('throws not_enough_pigeons before any insert when a member has no pigeon, or two share one', async () => {
    const { calls } = setup();
    await expect(
      sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1' } }),
    ).rejects.toMatchObject({ code: 'not_enough_pigeons' });
    await expect(
      sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p1' } }),
    ).rejects.toMatchObject({ code: 'not_enough_pigeons' });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('refuses a pigeon of another owner, a long body, and a non-member', async () => {
    setup({ pigeons: [pigeon('p1'), pigeon('p2', 'someone-else')] });
    await expect(
      sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' } }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await expect(
      sendMessage({ conversationId: CONV, body: 'x'.repeat(281), pigeonByRecipient: { [BOB]: 'p1' } }),
    ).rejects.toMatchObject({ code: 'invalid' });
    setup({ members: [BOB, CAROL] });
    await expect(
      sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' } }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('keeps the message id in cause when the flight insert fails', async () => {
    const { calls } = setup({ flightsInsert: () => ({ data: null, error: pgError('42501', 'rls') }) });
    const err = await sendMessage({
      conversationId: CONV,
      body: 'hi',
      pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(ContractError);
    expect(err.code).toBe('forbidden');
    const msg = calls.find((c) => c.table === 'messages' && c.op === 'insert')!.payload as MessageRow;
    expect(failedMessageId(err)).toBe(msg.id);
    expect(err.cause).toMatchObject({ messageId: msg.id });
  });

  it('asks the jet lag of each pigeon and passes it to the planner', async () => {
    const { plan } = setup();
    jetLagMock.mockImplementation(async (pigeonId) => pigeonId === 'p2');
    await sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' } });
    const byPigeon = Object.fromEntries(plan.mock.calls.map(([i]) => [i.pigeon.id, i.jetLagged]));
    expect(byPigeon).toEqual({ p1: false, p2: true });
    const departsAt = plan.mock.calls[0][0].departsAt;
    expect(jetLagMock).toHaveBeenCalledWith('p2', departsAt);
    jetLagMock.mockImplementation(async () => false);
  });

  it('asks the upgrades of each pigeon and passes them to the planner', async () => {
    const { plan } = setup();
    upgradesMock.mockImplementation(async (pigeonId) => (pigeonId === 'p2' ? ['battery_pack', 'gov_drone'] : []));
    await sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' } });
    const byPigeon = Object.fromEntries(plan.mock.calls.map(([i]) => [i.pigeon.id, i.upgrades]));
    expect(byPigeon).toEqual({ p1: [], p2: ['battery_pack', 'gov_drone'] });
    expect(upgradesMock).toHaveBeenCalledWith('p2');
    upgradesMock.mockImplementation(async () => []);
  });

  it('keeps the message id in cause when the planner fails', async () => {
    setup();
    planFlightMock.mockImplementation(async () => {
      throw new Error('engine exploded');
    });
    const err = await sendMessage({ conversationId: CONV, body: 'hi', pigeonByRecipient: { [BOB]: 'p1', [CAROL]: 'p2' } }).catch(
      (e) => e,
    );
    expect(err.code).toBe('network');
    expect(failedMessageId(err)).toEqual(expect.any(String));
  });
});

describe('retryDeliveries', () => {
  const message: MessageRow = {
    id: 'm1',
    conversation_id: CONV,
    sender_id: ME,
    body: 'hello',
    reply_to: null,
    sent_at: 1000,
    sender_tz: 'Europe/London',
    is_system: false,
  };

  it('creates the deliveries that are missing, in one insert, and returns all of them', async () => {
    const bobFlight = asDb(plannedFlightRow('f-bob', BOB));
    const { calls } = setup({ message, existingDeliveries: [bobFlight] });
    const out = await retryDeliveries('m1', { [BOB]: 'p1', [CAROL]: 'p2' });
    const inserts = calls.filter((c) => c.op === 'insert');
    expect(inserts).toHaveLength(1);
    expect(inserts[0].table).toBe('flights');
    const rows = inserts[0].payload as FlightInsert[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ to_user: CAROL, message_id: 'm1', pigeon_id: 'p2', kind: 'delivery' });
    expect(out.map((r) => r.meta.toUser)).toEqual([BOB, CAROL]);
  });

  it('does nothing when every member has a delivery', async () => {
    const { calls } = setup({
      message,
      existingDeliveries: [asDb(plannedFlightRow('f-bob', BOB)), asDb(plannedFlightRow('f-carol', CAROL))],
    });
    const out = await retryDeliveries('m1', {});
    expect(out).toHaveLength(2);
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('refuses a message of another sender', async () => {
    setup({ message: { ...message, sender_id: BOB } });
    await expect(retryDeliveries('m1', { [BOB]: 'p1', [CAROL]: 'p2' })).rejects.toMatchObject({ code: 'forbidden' });
  });
});

function plannedFlightRow(id: string, to: string): FlightInsert {
  const f = plannedFlight({ id, pigeon: { id: 'px', personality: 'loyal', baseSpeedKmh: 80, fedAt: 0 }, origin: [0, 0], dest: [1, 1], departsAt: 1000, chars: 5 });
  return {
    id: f.id,
    kind: 'delivery',
    conversation_id: CONV,
    message_id: 'm1',
    parent_flight_id: null,
    pigeon_id: 'px',
    from_user: ME,
    to_user: to,
    origin_lat: 0,
    origin_lng: 0,
    dest_lat: 1,
    dest_lng: 1,
    path: f.path,
    timeline: f.timeline,
    departs_at: f.departsAt,
    arrives_at: f.arrivesAt,
    outcome: 'delivered',
    payload_mult: 1,
    rain_mm: 0,
    damage: 0,
    seed: id,
    distance_km: 360,
    caught_at: null,
    catch_km: null,
  };
}

describe('sameViewerMessages', () => {
  const vm = (id: string, over: Partial<ViewerMessage> = {}): ViewerMessage => ({
    message: { id } as MessageRow,
    direction: 'sent',
    flight: null,
    sortKey: 1,
    replyPlaceholder: false,
    receipts: { [BOB]: { state: 'in_flight', readAt: null, landedAt: null } },
    body: id,
    rain: null,
    ...over,
  });
  it('compares ids, keys and receipt states', () => {
    expect(sameViewerMessages([vm('a')], [vm('a')])).toBe(true);
    expect(sameViewerMessages([vm('a')], [vm('b')])).toBe(false);
    expect(sameViewerMessages([vm('a')], [vm('a', { receipts: { [BOB]: { state: 'seen', readAt: 5, landedAt: 9 } } })])).toBe(
      false,
    );
    expect(
      sameViewerMessages([vm('a')], [vm('a', { flight: flightRecFromRow(asDb(plannedFlightRow('f', BOB))) })]),
    ).toBe(false);
  });
});
