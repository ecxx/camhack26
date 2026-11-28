import { describe, expect, it } from 'vitest';
import type { Flight } from '../../engine';
import { EGG_HATCH_MS, type EggRow, type FlightRec, type PigeonRow } from '../contract';
import { chickInsert, chickName, deliveryCounts, eggInsert, eggsToLay, unhatchedEggs } from '../eggs';

const UID = 'user-1';
const T = 1_000_000_000_000;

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

const rec = (id: string, pigeonId: string | null, over: Partial<Flight> = {}): FlightRec => ({
  flight: {
    id,
    kind: 'delivery',
    pigeonId,
    seed: id,
    path: [
      [0, 0],
      [0, 1],
    ],
    timeline: [],
    departsAt: T,
    arrivesAt: T + 1000,
    outcome: 'delivered',
    distanceKm: 100,
    payloadMult: 1,
    rainMm: 0,
    damage: 0,
    ...over,
  },
  meta: { conversationId: null, messageId: null, fromUser: null, toUser: null, createdBy: UID, origin: [0, 0], dest: [0, 1] },
});

const egg = (id: string, parent: string, milestone: number, over: Partial<EggRow> = {}): EggRow => ({
  id,
  owner_id: UID,
  parent_pigeon_id: parent,
  milestone,
  laid_at: T,
  hatch_at: T + EGG_HATCH_MS,
  ...over,
});

describe('deliveryCounts', () => {
  it('counts delivered deliveries of each pigeon', () => {
    const recs = [rec('a', 'p1'), rec('b', 'p1'), rec('c', 'p2')];
    const m = deliveryCounts(recs, ['p1', 'p2', 'p3'], T + 5000);
    expect([m.get('p1'), m.get('p2'), m.get('p3')]).toEqual([2, 1, 0]);
  });

  it('ignores a flight that has not landed yet, and counts it at the landing time', () => {
    const recs = [rec('a', 'p1')];
    expect(deliveryCounts(recs, ['p1'], T + 999).get('p1')).toBe(0);
    expect(deliveryCounts(recs, ['p1'], T + 1000).get('p1')).toBe(1);
  });

  it('ignores lost flights, other kinds and other pigeons', () => {
    const recs = [
      rec('lost', 'p1', { outcome: 'lost' }),
      rec('ret', 'p1', { kind: 'return' }),
      rec('wild', null, { kind: 'wild' }),
      rec('other', 'p9'),
    ];
    const m = deliveryCounts(recs, ['p1'], T + 5000);
    expect(m.get('p1')).toBe(0);
    expect(m.has('p9')).toBe(false);
  });

  it('ignores a delivery that an interceptor caught', () => {
    const target = rec('t', 'p1');
    const chaser = rec('c', 'p2', {
      kind: 'intercept',
      parentFlightId: 't',
      departsAt: T,
      arrivesAt: T + 400,
      caughtAt: T + 300,
    });
    const m = deliveryCounts([target, chaser], ['p1', 'p2'], T + 5000);
    expect(m.get('p1')).toBe(0);
  });
});

describe('eggsToLay', () => {
  const p = pigeon('p1');
  const lay = (count: number, eggs: EggRow[] = []) => eggsToLay([p], new Map([['p1', count]]), eggs);

  it('lays nothing below 5 deliveries', () => {
    for (const n of [0, 1, 4]) expect(lay(n)).toEqual([]);
  });

  it('lays milestone 1 at 5 and milestone 2 at 11', () => {
    expect(lay(5)).toEqual([{ parent: p, milestone: 1 }]);
    expect(lay(9)).toEqual([{ parent: p, milestone: 1 }]);
    expect(lay(11)).toEqual([{ parent: p, milestone: 2 }]);
  });

  it('does not lay a second egg for a milestone', () => {
    expect(lay(5, [egg('e1', 'p1', 1)])).toEqual([]);
    expect(lay(11, [egg('e2', 'p1', 2)])).toEqual([]);
  });

  it('does not backfill older milestones', () => {
    expect(lay(17)).toEqual([{ parent: p, milestone: 3 }]);
    expect(lay(17, [egg('e1', 'p1', 1)])).toEqual([{ parent: p, milestone: 3 }]);
  });

  it('ignores eggs of other pigeons', () => {
    expect(lay(5, [egg('e1', 'p2', 1)])).toEqual([{ parent: p, milestone: 1 }]);
  });
});

describe('eggInsert', () => {
  it('sets an integer laid_at and hatch_at 4 hours later', () => {
    const row = eggInsert(pigeon('p1'), 2, T + 0.6);
    expect(Number.isInteger(row.laid_at)).toBe(true);
    expect(row.laid_at).toBe(T + 1);
    expect(row.hatch_at).toBe(row.laid_at + 4 * 3_600_000);
    expect(row).toMatchObject({ owner_id: UID, parent_pigeon_id: 'p1', milestone: 2 });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('chickName', () => {
  it('adds the suffix', () => {
    expect(chickName('Gordon')).toBe('Gordon Jr.');
    expect(chickName('  Gordon  ')).toBe('Gordon Jr.');
  });

  it('cuts a long name to 24 characters and keeps the suffix', () => {
    const n = chickName('Wing Commander Featherstonehaugh');
    expect(n.length).toBeLessThanOrEqual(24);
    expect(n.endsWith(' Jr.')).toBe(true);
    expect(n).toBe('Wing Commander Feath Jr.');
  });

  it('does not leave a space before the suffix', () => {
    const n = chickName('A'.repeat(19) + ' B');
    expect(n).toBe('AAAAAAAAAAAAAAAAAAA Jr.');
  });
});

describe('chickInsert', () => {
  it('builds the pigeon row of the egg', () => {
    const parent = pigeon('p1', { name: 'Gordon', personality: 'showoff' });
    const e = egg('e1', 'p1', 1);
    const row = chickInsert(e, parent);
    expect(row).toMatchObject({
      owner_id: UID,
      name: 'Gordon Jr.',
      source: 'egg',
      egg_id: 'e1',
      parent_id: 'p1',
      fed_at: e.hatch_at,
      base_speed_kmh: 80,
    });
    expect(['lazy', 'showoff', 'loyal', 'chaotic']).toContain(row.personality);
    expect(chickInsert(e, parent).personality).toBe(row.personality);
  });
});

describe('unhatchedEggs', () => {
  it('drops the eggs that have a chick', () => {
    const eggs = [egg('e1', 'p1', 1), egg('e2', 'p1', 2)];
    const pigeons = [pigeon('p1'), pigeon('c1', { source: 'egg', egg_id: 'e1' })];
    expect(unhatchedEggs(eggs, pigeons).map((e) => e.id)).toEqual(['e2']);
  });
});
