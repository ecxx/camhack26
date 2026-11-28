import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from '../../clock';
import { buildFlight, type Flight } from '../../engine';
import { flightToInsert, RETURN_WAIT_MS, type FlightInsert, type FlightReadRow, type FlightRow } from '../contract';
import { resetFlightStoreForTests } from '../flights';
import { setClientForTests } from '../internal';
import { pigeonJetLagged } from '../jetlag';
import { ensureReturnFlight, markRead, returnDue, returnTiming, sweepPlan, realDelayUntil } from '../receipts';
import { fakeClient, filterValue, pgError, type FakeCall } from './fakeSupabase';

// The jet lag check is tested in jetlag.test.ts. Here it only gives an answer.
vi.mock('../jetlag', () => ({ pigeonJetLagged: vi.fn(async () => false) }));
const jetLagMock = vi.mocked(pigeonJetLagged);

const SENDER = 'aaaaaaaa-0000-4000-8000-000000000001';
const RECIPIENT = 'bbbbbbbb-0000-4000-8000-000000000002';
const PIGEON = 'pppppppp-0000-4000-8000-000000000001';
const CAMBRIDGE: [number, number] = [0.1218, 52.2053];
const EDINBURGH: [number, number] = [-3.1883, 55.9533];
const pigeonRow = {
  id: PIGEON,
  owner_id: SENDER,
  name: 'Pidge',
  personality: 'loyal',
  base_speed_kmh: 80,
  fed_at: 0,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '2026-11-28T10:00:00Z',
};

function parentFlight(id: string, departsAt: number, kind: 'delivery' | 'intercept' = 'delivery'): Flight {
  return buildFlight({
    id,
    kind,
    pigeon: { id: PIGEON, personality: 'loyal', baseSpeedKmh: 80, fedAt: departsAt },
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt,
    chars: 50,
    eventMult: 0,
  });
}

const toRow = (f: Flight, over: Partial<FlightRow> = {}, extra: { to?: string; from?: string } = {}): FlightRow => ({
  ...(flightToInsert(f, {
    conversationId: 'conv-1',
    messageId: f.kind === 'return' ? null : 'msg-1',
    fromUser: extra.from ?? SENDER,
    toUser: extra.to ?? RECIPIENT,
  }) as FlightRow),
  created_by: SENDER,
  created_at: '2026-11-28T10:00:00Z',
  ...over,
});

/** A parent that landed `agoMs` ago. */
function landed(id: string, agoMs: number): Flight {
  const probe = parentFlight(id, 0);
  const dur = probe.arrivesAt - probe.departsAt;
  return parentFlight(id, Math.round(now() - agoMs - dur));
}

interface World {
  parent: FlightRow;
  children?: FlightRow[];
  read?: FlightReadRow | null;
}

function setup(w: World, userId = RECIPIENT) {
  const inserts: FlightInsert[] = [];
  const fake = fakeClient((call: FakeCall) => {
    if (call.table === 'flights' && call.op === 'select') {
      if (filterValue(call, 'id')) return { data: w.parent.id === filterValue(call, 'id') ? w.parent : null, error: null };
      if (filterValue(call, 'parent_flight_id')) return { data: w.children ?? [], error: null };
    }
    if (call.table === 'flights' && call.op === 'insert') {
      const rows = call.payload as FlightInsert[];
      inserts.push(...rows);
      return { data: rows.map((r) => ({ ...r, created_by: userId, created_at: 'x' })), error: null };
    }
    if (call.table === 'flight_reads' && call.op === 'select') return { data: w.read ?? null, error: null };
    if (call.table === 'pigeons') return { data: pigeonRow, error: null };
    return { data: null, error: null };
  }, userId);
  setClientForTests(fake.client);
  return { fake, inserts };
}

beforeEach(() => {
  resetFlightStoreForTests();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  setClientForTests(undefined);
  vi.restoreAllMocks();
});

describe('returnDue / returnTiming (pure)', () => {
  const p = parentFlight('d1', 1_000_000);
  const arrives = p.arrivesAt;

  it('read: due at read_at', () => {
    const t = returnDue(p, arrives + 5_000, null, null, arrives + 6_000);
    expect(t?.reason).toBe('read');
    expect(t?.departsAt).toBe(Math.round(arrives + 5_000));
    expect(t?.limping).toBe(false);
  });

  it('read after the timeout counts as timeout', () => {
    const t = returnTiming({ parent: p, readAt: arrives + RETURN_WAIT_MS + 10, interceptChild: null });
    expect(t?.reason).toBe('timeout');
  });

  it('timeout: not due before, due after arrivesAt + RETURN_WAIT_MS', () => {
    expect(returnDue(p, null, null, null, arrives + RETURN_WAIT_MS - 1)).toBeNull();
    const t = returnDue(p, null, null, null, arrives + RETURN_WAIT_MS + 1);
    expect(t?.reason).toBe('timeout');
    expect(t?.departsAt).toBe(Math.round(arrives + RETURN_WAIT_MS));
  });

  it('nothing is due when a return exists', () => {
    expect(returnDue(p, arrives + 1, null, p, arrives + 9e9)).toBeNull();
  });

  it('lost: departs at arrivesAt from the loss point, limping', () => {
    const lost: Flight = { ...p, outcome: 'lost', arrivesAt: p.departsAt + 600_000 };
    expect(returnDue(lost, null, null, null, lost.arrivesAt - 1)).toBeNull();
    const t = returnDue(lost, null, null, null, lost.arrivesAt);
    expect(t?.reason).toBe('lost');
    expect(t?.departsAt).toBe(lost.arrivesAt);
    expect(t?.limping).toBe(true);
    expect(t?.fromKm).toBeGreaterThan(0);
    expect(t?.fromKm).toBeLessThan(p.distanceKm);
  });

  it('caught target: departs at caughtAt from catchKm, limping', () => {
    const chaser: Flight = { ...parentFlight('c1', p.departsAt + 1000, 'intercept'), parentFlightId: p.id, caughtAt: p.departsAt + 900_000, catchKm: 33 };
    const t = returnDue(p, null, chaser, null, chaser.caughtAt! + 1);
    expect(t).toMatchObject({ reason: 'caught', departsAt: chaser.caughtAt, fromKm: 33, limping: true });
    expect(returnDue(p, null, chaser, null, chaser.caughtAt! - 1)).toBeNull();
  });

  it('an escaped chaser does not change the normal rules', () => {
    const escaped: Flight = { ...parentFlight('c2', p.departsAt), parentFlightId: p.id, kind: 'intercept' };
    expect(returnTiming({ parent: p, readAt: null, interceptChild: escaped })?.reason).toBe('timeout');
  });

  it('chaser that caught its target: return from the catch point at caughtAt', () => {
    const base = parentFlight('c4', 5_000_000, 'intercept');
    const chaser: Flight = { ...base, caughtAt: base.departsAt + 600_000, catchKm: 21 };
    expect(returnDue(chaser, null, null, null, chaser.caughtAt! - 1)).toBeNull();
    expect(returnDue(chaser, null, null, null, chaser.caughtAt!)).toMatchObject({
      reason: 'chaser',
      departsAt: chaser.caughtAt,
      fromKm: 21,
      limping: false,
    });
  });

  it('chaser flight: return at its arrivesAt', () => {
    const chaser = parentFlight('c3', 5_000_000, 'intercept');
    expect(returnDue(chaser, null, null, null, chaser.arrivesAt - 1)).toBeNull();
    expect(returnDue(chaser, null, null, null, chaser.arrivesAt)).toMatchObject({ reason: 'chaser', departsAt: Math.round(chaser.arrivesAt) });
  });

  it('return and wild flights have no return', () => {
    expect(returnTiming({ parent: { ...p, kind: 'return' }, readAt: null, interceptChild: null })).toBeNull();
  });
});

describe('sweepPlan / realDelayUntil', () => {
  it('lists due flights of mine and the next due time', () => {
    const a = parentFlight('a', 0);
    const b = parentFlight('b', 0);
    const other = parentFlight('o', 0);
    const recs = [
      { flight: a, meta: { conversationId: 'c', messageId: 'm', fromUser: SENDER, toUser: RECIPIENT, createdBy: SENDER, origin: CAMBRIDGE, dest: EDINBURGH } },
      { flight: b, meta: { conversationId: 'c', messageId: 'm', fromUser: SENDER, toUser: RECIPIENT, createdBy: SENDER, origin: CAMBRIDGE, dest: EDINBURGH } },
      { flight: other, meta: { conversationId: 'c', messageId: 'm', fromUser: 'x', toUser: 'y', createdBy: 'x', origin: CAMBRIDGE, dest: EDINBURGH } },
      { flight: { ...parentFlight('r', 0), kind: 'return' as const, parentFlightId: 'b' }, meta: { conversationId: 'c', messageId: null, fromUser: RECIPIENT, toUser: SENDER, createdBy: RECIPIENT, origin: EDINBURGH, dest: CAMBRIDGE } },
    ];
    const reads: FlightReadRow[] = [{ flight_id: 'a', reader_id: RECIPIENT, read_at: a.arrivesAt + 10 }];
    const t1 = sweepPlan(recs, reads, SENDER, a.arrivesAt + 20);
    expect(t1.due).toEqual(['a']); // b has a return, o is not mine
    const t0 = sweepPlan(recs, [], SENDER, a.arrivesAt + 20);
    expect(t0.due).toEqual([]);
    expect(t0.nextDueAt).toBe(a.arrivesAt + RETURN_WAIT_MS);
  });

  it('converts virtual to real delay by the multiplier, capped', () => {
    expect(realDelayUntil(1_000_000 + 600_000, 1_000_000, 600)).toBe(1_100);
    expect(realDelayUntil(0, 5, 1)).toBe(100);
    expect(realDelayUntil(1e12, 0, 1)).toBe(60_000);
  });
});

describe('markRead', () => {
  it('inserts a flight_reads row with an integer read_at', async () => {
    const fake = fakeClient((c) => (c.op === 'select' ? { data: null, error: null } : { data: { flight_id: 'f1', reader_id: RECIPIENT, read_at: (c.payload as FlightReadRow).read_at }, error: null }), RECIPIENT);
    setClientForTests(fake.client);
    const row = await markRead('f1');
    expect(row.flight_id).toBe('f1');
    const ins = fake.calls.find((c) => c.op === 'insert')!;
    expect(ins.table).toBe('flight_reads');
    expect(Number.isInteger((ins.payload as FlightReadRow).read_at)).toBe(true);
  });

  it('returns the existing row without an insert', async () => {
    const existing: FlightReadRow = { flight_id: 'f1', reader_id: RECIPIENT, read_at: 123 };
    const fake = fakeClient(() => ({ data: existing, error: null }), RECIPIENT);
    setClientForTests(fake.client);
    expect(await markRead('f1')).toEqual(existing);
    expect(fake.calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('on a 23505 race selects and returns the existing row', async () => {
    const existing: FlightReadRow = { flight_id: 'f1', reader_id: RECIPIENT, read_at: 123 };
    let selects = 0;
    const fake = fakeClient((c) => {
      if (c.op === 'insert') return { data: null, error: pgError('23505') };
      return { data: selects++ === 0 ? null : existing, error: null };
    }, RECIPIENT);
    setClientForTests(fake.client);
    expect(await markRead('f1')).toEqual(existing);
    expect(filterValue(fake.calls[fake.calls.length - 1], 'flight_id')).toBe('f1');
  });

  it('maps an RLS refusal to forbidden', async () => {
    setClientForTests(fakeClient((c) => (c.op === 'select' ? { data: null, error: null } : { data: null, error: pgError('42501') }), RECIPIENT).client);
    await expect(markRead('f1')).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('ensureReturnFlight', () => {
  it('read: the recipient creates the return at read_at with the §7.3 columns', async () => {
    const parent = landed('d-read', 60_000);
    const readAt = Math.round(parent.arrivesAt + 1_000);
    const { inserts } = setup({ parent: toRow(parent), read: { flight_id: parent.id, reader_id: RECIPIENT, read_at: readAt } });
    const rec = await ensureReturnFlight(parent.id);
    expect(inserts).toHaveLength(1);
    const row = inserts[0];
    expect(row).toMatchObject({
      kind: 'return',
      pigeon_id: PIGEON,
      parent_flight_id: parent.id,
      from_user: RECIPIENT,
      to_user: SENDER,
      conversation_id: 'conv-1',
      message_id: null,
      departs_at: readAt,
    });
    expect(rec?.flight.kind).toBe('return');
    expect(rec?.meta.toUser).toBe(SENDER);
  });

  it('jet lag: asks with the parent in known, and a jet lagged return is slower (x0.7)', async () => {
    const parent = landed('d-jet', 60_000);
    const readAt = Math.round(parent.arrivesAt + 1_000);
    const read = { flight_id: parent.id, reader_id: RECIPIENT, read_at: readAt };
    const normal = setup({ parent: toRow(parent), read });
    await ensureReturnFlight(parent.id);
    expect(jetLagMock).toHaveBeenLastCalledWith(PIGEON, readAt, [expect.objectContaining({ flight: expect.objectContaining({ id: parent.id }) })]);
    jetLagMock.mockResolvedValueOnce(true);
    const lagged = setup({ parent: toRow(parent), read });
    await ensureReturnFlight(parent.id);
    const dur = (r: FlightInsert) => r.arrives_at - r.departs_at;
    expect(dur(lagged.inserts[0])).toBeGreaterThan(dur(normal.inserts[0]));
  });

  it('upgrades: the return uses parent.upgrades and never reads pigeon_upgrades (also limping)', async () => {
    const plain = landed('d-up0', 60_000);
    const withDrone: Flight = { ...landed('d-up1', 60_000), upgrades: ['battery_pack', 'gov_drone'] };
    const readAt = (f: Flight) => ({ flight_id: f.id, reader_id: RECIPIENT, read_at: Math.round(f.arrivesAt + 1_000) });
    const a = setup({ parent: toRow(plain), read: readAt(plain) });
    await ensureReturnFlight(plain.id);
    const b = setup({ parent: toRow(withDrone), read: readAt(withDrone) });
    await ensureReturnFlight(withDrone.id);
    expect(a.inserts[0].upgrades).toBeUndefined();
    expect(b.inserts[0].upgrades).toEqual(['battery_pack', 'gov_drone']);
    const dur = (r: FlightInsert) => r.arrives_at - r.departs_at;
    expect(dur(b.inserts[0])).toBeLessThan(dur(a.inserts[0]));
    expect(b.fake.calls.some((c) => c.table === 'pigeon_upgrades')).toBe(false);

    const full = { ...landed('d-up2', 30_000), upgrades: ['gov_drone' as const] };
    const lost: Flight = { ...full, outcome: 'lost', arrivesAt: full.departsAt + (full.arrivesAt - full.departsAt) / 2 };
    const c = setup({ parent: toRow(lost) }, SENDER);
    await ensureReturnFlight(lost.id);
    expect(c.inserts[0].upgrades).toEqual(['gov_drone']);
    expect(c.fake.calls.some((x) => x.table === 'pigeon_upgrades')).toBe(false);
  });

  it('timeout: due after arrivesAt + RETURN_WAIT_MS, departs at the timeout', async () => {
    const parent = landed('d-timeout', RETURN_WAIT_MS + 60_000);
    const { inserts } = setup({ parent: toRow(parent) }, SENDER);
    await ensureReturnFlight(parent.id);
    expect(inserts[0].departs_at).toBe(Math.round(parent.arrivesAt + RETURN_WAIT_MS));
    expect(inserts[0].from_user).toBe(RECIPIENT);
    expect(inserts[0].to_user).toBe(SENDER);
  });

  it('not due: unread and inside the wait gives null and no insert', async () => {
    const parent = landed('d-wait', 60_000);
    const { inserts } = setup({ parent: toRow(parent) });
    expect(await ensureReturnFlight(parent.id)).toBeNull();
    expect(inserts).toHaveLength(0);
  });

  it('lost: the sender creates a limping return from the loss point at arrivesAt', async () => {
    const full = landed('d-lost', 30_000);
    const lost: Flight = { ...full, outcome: 'lost', arrivesAt: full.departsAt + (full.arrivesAt - full.departsAt) / 2 };
    const { inserts } = setup({ parent: toRow(lost) }, SENDER);
    await ensureReturnFlight(lost.id);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].departs_at).toBe(Math.round(lost.arrivesAt));
    // The return path starts at the loss point (halfway) and ends at the origin.
    expect(inserts[0].origin_lng).not.toBeCloseTo(EDINBURGH[0], 1);
    expect(inserts[0].dest_lng).toBeCloseTo(CAMBRIDGE[0], 3);
    // Limping: slower than a plain return over the same distance.
    expect(inserts[0].distance_km).toBeLessThan(full.distanceKm);
  });

  it('concurrent calls for one parent insert one return', async () => {
    const parent = landed('d-conc', 60_000);
    const readAt = Math.round(parent.arrivesAt + 1_000);
    const { inserts } = setup({ parent: toRow(parent), read: { flight_id: parent.id, reader_id: RECIPIENT, read_at: readAt } });
    await Promise.all([ensureReturnFlight(parent.id), ensureReturnFlight(parent.id)]);
    expect(inserts).toHaveLength(1);
  });

  it('caught target: return departs at caughtAt from the catch point', async () => {
    const parent = parentFlight('d-caught', Math.round(now() - 3 * 3_600_000));
    const caughtAt = Math.round(parent.departsAt + 20 * 60_000);
    const chaser: Flight = { ...parentFlight('ch-1', parent.departsAt + 5_000, 'intercept'), parentFlightId: parent.id, caughtAt, catchKm: 25 };
    const { inserts } = setup({ parent: toRow(parent), children: [toRow(chaser, {}, { from: SENDER, to: RECIPIENT })] }, SENDER);
    await ensureReturnFlight(parent.id);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].departs_at).toBe(caughtAt);
    expect(inserts[0].parent_flight_id).toBe(parent.id);
    expect(inserts[0].distance_km).toBeLessThan(40);
  });

  it('chaser: the intercept flight gets its own return when it lands', async () => {
    const chaser = { ...landed('ch-2', 10_000), kind: 'intercept' as const, parentFlightId: 'target' };
    const { inserts } = setup({ parent: toRow(chaser) }, SENDER);
    await ensureReturnFlight(chaser.id);
    expect(inserts[0]).toMatchObject({ kind: 'return', parent_flight_id: chaser.id, to_user: SENDER, from_user: RECIPIENT, departs_at: Math.round(chaser.arrivesAt) });
  });

  it('returns the existing return instead of inserting', async () => {
    const parent = landed('d-have', 60_000);
    const ret = { ...parentFlight('r-1', parent.arrivesAt), kind: 'return' as const, parentFlightId: parent.id };
    const { inserts } = setup({ parent: toRow(parent), children: [toRow(ret, {}, { from: RECIPIENT, to: SENDER })] });
    const rec = await ensureReturnFlight(parent.id);
    expect(rec?.flight.id).toBe('r-1');
    expect(inserts).toHaveLength(0);
  });

  it('on 23505 returns the winner', async () => {
    const parent = landed('d-race', RETURN_WAIT_MS + 5_000);
    const winner = toRow({ ...parentFlight('r-win', parent.arrivesAt), kind: 'return', parentFlightId: parent.id }, {}, { from: RECIPIENT, to: SENDER });
    let inserted = false;
    const fake = fakeClient((call) => {
      if (call.table === 'flights' && call.op === 'select') {
        const byParentIn = call.filters.find((f) => f.kind === 'in' && f.column === 'parent_flight_id');
        if (call.filters.some((f) => f.kind === 'in' && f.column === 'id')) return { data: [], error: null };
        if (byParentIn) return { data: [winner], error: null };
        if (filterValue(call, 'id')) return { data: toRow(parent), error: null };
        if (filterValue(call, 'parent_flight_id')) return { data: inserted ? [winner] : [], error: null };
      }
      if (call.table === 'flights' && call.op === 'insert') {
        inserted = true;
        return { data: null, error: pgError('23505') };
      }
      if (call.table === 'pigeons') return { data: pigeonRow, error: null };
      return { data: null, error: null };
    }, SENDER);
    setClientForTests(fake.client);
    const rec = await ensureReturnFlight(parent.id);
    expect(rec?.flight.id).toBe('r-win');
  });

  it('is not my flight: null, no insert', async () => {
    const parent = landed('d-other', RETURN_WAIT_MS + 5_000);
    const { inserts } = setup({ parent: toRow(parent, {}, { from: 'x', to: 'y' }) });
    expect(await ensureReturnFlight(parent.id)).toBeNull();
    expect(inserts).toHaveLength(0);
  });
});
