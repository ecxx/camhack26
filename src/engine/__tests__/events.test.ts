import { describe, expect, it } from 'vitest';
import { buildFlight } from '../timeline';
import { haversineKm } from '../geo';
import type { EventKind, LngLat, Personality } from '../types';
import { T0, pigeon } from './helpers';

// Routes of about 150, 300 and 500 km.
const ROUTES: { name: string; a: LngLat; b: LngLat }[] = [
  { name: '150km', a: [0.1218, 52.2053], b: [-1.1, 53.3] },
  { name: '300km', a: [0.1218, 52.2053], b: [-2.2426, 53.4808] },
  { name: '500km', a: [0.1218, 52.2053], b: [-3.1883, 55.9533] },
];
const N = 3000;

function run(a: LngLat, b: LngLat, personality: Personality, n = N, tag = '') {
  return Array.from({ length: n }, (_, i) =>
    buildFlight({ id: `ev-${tag}${personality}-${i}`, kind: 'delivery', pigeon: pigeon(personality), origin: a, dest: b, departsAt: T0 }),
  );
}

const count = (fs: ReturnType<typeof run>, ev: EventKind) =>
  fs.reduce((s, f) => s + f.timeline.filter((x) => x.event === ev).length, 0);

describe('event table (TECH section 7)', () => {
  it('measures the hawk loss rate on UK routes', () => {
    const rates: string[] = [];
    for (const r of ROUTES) {
      const km = haversineKm(r.a, r.b);
      const fs = run(r.a, r.b, 'loyal', N, r.name);
      const lost = fs.filter((f) => f.outcome === 'lost').length / N;
      rates.push(`${r.name} (${Math.round(km)} km): ${(lost * 100).toFixed(2)}% lost`);
      // 2% hawk per 15 km bucket x 4% loss = about 0.9% per 100 km.
      expect(lost).toBeGreaterThan(0.002);
      expect(lost).toBeLessThan(0.035);
    }
    console.log(`loss rates: ${rates.join('; ')}`);
  });

  it('lost flights are truncated, end with a lost entry and arrive at the loss time', () => {
    const fs = run(ROUTES[2].a, ROUTES[2].b, 'chaotic', 1500, 'trunc').filter((f) => f.outcome === 'lost');
    expect(fs.length).toBeGreaterThan(10);
    for (const f of fs) {
      const last = f.timeline[f.timeline.length - 1];
      expect(last.event).toBe('lost');
      expect(last.label).toMatch(/Last seen/);
      expect(f.timeline.filter((s) => s.event === 'lost')).toHaveLength(1);
      const total = f.timeline.reduce((s, x) => s + x.durMs, 0);
      expect(f.arrivesAt).toBe(f.departsAt + total);
      const km = f.timeline.reduce((s, x) => s + x.kmPerMs * x.durMs, 0);
      expect(km).toBeLessThan(f.distanceKm);
    }
  });

  it('detours and stalls never change the path length', () => {
    for (const f of run(ROUTES[1].a, ROUTES[1].b, 'chaotic', 400, 'det').filter((x) => x.outcome === 'delivered')) {
      for (const s of f.timeline) if (s.state !== 'flying') expect(s.kmPerMs).toBe(0);
      const km = f.timeline.reduce((s, x) => s + x.kmPerMs * x.durMs, 0);
      expect(Math.abs(km - f.distanceKm)).toBeLessThan(1e-6);
    }
  });

  it('lazy stalls more than loyal', () => {
    const [r] = [ROUTES[2]];
    const lazy = run(r.a, r.b, 'lazy', 1500, 's');
    const loyal = run(r.a, r.b, 'loyal', 1500, 's');
    const stalls = (fs: typeof lazy) => count(fs, 'greggs') + count(fs, 'bread');
    expect(stalls(lazy)).toBeGreaterThan(stalls(loyal) * 2.5);
  });

  it('chaotic has more events than loyal', () => {
    const r = ROUTES[2];
    const evs = (fs: ReturnType<typeof run>) => fs.reduce((s, f) => s + f.timeline.filter((x) => x.event).length, 0);
    expect(evs(run(r.a, r.b, 'chaotic', 1500, 'c'))).toBeGreaterThan(evs(run(r.a, r.b, 'loyal', 1500, 'c')) * 1.5);
  });

  it('showoff has more rival events than loyal', () => {
    const r = ROUTES[2];
    const show = count(run(r.a, r.b, 'showoff', 1500, 'r'), 'rival');
    const loyal = count(run(r.a, r.b, 'loyal', 1500, 'r'), 'rival');
    expect(show).toBeGreaterThan(loyal * 2);
  });
});
