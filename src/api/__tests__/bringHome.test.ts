import { describe, expect, it } from 'vitest';
import type { Flight, LngLat } from '../../engine';
import { BRING_HOME_MARGIN_MS, bringHomePlan, estimateReturnArrival, futureEggs, jumpText, pendingReturns, type BringHomeInput } from '../bringHome';
import { EGG_HATCH_MS, MARRIAGE_EGG_MILESTONE, RETURN_WAIT_MS, type EggRow, type FlightRec, type PigeonRow } from '../contract';

const ME = 'me';
const BOB = 'bob';
const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const PATH: LngLat[] = [
  [0, 52],
  [1, 52],
];
const KM = 68.5;

const pigeon = (id: string, owner = ME): PigeonRow => ({
  id,
  owner_id: owner,
  name: `Bird ${id}`,
  personality: 'loyal',
  base_speed_kmh: 80,
  fed_at: NOW,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '',
});

/** A flight of `durH` hours that flies the whole path at one speed. */
function fl(id: string, over: Partial<Flight> & { pigeonId: string | null }, departsAt: number, durH: number): Flight {
  const durMs = durH * HOUR;
  return {
    id,
    kind: 'delivery',
    seed: id,
    path: PATH,
    timeline: [{ durMs, kmPerMs: KM / durMs, state: 'flying', startKm: 0 }],
    departsAt,
    arrivesAt: departsAt + durMs,
    outcome: 'delivered',
    distanceKm: KM,
    payloadMult: 1,
    rainMm: 0,
    damage: 0,
    parentFlightId: null,
    ...over,
  };
}

const rec = (flight: Flight, from: string | null = ME, to: string | null = BOB): FlightRec => ({
  flight,
  meta: { conversationId: 'c', messageId: 'm', fromUser: from, toUser: to, createdBy: ME, origin: PATH[0], dest: PATH[1] },
});

const married = (f: Flight): Flight => ({
  ...f,
  outcome: 'lost',
  timeline: [...f.timeline, { durMs: 1, kmPerMs: 0, state: 'stalled', startKm: KM, event: 'married' }],
  arrivesAt: f.arrivesAt + 1,
});

function input(over: Partial<BringHomeInput> = {}): BringHomeInput {
  return { myId: ME, pigeons: [], recs: [], reads: [], eggs: [], nowMs: NOW, ...over };
}

describe('bringHomePlan', () => {
  it('is null when every pigeon is home and no egg waits', () => {
    const done = fl('old', { pigeonId: 'p1' }, NOW - 10 * HOUR, 1);
    const back = fl('old-r', { pigeonId: 'p1', kind: 'return', parentFlightId: 'old' }, NOW - 8 * HOUR, 1);
    const plan = bringHomePlan(input({ pigeons: [pigeon('p1')], recs: [rec(done), rec(back, BOB, ME)] }));
    expect(plan).toEqual({ targetMs: null, away: [] });
  });

  it('an unread delivery returns after the 2 h wait: the planned return decides the target', () => {
    const out = fl('d1', { pigeonId: 'p1' }, NOW - HOUR, 3);
    const base = input({ pigeons: [pigeon('p1')], recs: [rec(out)] });
    const pending = pendingReturns(base);
    expect(pending).toHaveLength(1);
    expect(pending[0].decision).toMatchObject({ reason: 'timeout', departsAt: out.arrivesAt + RETURN_WAIT_MS });
    const landed = out.arrivesAt + RETURN_WAIT_MS + 3 * HOUR;
    const plan = bringHomePlan({ ...base, returnArrivals: new Map([['d1', landed]]) });
    expect(plan.away).toEqual([expect.objectContaining({ kind: 'pigeon', id: 'p1', status: 'outbound', doneAt: landed })]);
    expect(plan.targetMs).toBe(landed + BRING_HOME_MARGIN_MS);
  });

  it('a read delivery returns at the read; without a planned return it uses an estimate', () => {
    const out = fl('d1', { pigeonId: 'p1' }, NOW - 4 * HOUR, 3);
    const readAt = NOW - 30 * 60_000;
    const base = input({ pigeons: [pigeon('p1')], recs: [rec(out)], reads: [{ flight_id: 'd1', reader_id: BOB, read_at: readAt }] });
    expect(pendingReturns(base)[0].decision).toMatchObject({ reason: 'read', departsAt: readAt });
    const plan = bringHomePlan(base);
    expect(plan.away[0]).toMatchObject({ status: 'waiting' });
    // 3 h at the mean speed, plus 25%.
    expect(plan.away[0].doneAt).toBe(estimateReturnArrival(out, pendingReturns(base)[0].decision));
    expect(plan.away[0].doneAt).toBe(readAt + 3.75 * HOUR);
  });

  it('counts returning pigeons, a caught chaser, eggs and wild pigeons; ignores retired pigeons', () => {
    const ret = fl('r1', { pigeonId: 'p1', kind: 'return', parentFlightId: 'x' }, NOW - HOUR, 2);
    const target = fl('t1', { pigeonId: 'p2' }, NOW - HOUR, 5);
    const chaser = fl('c1', { pigeonId: 'p3', kind: 'intercept', parentFlightId: 't1', caughtAt: NOW + HOUR, catchKm: 40 }, NOW - 30 * 60_000, 4);
    const wed = married(fl('w1', { pigeonId: 'p4' }, NOW - 10 * HOUR, 1));
    const wild = fl('wild1', { pigeonId: null, kind: 'wild' }, NOW - HOUR, 1.5);
    const egg: EggRow = { id: 'e1', owner_id: ME, parent_pigeon_id: 'p1', milestone: 1, laid_at: NOW - HOUR, hatch_at: NOW + 3 * HOUR };
    const dueEgg: EggRow = { id: 'e2', owner_id: ME, parent_pigeon_id: 'p1', milestone: 2, laid_at: NOW - 5 * HOUR, hatch_at: NOW - HOUR };
    const wedEgg: EggRow = { id: 'e3', owner_id: ME, parent_pigeon_id: 'p4', milestone: MARRIAGE_EGG_MILESTONE, laid_at: NOW - 9 * HOUR, hatch_at: NOW - 5 * HOUR };
    const plan = bringHomePlan(
      input({
        pigeons: [pigeon('p1'), pigeon('p2'), pigeon('p3'), pigeon('p4'), pigeon('idle', BOB)],
        recs: [rec(ret, BOB, ME), rec(target), rec(chaser), rec(wed), rec(wild, null, ME)],
        eggs: [egg, dueEgg, wedEgg],
        returnArrivals: new Map([
          ['t1', NOW + 4 * HOUR],
          ['c1', NOW + 2 * HOUR],
        ]),
      }),
    );
    const byId = Object.fromEntries(plan.away.map((a) => [a.id, a]));
    expect(byId.p1).toMatchObject({ status: 'returning', doneAt: ret.arrivesAt });
    // The caught target and its chaser both fly home from the catch.
    expect(byId.p2).toMatchObject({ status: 'outbound', doneAt: NOW + 4 * HOUR });
    expect(byId.p3).toMatchObject({ status: 'outbound', doneAt: NOW + 2 * HOUR });
    expect(byId.p4).toBeUndefined();
    expect(byId.idle).toBeUndefined();
    expect(byId.wild1).toMatchObject({ kind: 'wild', doneAt: wild.arrivesAt });
    expect(byId.e1).toMatchObject({ kind: 'egg', doneAt: egg.hatch_at });
    // A due egg hatches when a sweeper runs: no wait.
    expect(byId.e2).toBeUndefined();
    expect(plan.targetMs).toBe(NOW + 4 * HOUR + BRING_HOME_MARGIN_MS);
    expect(plan.away.map((a) => a.doneAt)).toEqual([...plan.away.map((a) => a.doneAt)].sort((a, b) => a - b));
  });
});

describe('bringHomePlan: the other side of my conversations', () => {
  it("counts a pigeon of another user that flies to me, and its return; not that user's eggs", () => {
    // Bob's pigeon flies to me (visible by RLS: I am the recipient), lands in 2 h, I have not read it.
    const toMe = fl('b1', { pigeonId: 'bob-p' }, NOW - HOUR, 3);
    const bobEgg: EggRow = { id: 'be', owner_id: BOB, parent_pigeon_id: 'bob-p', milestone: 1, laid_at: NOW, hatch_at: NOW + 9 * HOUR };
    const base = input({ pigeons: [pigeon('p1'), pigeon('bob-p', BOB)], recs: [rec(toMe, BOB, ME)], eggs: [bobEgg] });
    const pending = pendingReturns(base);
    expect(pending).toEqual([expect.objectContaining({ pigeon: expect.objectContaining({ id: 'bob-p' }) })]);
    expect(pending[0].decision).toMatchObject({ reason: 'timeout', departsAt: toMe.arrivesAt + RETURN_WAIT_MS });
    const back = toMe.arrivesAt + RETURN_WAIT_MS + 2 * HOUR;
    const plan = bringHomePlan({ ...base, returnArrivals: new Map([['b1', back]]) });
    expect(plan.away.map((a) => a.id)).toEqual(['bob-p']);
    expect(plan.targetMs).toBe(back + BRING_HOME_MARGIN_MS);
    // Its return in the air (created by either side) decides it once it exists.
    const ret = fl('b1-r', { pigeonId: 'bob-p', kind: 'return', parentFlightId: 'b1' }, toMe.arrivesAt + 10 * 60_000, 2.5);
    const later = bringHomePlan({ ...base, recs: [rec(toMe, BOB, ME), rec(ret, ME, BOB)], nowMs: toMe.arrivesAt + HOUR });
    expect(later.away).toEqual([expect.objectContaining({ id: 'bob-p', status: 'returning', doneAt: ret.arrivesAt })]);
  });
});

describe('futureEggs', () => {
  it('a marriage in the air sends an egg home that hatches 4 h after the landing', () => {
    const wed = married(fl('w1', { pigeonId: 'p1' }, NOW - HOUR, 2));
    const eggs = futureEggs(input({ pigeons: [pigeon('p1')], recs: [rec(wed)] }));
    expect(eggs).toEqual([expect.objectContaining({ kind: 'egg', doneAt: wed.arrivesAt + EGG_HATCH_MS })]);
    // The married pigeon itself is not away (it retires), but the plan waits for its egg.
    const plan = bringHomePlan(input({ pigeons: [pigeon('p1'), pigeon('p2'), pigeon('p3')], recs: [rec(wed)] }));
    expect(plan.targetMs).toBe(wed.arrivesAt + EGG_HATCH_MS + BRING_HOME_MARGIN_MS);
  });

  it('the fifth delivered landing lays a milestone egg', () => {
    const done = [0, 1, 2, 3].map((i) => fl(`d${i}`, { pigeonId: 'p1' }, NOW - (20 - i) * HOUR, 1));
    const fifth = fl('d4', { pigeonId: 'p1' }, NOW - HOUR, 3);
    const eggs = futureEggs(input({ pigeons: [pigeon('p1')], recs: [...done, fifth].map((f) => rec(f)) }));
    expect(eggs).toEqual([expect.objectContaining({ id: 'next:p1:1', doneAt: fifth.arrivesAt + EGG_HATCH_MS })]);
    // Already laid: nothing.
    const laid: EggRow = { id: 'e', owner_id: ME, parent_pigeon_id: 'p1', milestone: 1, laid_at: NOW, hatch_at: NOW + EGG_HATCH_MS };
    expect(futureEggs(input({ pigeons: [pigeon('p1')], recs: [...done, fifth].map((f) => rec(f)), eggs: [laid] }))).toEqual([]);
  });
});

describe('jumpText', () => {
  it('rounds up to the minute', () => {
    expect(jumpText(0)).toBe('+0 min');
    expect(jumpText(61_000)).toBe('+2 min');
    expect(jumpText(7 * HOUR + 12 * 60_000)).toBe('+7 h 12 min');
    expect(jumpText(27 * HOUR)).toBe('+1 d 3 h');
  });
});
