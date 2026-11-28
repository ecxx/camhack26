import { describe, expect, it } from 'vitest';
import { feedWithOutcome, flightEndInfo } from '../feed';
import { solveCatch } from '../catch';
import { buildFlight } from '../timeline';
import type { Flight, Town } from '../types';
import { CAMBRIDGE, EDINBURGH, T0, flight, pigeon } from './helpers';

const towns: Town[] = [
  { name: 'Peterborough', lat: 52.57, lng: -0.24 },
  { name: 'York', lat: 53.96, lng: -1.08 },
  { name: 'Newcastle', lat: 54.98, lng: -1.61 },
  { name: 'Edinburgh', lat: 55.95, lng: -3.19 },
];

function lostFlight(): Flight {
  for (let i = 0; i < 3000; i++) {
    const f = flight({ id: `lost${i}`, eventMult: 4, towns });
    if (f.outcome === 'lost') return f;
  }
  throw new Error('no lost flight found');
}

function caughtPair() {
  for (let i = 0; i < 200; i++) {
    const target = flight({ id: `t${i}`, pigeon: pigeon('lazy') });
    if (target.outcome !== 'delivered') continue;
    const chaser = buildFlight({
      id: `c${i}`,
      kind: 'intercept',
      pigeon: pigeon('loyal'),
      origin: CAMBRIDGE,
      dest: EDINBURGH,
      path: target.path,
      departsAt: T0 + 3_600_000,
      speedMult: 1.25,
      parentFlightId: target.id,
    });
    const c = solveCatch(target, chaser);
    if (c) return { target, chaser: { ...chaser, caughtAt: c.t, catchKm: c.km } };
  }
  throw new Error('no catch');
}

describe('feedWithOutcome', () => {
  it('delivered flight gets a Delivered entry only after arrival', () => {
    const f = flight({ id: 'd1' });
    const before = feedWithOutcome(f, f.arrivesAt - 1);
    expect(before.some((e) => e.event === 'delivered')).toBe(false);
    const after = feedWithOutcome(f, f.arrivesAt);
    expect(after[after.length - 1]).toMatchObject({ event: 'delivered', label: '\u{1F4EC} Delivered' });
  });

  it('never shows an entry from the future', () => {
    const f = flight({ id: 'fut', eventMult: 5 });
    for (let k = 0; k <= 20; k++) {
      const now = f.departsAt + ((f.arrivesAt - f.departsAt) * k) / 20;
      for (const e of feedWithOutcome(f, now)) expect(e.atMs).toBeLessThanOrEqual(now);
    }
  });

  it('lost flight is not duplicated', () => {
    const f = lostFlight();
    const feed = feedWithOutcome(f, f.arrivesAt + 1000, [], towns);
    expect(feed.filter((e) => e.event === 'lost')).toHaveLength(1);
    expect(feed[feed.length - 1].event).toBe('lost');
    expect(feed[feed.length - 1].label).toMatch(/Last seen over /);
  });

  it('caught target shows Intercepted and nothing after caughtAt', () => {
    const { target, chaser } = caughtPair();
    const end = flightEndInfo(target, [chaser]);
    expect(end).toMatchObject({ how: 'intercepted', atMs: chaser.caughtAt });
    const feed = feedWithOutcome(target, target.arrivesAt + 1000, [chaser], towns);
    const last = feed[feed.length - 1];
    expect(last).toMatchObject({ event: 'intercepted', atMs: chaser.caughtAt });
    expect(last.label).toMatch(/^\u{1F575}️ Intercepted near /u);
    for (const e of feed) expect(e.atMs).toBeLessThanOrEqual(chaser.caughtAt as number);
    // not yet caught: no outcome entry
    expect(feedWithOutcome(target, (chaser.caughtAt as number) - 1, [chaser]).some((e) => e.event === 'intercepted')).toBe(false);
  });

  it('interceptor shows Caught the target; an escaped target means a normal delivery', () => {
    const { chaser } = caughtPair();
    const feed = feedWithOutcome(chaser, chaser.arrivesAt + 1000, [], towns);
    expect(feed[feed.length - 1]).toMatchObject({ event: 'caught', atMs: chaser.caughtAt });
    expect(feed[feed.length - 1].label).toMatch(/^\u{1F3AF} Caught the target near /u);
    const escaped: Flight = { ...chaser, caughtAt: null, catchKm: null };
    const f2 = feedWithOutcome(escaped, escaped.arrivesAt, []);
    expect(f2[f2.length - 1].event).toBe('delivered');
  });
});
