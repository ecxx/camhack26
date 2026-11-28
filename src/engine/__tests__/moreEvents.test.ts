import { describe, expect, it } from 'vitest';
import { EVENT_P, buildFlight, isMarried } from '../timeline';
import type { EventKind, Flight, Town } from '../types';
import { CAMBRIDGE, EDINBURGH, T0, pigeon } from './helpers';
import towns from '../../../fixtures/towns.json';

const NEW_EVENTS: EventKind[] = ['spoons', 'tree', 'max', 'roundabout', 'plane', 'dropped', 'married'];

function many(n: number, over: { canMarry?: boolean; eventMult?: number; tag?: string } = {}): Flight[] {
  return Array.from({ length: n }, (_, i) =>
    buildFlight({
      id: `more-${over.tag ?? ''}${i}`,
      kind: 'delivery',
      pigeon: pigeon('chaotic'),
      origin: CAMBRIDGE,
      dest: EDINBURGH,
      departsAt: T0,
      towns: towns as Town[],
      chars: 100,
      canMarry: over.canMarry,
      eventMult: over.eventMult,
    }),
  );
}

const withEvent = (fs: Flight[], ev: EventKind) => fs.filter((f) => f.timeline.some((s) => s.event === ev));

describe('more events (TECH section 7)', () => {
  it('keeps the expected number of events: the stall group sums to 0.10 and the rest to 0.08', () => {
    const stall = EVENT_P.greggs + EVENT_P.bread + EVENT_P.spoons;
    const other =
      EVENT_P.turbine + EVENT_P.hawk + EVENT_P.rival + EVENT_P.tree + EVENT_P.max + EVENT_P.roundabout + EVENT_P.plane + EVENT_P.dropped + EVENT_P.married;
    expect(stall).toBeCloseTo(0.1, 10);
    expect(other).toBeCloseTo(0.08, 10);
    // The loss rate per bucket is the old one (0.02 x 0.04) when the pigeon can marry.
    expect(EVENT_P.hawk * 0.04 + EVENT_P.married).toBeCloseTo(0.02 * 0.04, 10);
  });

  it('every new event happens, and its label has no emoji', () => {
    const fs = many(300, { canMarry: true, eventMult: 8, tag: 'all' });
    for (const ev of NEW_EVENTS) {
      const hit = withEvent(fs, ev);
      expect(hit.length, ev).toBeGreaterThan(0);
      const seg = hit[0].timeline.find((s) => s.event === ev)!;
      expect(seg.label, ev).toBeTruthy();
      expect(seg.label, ev).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it('a pigeon marries only when canMarry is set', () => {
    expect(withEvent(many(300, { eventMult: 8, tag: 'no' }), 'married')).toHaveLength(0);
  });

  it('a marriage ends the flight like a loss: truncated, outcome lost, last entry married', () => {
    const fs = withEvent(many(300, { canMarry: true, eventMult: 8, tag: 'm' }), 'married');
    expect(fs.length).toBeGreaterThan(0);
    for (const f of fs) {
      expect(isMarried(f)).toBe(true);
      expect(f.outcome).toBe('lost');
      expect(f.timeline.filter((s) => s.event === 'married')).toHaveLength(1);
      expect(f.arrivesAt).toBe(f.departsAt + f.timeline.reduce((s, x) => s + x.durMs, 0));
      const km = f.timeline.reduce((s, x) => s + x.kmPerMs * x.durMs, 0);
      expect(km).toBeLessThan(f.distanceKm);
    }
  });

  it('a hawk loss is not a marriage', () => {
    const lost = many(300, { eventMult: 8, tag: 'h' }).filter((f) => f.outcome === 'lost');
    expect(lost.length).toBeGreaterThan(0);
    for (const f of lost) expect(isMarried(f)).toBe(false);
  });

  it('a 747 hop is fast, keeps the path length and never reaches the destination', () => {
    const fs = withEvent(many(300, { eventMult: 8, tag: 'p' }), 'plane').filter((f) => f.outcome === 'delivered');
    expect(fs.length).toBeGreaterThan(0);
    for (const f of fs) {
      const hops = f.timeline.filter((s) => s.event === 'plane');
      for (const h of hops) {
        expect(h.state).toBe('flying');
        expect(h.kmPerMs * 3_600_000).toBeCloseTo(800, 0);
        expect(h.startKm + h.kmPerMs * h.durMs).toBeLessThan(f.distanceKm);
      }
      const km = f.timeline.reduce((s, x) => s + x.kmPerMs * x.durMs, 0);
      expect(Math.abs(km - f.distanceKm)).toBeLessThan(1e-6);
    }
  });

  it('a dropped part of the scroll adds damage, only on deliveries', () => {
    const fs = withEvent(many(300, { eventMult: 8, tag: 'd' }), 'dropped');
    expect(fs.length).toBeGreaterThan(0);
    for (const f of fs) expect(f.damage).toBeGreaterThanOrEqual(0.1);
    const ret = Array.from({ length: 300 }, (_, i) =>
      buildFlight({ id: `ret-${i}`, kind: 'return', pigeon: pigeon('chaotic'), origin: CAMBRIDGE, dest: EDINBURGH, departsAt: T0, eventMult: 8 }),
    );
    expect(withEvent(ret, 'dropped')).toHaveLength(0);
  });

  it('max is a tree: a stall of 5 to 15 min, and the two share the old 1% tree rate', () => {
    expect(EVENT_P.tree + EVENT_P.max).toBeCloseTo(0.01, 10);
    const fs = many(300, { eventMult: 8, tag: 'x' });
    for (const ev of ['tree', 'max'] as const) {
      const segs = fs.flatMap((f) => f.timeline.filter((s) => s.event === ev));
      expect(segs.length, ev).toBeGreaterThan(0);
      for (const s of segs) {
        expect(s.state).toBe('stalled');
        expect(s.durMs).toBeGreaterThanOrEqual(5 * 60_000);
        expect(s.durMs).toBeLessThanOrEqual(15 * 60_000);
      }
    }
  });

  it('a roundabout label never says "lost" (that word means a lost flight)', () => {
    for (const f of withEvent(many(300, { eventMult: 8, tag: 'r' }), 'roundabout')) {
      for (const s of f.timeline.filter((x) => x.event === 'roundabout')) {
        expect(s.label).toMatch(/Swindon/);
        expect(s.label).not.toMatch(/lost/i);
      }
    }
  });

  it('canMarry changes nothing else: the same seed gives the same other events', () => {
    const a = many(50, { tag: 's' });
    const b = many(50, { tag: 's', canMarry: true });
    const old = (f: Flight) => f.timeline.filter((s) => s.event && !NEW_EVENTS.includes(s.event)).map((s) => s.label);
    for (let i = 0; i < a.length; i++) {
      if (isMarried(b[i])) continue;
      expect(old(b[i])).toEqual(old(a[i]));
    }
  });
});
