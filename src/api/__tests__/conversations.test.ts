import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGroup,
  fetchBaseSummaries,
  findOrCreateDirect,
  isMissingRpc,
  lastArrivalByConversation,
  onConversationsChanged,
  sortSummaries,
  withLastMessageAt,
} from '../conversations';
import {
  ContractError,
  flightRecFromRow,
  type ConversationMemberRow,
  type ConversationRow,
  type ConversationSummary,
  type FlightRow,
  type UserRow,
} from '../contract';
import { setClientForTests } from '../internal';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

const ME = 'me-1';
const BOB = 'bob-2';

const conv = (id: string, over: Partial<ConversationRow> = {}): ConversationRow => ({
  id,
  title: null,
  is_group: false,
  created_by: ME,
  created_at: '2026-11-28T10:00:00Z',
  ...over,
});

const user = (id: string): UserRow => ({
  id,
  username: id,
  home_lat: 52,
  home_lng: 0,
  home_label: id,
  tz: 'Europe/London',
  created_at: '',
});

const flightRow = (id: string, over: Partial<FlightRow> = {}): FlightRow => ({
  id,
  kind: 'delivery',
  conversation_id: 'c1',
  message_id: 'm1',
  parent_flight_id: null,
  pigeon_id: 'p1',
  from_user: BOB,
  to_user: ME,
  created_by: BOB,
  origin_lat: 0,
  origin_lng: 0,
  dest_lat: 1,
  dest_lng: 1,
  path: [
    [0, 0],
    [1, 1],
  ],
  timeline: [{ durMs: 1000, kmPerMs: 0.1, state: 'flying', startKm: 0 }],
  departs_at: 1000,
  arrives_at: 2000,
  outcome: 'delivered',
  payload_mult: 1,
  rain_mm: 0,
  damage: 0,
  seed: id,
  distance_km: 100,
  caught_at: null,
  catch_km: null,
  upgrades: [],
  created_at: '',
  ...over,
});

/** fakeClient with an rpc() mock. */
function withRpc(handler: (call: FakeCall) => FakeResult, rpc: (fn: string, args: unknown) => FakeResult & { status?: number }) {
  const fake = fakeClient(handler, ME);
  const rpcMock = vi.fn(async (fn: string, args: unknown) => rpc(fn, args));
  Object.assign(fake.client, { rpc: rpcMock });
  setClientForTests(fake.client);
  return { ...fake, rpc: rpcMock };
}

afterEach(() => setClientForTests(undefined));

describe('findOrCreateDirect', () => {
  it('uses the RPC and notifies the hooks', async () => {
    const row = conv('c-rpc');
    const { rpc, calls } = withRpc(
      () => ({ data: null, error: null }),
      () => ({ data: row, error: null }),
    );
    const seen = vi.fn();
    const off = onConversationsChanged(seen);
    await expect(findOrCreateDirect(BOB)).resolves.toEqual(row);
    off();
    expect(rpc).toHaveBeenCalledWith('find_or_create_direct', { p_other: BOB });
    expect(calls).toHaveLength(0);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('maps 22023 to invalid and refuses my own id without a call', async () => {
    const { rpc } = withRpc(
      () => ({ data: null, error: null }),
      () => ({ data: null, error: pgError('22023', 'invalid other user') }),
    );
    await expect(findOrCreateDirect(BOB)).rejects.toMatchObject({ code: 'invalid' });
    await expect(findOrCreateDirect(ME)).rejects.toMatchObject({ code: 'invalid' });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('falls back to an existing 1:1 conversation when the RPC is missing', async () => {
    const members: ConversationMemberRow[] = [
      { conversation_id: 'c-group', user_id: ME },
      { conversation_id: 'c-group', user_id: BOB },
      { conversation_id: 'c-other', user_id: ME },
      { conversation_id: 'c-other', user_id: 'carol' },
      { conversation_id: 'c-bob', user_id: ME },
      { conversation_id: 'c-bob', user_id: BOB },
    ];
    const { calls } = withRpc(
      (call) => {
        if (call.table === 'conversation_members' && filterValue(call, 'user_id')) {
          return { data: members.filter((m) => m.user_id === ME), error: null };
        }
        if (call.table === 'conversation_members') return { data: members, error: null };
        if (call.table === 'conversations') {
          // The group is filtered by the query; return it anyway to check the client filter too.
          return { data: [conv('c-group', { is_group: true }), conv('c-other'), conv('c-bob')], error: null };
        }
        return { data: null, error: null };
      },
      () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }),
    );
    const row = await findOrCreateDirect(BOB);
    expect(row.id).toBe('c-bob');
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('falls back to insert conversation (with read-back) then both members (without read-back)', async () => {
    let inserted: ConversationRow | null = null;
    const { calls } = withRpc(
      (call) => {
        if (call.table === 'conversation_members' && call.op === 'select') return { data: [], error: null };
        if (call.table === 'users') return { data: { id: BOB }, error: null };
        if (call.table === 'conversations' && call.op === 'insert') {
          inserted = { ...conv('x'), ...(call.payload as object) } as ConversationRow;
          return { data: inserted, error: null };
        }
        if (call.table === 'conversation_members' && call.op === 'insert') return { data: null, error: null };
        return { data: null, error: null };
      },
      () => ({ data: null, error: { code: 'PGRST202', message: 'missing' }, status: 404 }),
    );
    const row = await findOrCreateDirect(BOB);
    expect(row).toBe(inserted);
    const convInsert = calls.find((c) => c.table === 'conversations' && c.op === 'insert')!;
    expect(convInsert.returning).toBe(true);
    expect(convInsert.payload).toMatchObject({ is_group: false, created_by: ME });
    const memInsert = calls.find((c) => c.table === 'conversation_members' && c.op === 'insert')!;
    expect(memInsert.returning).toBe(false);
    expect(memInsert.payload).toEqual([
      { conversation_id: row.id, user_id: ME },
      { conversation_id: row.id, user_id: BOB },
    ]);
  });

  it('fallback: an unknown user is invalid', async () => {
    withRpc(
      (call) => {
        if (call.table === 'conversation_members') return { data: [], error: null };
        if (call.table === 'users') return { data: null, error: null };
        return { data: null, error: null };
      },
      () => ({ data: null, error: { code: 'PGRST202', message: 'missing' }, status: 404 }),
    );
    await expect(findOrCreateDirect(BOB)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('other RPC errors are mapped', async () => {
    withRpc(
      () => ({ data: null, error: null }),
      () => ({ data: null, error: pgError('42501', 'denied') }),
    );
    await expect(findOrCreateDirect(BOB)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('isMissingRpc', () => {
    expect(isMissingRpc({ code: 'PGRST202' })).toBe(true);
    expect(isMissingRpc({ code: '42883' })).toBe(true);
    expect(isMissingRpc({ code: 'X' }, 404)).toBe(true);
    expect(isMissingRpc({ code: '22023' }, 400)).toBe(false);
  });
});

describe('createGroup', () => {
  function groupClient(memberInsert: FakeResult = { data: null, error: null }) {
    const fake = fakeClient((call) => {
      if (call.table === 'conversations' && call.op === 'insert') {
        return { data: { ...conv('g'), ...(call.payload as object) }, error: null };
      }
      if (call.table === 'conversation_members' && call.op === 'insert') return memberInsert;
      return { data: null, error: null };
    }, ME);
    setClientForTests(fake.client);
    return fake;
  }

  it('inserts the group, then all members with me, without read-back', async () => {
    const { calls } = groupClient();
    const row = await createGroup({ title: ' Pals ', memberIds: [BOB, 'carol', BOB] });
    expect(row).toMatchObject({ is_group: true, title: 'Pals', created_by: ME });
    const mem = calls.find((c) => c.table === 'conversation_members')!;
    expect(mem.returning).toBe(false);
    expect((mem.payload as ConversationMemberRow[]).map((m) => m.user_id)).toEqual([ME, BOB, 'carol']);
  });

  it('refuses fewer than 2 or more than 3 other members, and my own id', async () => {
    const { calls } = groupClient();
    await expect(createGroup({ title: 't', memberIds: [BOB] })).rejects.toMatchObject({ code: 'invalid' });
    await expect(createGroup({ title: 't', memberIds: ['a', 'b', 'c', 'd'] })).rejects.toMatchObject({ code: 'invalid' });
    await expect(createGroup({ title: 't', memberIds: [ME, BOB, 'c'] })).rejects.toMatchObject({ code: 'invalid' });
    expect(calls).toHaveLength(0);
  });

  it('maps the member cap trigger (23514) to invalid', async () => {
    groupClient({ data: null, error: pgError('23514', 'too many conversation members') });
    const err = await createGroup({ title: 't', memberIds: [BOB, 'carol', 'dave'] }).catch((e) => e);
    expect(err).toBeInstanceOf(ContractError);
    expect(err.code).toBe('invalid');
  });
});

describe('summaries', () => {
  it('lastArrivalByConversation: only landed, delivered, not caught flights to me', () => {
    const flights = [
      flightRow('landed', { arrives_at: 2000 }),
      flightRow('in-air', { arrives_at: 9000 }),
      flightRow('lost', { arrives_at: 2500, outcome: 'lost' }),
      flightRow('mine', { arrives_at: 2600, from_user: ME, to_user: BOB }),
      flightRow('caught', { arrives_at: 2700 }),
      flightRow('chaser', {
        kind: 'intercept',
        parent_flight_id: 'caught',
        from_user: BOB,
        to_user: ME,
        caught_at: 1500,
        arrives_at: 2400,
      }),
      flightRow('other-conv', { conversation_id: 'c2', arrives_at: 3000 }),
    ].map(flightRecFromRow);
    const map = lastArrivalByConversation(flights, ME, 5000);
    expect(map.get('c1')).toBe(2000);
    expect(map.get('c2')).toBe(3000);
    // Before the landing nothing shows.
    expect(lastArrivalByConversation(flights, ME, 1999).get('c1')).toBeUndefined();
  });

  it('withLastMessageAt and sortSummaries', () => {
    const base = [
      { conversation: conv('a', { created_at: '2026-01-01' }), members: [], lastSentAt: 100 },
      { conversation: conv('b', { created_at: '2026-01-02' }), members: [], lastSentAt: null },
      { conversation: conv('c', { created_at: '2026-01-03' }), members: [], lastSentAt: null },
      { conversation: conv('d', { created_at: '2026-01-04' }), members: [], lastSentAt: 50 },
    ];
    const list = withLastMessageAt(base, new Map([['b', 300], ['d', 40]]));
    expect(list.map((s) => s.lastMessageAt)).toEqual([100, 300, null, 50]);
    expect(sortSummaries(list).map((s: ConversationSummary) => s.conversation.id)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('fetchBaseSummaries joins members, users and my last sent_at', async () => {
    const fake = fakeClient((call) => {
      if (call.table === 'conversation_members' && filterValue(call, 'user_id')) {
        return { data: [{ conversation_id: 'c1' }], error: null };
      }
      if (call.table === 'conversation_members') {
        return { data: [{ conversation_id: 'c1', user_id: ME }, { conversation_id: 'c1', user_id: BOB }], error: null };
      }
      if (call.table === 'conversations') return { data: [conv('c1')], error: null };
      if (call.table === 'messages') {
        expect(filterValue(call, 'sender_id')).toBe(ME);
        return { data: [{ conversation_id: 'c1', sent_at: 70 }, { conversation_id: 'c1', sent_at: 90 }], error: null };
      }
      if (call.table === 'users') return { data: [user(ME), user(BOB)], error: null };
      return { data: null, error: null };
    }, ME);
    const out = await fetchBaseSummaries(fake.client, ME);
    expect(out).toHaveLength(1);
    expect(out[0].members.map((u) => u.id)).toEqual([ME, BOB]);
    expect(out[0].lastSentAt).toBe(90);
  });
});
