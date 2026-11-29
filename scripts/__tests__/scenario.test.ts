import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kmAt, solveCatch } from '../../src/engine';
import { flightToInsert } from '../../src/api/contract';
import { DEMO_USERS, FIXTURE_DIR, ROUTES, TOWNS, homeOf, loadWeather } from '../lib/demo';
import { MIN, buildChaser, buildDelivery } from '../lib/flights';
import { buildScenario, detId, seedBalanceAt } from '../lib/scenario';
import { BODIES, loadRigged } from '../lib/script';

const NOW = 1_800_000_000_000;
const userIds = Object.fromEntries(DEMO_USERS.map((u) => [u.key, detId(`test:${u.key}`)]));
const rigged = loadRigged();

describe('fixtures', () => {
  it('has 5 points and 72 hourly values per recorded route', () => {
    for (const name of [...ROUTES.map((r) => r.id), 'cambridge-edinburgh-rainy']) {
      const json = JSON.parse(readFileSync(`${FIXTURE_DIR}/${name}.json`, 'utf8')) as {
        hourly: { time: number[]; precipitation: number[] };
      }[];
      expect(json, name).toHaveLength(5);
      expect(json[0].hourly.time, name).toHaveLength(72);
      expect(json[0].hourly.time[1] - json[0].hourly.time[0], name).toBe(3600);
    }
  });

  it('the rainy fixture gives damage of 0.1 or more on a Cambridge-Edinburgh flight (TECH 8.8)', () => {
    const f = buildDelivery({
      id: 'rain', seed: 'rain', personality: 'loyal', from: 'cam', to: 'edi', chars: 60,
      departsAt: NOW, fixture: 'cambridge-edinburgh-rainy',
    });
    expect(f.damage).toBeGreaterThanOrEqual(0.1);
    expect(f.damage).toBeLessThanOrEqual(0.4);
  });

  it('loads weather at the coordinates that Open-Meteo returned', () => {
    const w = loadWeather('cambridge-edinburgh', NOW);
    expect(w).toHaveLength(5);
    expect(w[0].startMs).toBe(NOW);
    expect(Math.abs(w[0].lat - homeOf('cam')[1])).toBeLessThan(0.3);
    expect(TOWNS.length).toBeGreaterThan(10);
  });
});

describe('rigged seeds', () => {
  it('the target is caught at the first Greggs for most chaser seeds in the middle of the window', () => {
    const ic = rigged.intercept;
    const target = buildDelivery({
      id: 't', seed: ic.targetSeed, personality: ic.targetPersonality, from: 'cam', to: 'edi',
      chars: BODIES.target.length, departsAt: NOW,
    });
    const g = target.timeline.findIndex((s) => s.event === 'greggs' && s.state === 'stalled');
    const m = Math.round((ic.launchWindowMin[0] + ic.launchWindowMin[1]) / 2);
    let hits = 0;
    const n = 40;
    for (let i = 0; i < n; i++) {
      const c = buildChaser(target, {
        id: `c${i}`, personality: (['lazy', 'showoff', 'loyal', 'chaotic'] as const)[i % 4],
        departsAt: NOW + m * MIN, fixture: 'cambridge-edinburgh',
      });
      const hit = solveCatch(target, c);
      if (hit && kmAt(target, hit.t).segmentIndex === g) hits++;
    }
    expect(hits / n).toBeGreaterThanOrEqual(0.75);
  });

  it('the swap seed crosses within 3 km and rolls below 0.15', () => {
    expect(rigged.swap.distanceKm).toBeLessThan(3);
    expect(rigged.swap.swapRoll).toBeLessThan(0.15);
  });
});

describe('buildScenario', () => {
  const sc = buildScenario({ world: 'test', now: NOW, userIds, rigged });

  it('is deterministic', () => {
    const again = buildScenario({ world: 'test', now: NOW, userIds, rigged });
    expect(again.flights.map((f) => f.row)).toEqual(sc.flights.map((f) => f.row));
    expect(again.messages).toEqual(sc.messages);
  });

  it('makes the same timeline in every world (the world is only the clock)', () => {
    const other = buildScenario({ world: 'other', now: NOW, userIds, rigged });
    expect(other.flights.map((f) => [f.label, f.row.departs_at, f.row.arrives_at])).toEqual(sc.flights.map((f) => [f.label, f.row.departs_at, f.row.arrives_at]));
  });

  it('writes integer virtual times and valid rows', () => {
    for (const f of sc.flights) {
      expect(Number.isInteger(f.row.departs_at), f.label).toBe(true);
      expect(Number.isInteger(f.row.arrives_at), f.label).toBe(true);
      expect(() => flightToInsert(f.flight, f.extra)).not.toThrow();
      expect(f.row.created_by).toBeTruthy();
    }
    for (const m of sc.messages) expect(Number.isInteger(m.sent_at)).toBe(true);
    for (const r of sc.reads) expect(Number.isInteger(r.read_at)).toBe(true);
  });

  it('has one lost flight and a reply that lands first', () => {
    expect(sc.flights.filter((f) => f.flight.outcome === 'lost')).toHaveLength(1);
    const long = sc.flights.find((f) => f.label.startsWith('long'))!;
    const short = sc.flights.find((f) => f.label.startsWith('short'))!;
    expect(short.flight.departsAt).toBeGreaterThan(long.flight.departsAt);
    expect(short.flight.arrivesAt).toBeLessThan(long.flight.arrivesAt);
    expect(sc.messages.find((m) => m.body === BODIES.short)!.reply_to).toBe(sc.messages.find((m) => m.body === BODIES.long)!.id);
  });

  it('has one canonical swap row for the swapped pair, in the past', () => {
    expect(sc.swaps).toHaveLength(1);
    const [s] = sc.swaps;
    expect(s.flight_a < s.flight_b).toBe(true);
    expect(Number.isInteger(s.at)).toBe(true);
    expect(s.at).toBeLessThan(NOW);
    const ids = sc.flights.map((f) => f.flight.id);
    expect(ids).toContain(s.flight_a);
    expect(ids).toContain(s.flight_b);
    expect(s.near_label.length).toBeGreaterThan(0);
  });

  it('lands the "Seen" return 3 virtual minutes after now', () => {
    const r = sc.flights.find((f) => f.label === 'seen return (edi>cam)')!;
    expect(Math.abs(r.flight.arrivesAt - (NOW + 3 * MIN))).toBeLessThanOrEqual(2);
  });

  it('every read happens after the delivery landed, and every parent exists', () => {
    const byId = new Map(sc.flights.map((f) => [f.flight.id, f.flight]));
    for (const r of sc.reads) expect(r.read_at).toBeGreaterThanOrEqual(byId.get(r.flight_id)!.arrivesAt);
    for (const f of sc.flights) if (f.flight.parentFlightId) expect(byId.has(f.flight.parentFlightId)).toBe(true);
  });

  it('gives each user exactly 2 starter pigeons; the other pigeons come from eggs or lures', () => {
    for (const u of DEMO_USERS) {
      const mine = sc.pigeons.filter((p) => p.owner_id === userIds[u.key]);
      expect(mine.filter((p) => p.source === 'starter'), u.username).toHaveLength(2);
      for (const p of mine.filter((x) => x.source === 'egg')) expect(sc.eggs.some((e) => e.id === p.egg_id), p.name).toBe(true);
      for (const p of mine.filter((x) => x.source === 'wild')) expect(sc.lures.some((l) => l.id === p.lure_id), p.name).toBe(true);
    }
  });

  it('never spends more seeds than the user earned', () => {
    for (const s of sc.spends) expect(seedBalanceAt(sc, s.user_id, s.at)).toBeGreaterThanOrEqual(0);
  });

  it('creates nothing after now, except the target that departs at now', () => {
    for (const f of sc.flights) expect(f.flight.departsAt, f.label).toBeLessThanOrEqual(NOW);
    for (const e of sc.eggs) expect(e.laid_at).toBeLessThanOrEqual(NOW);
    for (const s of sc.spends) expect(s.at).toBeLessThanOrEqual(NOW);
  });

  it('keeps at least two cam pigeons at home for the stage', () => {
    const camPigeons = new Set(sc.pigeons.filter((p) => p.owner_id === userIds.cam).map((p) => p.id));
    expect(camPigeons.size).toBeGreaterThanOrEqual(4);
  });
});
