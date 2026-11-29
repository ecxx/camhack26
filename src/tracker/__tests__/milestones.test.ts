import { describe, expect, it } from 'vitest';
import { buildFlight, kmAt, pathLengthKm, type Flight, type Town } from '../../engine';
import { buildMilestones, computeEta, progressFraction, timeAtKm } from '../milestones';

const T0 = 1_800_000_000_000;
const CAMBRIDGE: [number, number] = [0.1218, 52.2053];
const EDINBURGH: [number, number] = [-3.1883, 55.9533];
const towns: Town[] = [
  { name: 'Peterborough', lat: 52.57, lng: -0.24 },
  { name: 'York', lat: 53.96, lng: -1.08 },
  { name: 'Newcastle', lat: 54.98, lng: -1.61 },
  { name: 'Edinburgh', lat: 55.95, lng: -3.19 },
];

function mk(id: string, eventMult = 1): Flight {
  return buildFlight({
    id,
    kind: 'delivery',
    pigeon: { id: 'p', personality: 'loyal', baseSpeedKmh: 80, fedAt: T0 },
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt: T0,
    eventMult,
    towns,
  });
}

function find(pred: (f: Flight) => boolean, eventMult = 1): Flight {
  for (let i = 0; i < 3000; i++) {
    const f = mk(`f${i}`, eventMult);
    if (pred(f)) return f;
  }
  throw new Error('none');
}

describe('buildMilestones', () => {
  const f = find((x) => x.outcome === 'delivered');
  it('is empty before departure', () => {
    expect(buildMilestones({ flight: f, now: T0 - 1, towns })).toEqual([]);
  });
  it('starts with collected and departed', () => {
    const m = buildMilestones({ flight: f, now: T0, towns, fromLabel: 'Cambridge' });
    expect(m.map((x) => x.label)).toEqual(['Scroll collected from Cambridge', 'Took to the skies']);
  });
  it('never has an entry after now, and grows with now', () => {
    let prev = 0;
    for (let t = T0; t <= f.arrivesAt + 3_600_000; t += 600_000) {
      const m = buildMilestones({ flight: f, now: t, towns });
      expect(m.every((x) => x.atMs <= t)).toBe(true);
      expect(m.length).toBeGreaterThanOrEqual(prev);
      prev = m.length;
    }
  });
  it('lists passing towns at least 20 km apart, out for delivery and the end', () => {
    const m = buildMilestones({ flight: f, now: f.arrivesAt + 1, towns });
    const passing = m.filter((x) => x.kind === 'passing');
    expect(passing.length).toBeGreaterThan(0);
    for (let i = 1; i < passing.length; i++) {
      expect(passing[i].label).not.toBe(passing[i - 1].label);
      expect(timeAtKm(f, 1)).toBeLessThan(passing[i].atMs);
    }
    expect(m.some((x) => x.label === 'Out for delivery, circling for the window')).toBe(true);
    expect(m[m.length - 1].label).toMatch(/Delivered/);
  });
  it('does not reveal a loss before it happens', () => {
    const lost = find((x) => x.outcome === 'lost', 4);
    const before = buildMilestones({ flight: lost, now: lost.arrivesAt - 60_000, towns });
    expect(before.some((x) => x.kind === 'end')).toBe(false);
    expect(before.some((x) => /lost/i.test(x.label))).toBe(false);
    const after = buildMilestones({ flight: lost, now: lost.arrivesAt + 1, towns });
    expect(after.some((x) => /lost/i.test(x.label))).toBe(true);
  });
  it('has no emoji in the labels and keeps the engine event for the icon', () => {
    const lost = find((x) => x.outcome === 'lost', 4);
    const m = buildMilestones({ flight: lost, now: lost.arrivesAt + 1, towns });
    for (const x of m) expect(x.label).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(m.find((x) => x.kind === 'end')?.event).toBe('lost');
    for (const x of m.filter((y) => y.kind === 'event')) expect(x.event).toBeDefined();
  });
});

describe('computeEta', () => {
  const f = find((x) => x.outcome === 'delivered');
  it('is null before start and after the end', () => {
    expect(computeEta(f, T0 - 1)).toBeNull();
    expect(computeEta(f, f.arrivesAt + 1)).toBeNull();
  });
  it('uses remaining km over the current speed', () => {
    const t = T0 + (f.arrivesAt - T0) / 2;
    const eta = computeEta(f, t)!;
    expect(eta.etaMs).toBeGreaterThan(t);
    expect(eta.remainingKm).toBeCloseTo(pathLengthKm(f.path) - kmAt(f, t).km, 3);
    expect(eta.speedKmh).toBeGreaterThan(0);
  });
  it('uses the next flying speed when the flight starts with a stall (a forced Max), and adds no future stall', () => {
    const MIN = 60_000;
    const base = mk('eta-stall');
    const km = pathLengthKm(base.path);
    const v = 60 / 3_600_000; // 60 km/h
    const plane = 800 / 3_600_000;
    const f: Flight = {
      ...base,
      outcome: 'delivered',
      timeline: [
        { durMs: 10 * MIN, kmPerMs: 0, state: 'stalled', startKm: 0, event: 'max', label: 'Flew into Max' },
        { durMs: 30 * MIN, kmPerMs: plane, state: 'flying', startKm: 0, event: 'plane' },
        { durMs: Math.round(100 / v), kmPerMs: v, state: 'flying', startKm: 400 },
        { durMs: 30 * MIN, kmPerMs: 0, state: 'stalled', startKm: 500, event: 'greggs' },
        { durMs: Math.round((km - 500) / v), kmPerMs: v, state: 'flying', startKm: 500 },
      ],
    };
    f.arrivesAt = f.departsAt + f.timeline.reduce((s, x) => s + x.durMs, 0);
    const t = T0 + 5 * MIN;
    const eta = computeEta(f, t)!;
    expect(eta).not.toBeNull();
    // The 747 hop is skipped: the speed is the next normal flying speed.
    expect(eta.speedKmh).toBeCloseTo(60, 6);
    expect(eta.remainingKm).toBeCloseTo(km, 6);
    // Remaining km over that speed: the Greggs stall later in the flight is not in it.
    expect(eta.etaMs).toBeCloseTo(t + km / v, 0);
    // A flight with no flying segment at all still has no ETA.
    expect(computeEta({ ...f, timeline: [f.timeline[0]], arrivesAt: T0 + 10 * MIN }, t)).toBeNull();
  });
});

describe('progressFraction', () => {
  it('goes from 0 to 1', () => {
    const f = find((x) => x.outcome === 'delivered');
    expect(progressFraction(f, T0)).toBe(0);
    expect(progressFraction(f, f.arrivesAt + 10)).toBeGreaterThan(0.99);
  });
});
