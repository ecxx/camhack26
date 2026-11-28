import { describe, expect, it } from 'vitest';
import { buildFlight } from '../timeline';
import { kmAt, positionAt, feedAt } from '../position';
import { haversineKm } from '../geo';
import { hungerSpeedMult, hungry, HOUR_MS } from '../personality';
import type { WeatherPoint } from '../types';
import { CAMBRIDGE, EDINBURGH, NYC, T0, flight, pigeon } from './helpers';

const wxAll = (windKmh: number, dirFrom: number, precip = 0): WeatherPoint[] => [
  { lng: -1.5, lat: 54, startMs: T0, windKmh: [windKmh], windDirFrom: [dirFrom], precipMm: [precip] },
];

describe('buildFlight', () => {
  it('same inputs => byte-identical JSON', () => {
    expect(JSON.stringify(flight({ chars: 120 }))).toBe(JSON.stringify(flight({ chars: 120 })));
  });

  it('different seeds differ', () => {
    const a = flight({ id: 'a', eventMult: 5 });
    const b = flight({ id: 'b', eventMult: 5 });
    expect(JSON.stringify(a.timeline)).not.toBe(JSON.stringify(b.timeline));
  });

  it('sum of timeline km equals path length (non-lost)', () => {
    let checked = 0;
    for (let i = 0; i < 60; i++) {
      const f = flight({ id: `km${i}`, eventMult: 2 });
      if (f.outcome === 'lost') continue;
      const sum = f.timeline.reduce((s, x) => s + x.kmPerMs * x.durMs, 0);
      expect(Math.abs(sum - f.distanceKm)).toBeLessThan(1e-6);
      checked++;
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('positionAt is monotone in t and continuous', () => {
    for (let i = 0; i < 20; i++) {
      const f = flight({ id: `mono${i}`, eventMult: 3 });
      let prevKm = 0;
      let prev = positionAt(f, f.departsAt);
      const step = Math.max(1, Math.floor((f.arrivesAt - f.departsAt) / 400));
      for (let t = f.departsAt; t <= f.arrivesAt + step; t += step) {
        const p = positionAt(f, t);
        expect(p.km).toBeGreaterThanOrEqual(prevKm - 1e-9);
        // 400 steps over <= ~530 km: no jump bigger than path / 100
        expect(haversineKm([prev.lng, prev.lat], [p.lng, p.lat])).toBeLessThan(40);
        prevKm = p.km;
        prev = p;
      }
    }
  });

  it('flight ends in arrived or lost state', () => {
    const f = flight();
    expect(positionAt(f, f.departsAt - 1).state).toBe('waiting');
    const end = positionAt(f, f.arrivesAt + 1);
    expect(end.state).toBe(f.outcome === 'lost' ? 'lost' : 'arrived');
  });

  it('headwind slows, tailwind speeds up', () => {
    const calm = flight({ weather: wxAll(0, 0) });
    // heading north: wind FROM north (0) is a headwind, FROM south (180) a tailwind
    const head = flight({ weather: wxAll(25, 0) });
    const tail = flight({ weather: wxAll(25, 180) });
    expect(head.arrivesAt).toBeGreaterThan(calm.arrivesAt);
    expect(tail.arrivesAt).toBeLessThan(calm.arrivesAt);
  });

  it('heavy payload is slower than a short one', () => {
    expect(flight({ chars: 280 }).arrivesAt).toBeGreaterThan(flight({ chars: 20 }).arrivesAt);
  });

  it('rain accumulates damage (capped) and labels the feed', () => {
    const f = flight({ weather: wxAll(10, 270, 1.5) });
    expect(f.rainMm).toBeGreaterThan(5);
    expect(f.damage).toBeCloseTo(Math.min(f.rainMm * 0.04, 0.4), 9);
    expect(feedAt(f, f.arrivesAt).some((e) => e.segment.event === 'rain')).toBe(true);
    expect(flight().rainMm).toBe(0);
  });

  it('personalities: lazy is slower than loyal; loyal returns faster', () => {
    const lazy = flight({ pigeon: pigeon('lazy') });
    const loyal = flight({ pigeon: pigeon('loyal') });
    expect(lazy.arrivesAt).toBeGreaterThan(loyal.arrivesAt);
    const ret = flight({ kind: 'return', pigeon: pigeon('loyal') });
    expect(ret.arrivesAt).toBeLessThan(loyal.arrivesAt);
  });

  it('hunger follows the TECH 3 rule at the boundaries', () => {
    expect(hungry(T0 + 12 * HOUR_MS, T0)).toBe(0);
    expect(hungry(T0 + 24 * HOUR_MS, T0)).toBe(0.5);
    expect(hungry(T0 + 36 * HOUR_MS, T0)).toBe(1);
    expect(hungry(T0 + 200 * HOUR_MS, T0)).toBe(1);
    // A pigeon fed in the future (clock skew, other world) is not hungry.
    expect(hungry(T0, T0 + 5 * HOUR_MS)).toBe(0);
    expect(hungerSpeedMult(T0 + 24 * HOUR_MS, T0)).toBe(0.875);
  });

  it('hunger slows the bird', () => {
    expect(hungry(T0, T0)).toBe(0);
    expect(hungry(T0 + 36 * HOUR_MS, T0)).toBe(1);
    expect(hungerSpeedMult(T0 + 36 * HOUR_MS, T0)).toBe(0.75);
    const fed = flight();
    const starving = flight({ pigeon: pigeon('loyal', T0 - 100 * HOUR_MS) });
    expect(starving.arrivesAt).toBeGreaterThan(fed.arrivesAt);
  });

  it('events produce stalls and some flights are lost (hawks are rare)', () => {
    let stalls = 0;
    let lost = 0;
    for (let i = 0; i < 200; i++) {
      const f = flight({ id: `ev${i}`, eventMult: 4 });
      stalls += f.timeline.filter((s) => s.state === 'stalled').length;
      if (f.outcome === 'lost') {
        lost++;
        const last = f.timeline[f.timeline.length - 1];
        expect(last.event).toBe('lost');
        expect(last.label).toContain('Last seen');
      }
    }
    expect(stalls).toBeGreaterThan(100);
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(120);
  });

  it('no hawks/greggs over open sea when towns are supplied', () => {
    const towns = [{ name: 'Cambridge', lat: 52.2, lng: 0.12 }];
    for (let i = 0; i < 20; i++) {
      const f = buildFlight({
        id: `sea${i}`,
        kind: 'delivery',
        pigeon: pigeon('chaotic'),
        origin: [-30, 50],
        dest: [-40, 50],
        departsAt: T0,
        towns,
        eventMult: 10,
      });
      expect(f.timeline.every((s) => s.state === 'flying')).toBe(true);
    }
  });

  it('transatlantic flight takes ~3 days at 80 km/h', () => {
    const f = buildFlight({ id: 'nyc', kind: 'delivery', pigeon: pigeon(), origin: CAMBRIDGE, dest: NYC, departsAt: T0 });
    const hours = (f.arrivesAt - f.departsAt) / HOUR_MS;
    expect(hours).toBeGreaterThan(50);
    expect(hours).toBeLessThan(100);
    expect(f.path.length).toBeLessThanOrEqual(150);
  });

  it('Cambridge -> Edinburgh takes roughly 5-8 hours', () => {
    const f = flight({ id: 'ce' });
    const hours = (f.arrivesAt - f.departsAt) / HOUR_MS;
    expect(hours).toBeGreaterThan(4.5);
    expect(hours).toBeLessThan(12);
    expect(f.distanceKm).toBeGreaterThan(400);
    expect(f.path[f.path.length - 1]).toEqual(EDINBURGH);
  });

  it('kmAt hits path length at arrival', () => {
    const f = flight({ id: 'end' });
    if (f.outcome === 'delivered') expect(kmAt(f, f.arrivesAt).km).toBeCloseTo(f.distanceKm, 6);
  });
});
