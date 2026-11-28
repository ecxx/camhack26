import { describe, expect, it } from 'vitest';
import { buildFlight } from '../timeline';
import { PERSONALITIES } from '../personality';
import type { EventKind, Flight, Personality, WeatherPoint } from '../types';
import { CAMBRIDGE, EDINBURGH, T0, flight, pigeon } from './helpers';

const wx = (precip: number): WeatherPoint[] => [
  { lng: -1.5, lat: 54, startMs: T0, windKmh: [0], windDirFrom: [0], precipMm: [precip] },
];
const dur = (f: Flight) => f.arrivesAt - f.departsAt;
const count = (fs: Flight[], ev: EventKind) => fs.reduce((s, f) => s + f.timeline.filter((x) => x.event === ev).length, 0);
const many = (p: Personality, n: number, tag: string) =>
  Array.from({ length: n }, (_, i) =>
    buildFlight({ id: `np-${tag}-${p}-${i}`, kind: 'delivery', pigeon: pigeon(p), origin: CAMBRIDGE, dest: EDINBURGH, departsAt: T0 }),
  );

describe('fussy', () => {
  // eventMult 0 removes the random events, so only the weather changes the time.
  const calm = (p: Personality, precip: number) => flight({ pigeon: pigeon(p), weather: wx(precip), eventMult: 0 });

  it('flies like a loyal pigeon when it is dry', () => {
    expect(dur(calm('fussy', 0))).toBe(dur(calm('loyal', 0)));
  });

  it('is slower in rain (0.4x airspeed, not 0.6x)', () => {
    const ratio = dur(calm('fussy', 3)) / dur(calm('loyal', 3));
    expect(ratio).toBeGreaterThan(1.45);
    expect(ratio).toBeLessThan(1.55);
  });

  it('refuses to fly in heavy rain that does not ground other pigeons', () => {
    const f = calm('fussy', 5);
    const stops = f.timeline.filter((s) => s.event === 'storm');
    expect(stops.length).toBeGreaterThan(0);
    for (const s of stops) expect(s.label).toMatch(/Refused to fly in this rain/);
    expect(calm('loyal', 5).timeline.filter((s) => s.event === 'storm')).toHaveLength(0);
  });

  it('is grounded by a real storm like everyone else', () => {
    for (const p of ['fussy', 'loyal'] as const) {
      const stops = calm(p, 9).timeline.filter((s) => s.event === 'storm');
      expect(stops.length).toBeGreaterThan(0);
      for (const s of stops) expect(s.label).toMatch(/Grounded by a storm/);
    }
  });

  it('meets far fewer hawks', () => {
    const hawks = (p: Personality) => {
      const fs = many(p, 1500, 'hawk');
      return count(fs, 'hawk') + count(fs, 'lost');
    };
    expect(hawks('fussy')).toBeLessThan(hawks('loyal') * 0.5);
  });
});

describe('disorganised', () => {
  it('takes wrong turns, and the other personalities never do', () => {
    const fs = many('disorganised', 400, 'turn');
    const turns = count(fs, 'wrongturn');
    // 0.05 per 15 km bucket, about 35 buckets: about 1.7 per flight.
    expect(turns / fs.length).toBeGreaterThan(1);
    expect(turns / fs.length).toBeLessThan(2.5);
    for (const p of ['lazy', 'showoff', 'loyal', 'chaotic', 'fussy'] as const) {
      expect(PERSONALITIES[p].wrongTurnP).toBe(0);
      expect(count(many(p, 100, 'turn'), 'wrongturn')).toBe(0);
    }
  });

  it('wrong turns are time-only detours that keep the path length', () => {
    for (const f of many('disorganised', 200, 'km').filter((x) => x.outcome === 'delivered')) {
      for (const s of f.timeline) {
        if (s.event === 'wrongturn') {
          expect(s.state).toBe('detour');
          expect(s.kmPerMs).toBe(0);
          expect(s.label).toMatch(/Took a wrong turn.*\+\d+ km/);
        }
      }
      const km = f.timeline.reduce((s, x) => s + x.kmPerMs * x.durMs, 0);
      expect(Math.abs(km - f.distanceKm)).toBeLessThan(1e-6);
    }
  });

  it('flies 5% faster when nothing happens', () => {
    const calm = (p: Personality) => dur(flight({ pigeon: pigeon(p), weather: wx(0), eventMult: 0 }));
    expect(calm('loyal') / calm('disorganised')).toBeCloseTo(1.05, 2);
  });

  it('wrong turns use their own RNG stream, so the other events of a seed do not move', () => {
    // A disorganised flight has the same non-wrong-turn events as a loyal flight with the same seed and stall rate.
    const a = flight({ id: 'stream', pigeon: pigeon('disorganised'), weather: wx(0) });
    const b = flight({ id: 'stream', pigeon: pigeon('chaotic'), weather: wx(0), eventMult: 1 / 1.8 });
    const evs = (f: Flight) => f.timeline.filter((s) => s.event && s.event !== 'wrongturn').map((s) => s.event);
    expect(evs(a)).toEqual(evs(b));
  });
});
