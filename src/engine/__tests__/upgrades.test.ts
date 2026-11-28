import { describe, expect, it } from 'vitest';
import { buildFlight } from '../timeline';
import type { Flight, Town, WeatherPoint } from '../types';
import { combineUpgrades, normalizeUpgrades, POWERLINE_MAX_BOOST, type UpgradeKind } from '../upgrades';
import rigged from '../../../scripts/rigged-seeds.json';
import towns from '../../../fixtures/towns.json';
import { CAMBRIDGE, EDINBURGH, NYC, T0, pigeon } from './helpers';

const TOWNS = towns as Town[];
const RIG_SEED = rigged.intercept.targetSeed;

function fly(id: string, upgrades?: UpgradeKind[], over: Partial<Parameters<typeof buildFlight>[0]> = {}): Flight {
  return buildFlight({
    id,
    kind: 'delivery',
    pigeon: pigeon('lazy'),
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt: T0,
    chars: 62,
    upgrades,
    ...over,
  });
}

/** Timeline events without the power line stops. */
const otherEvents = (f: Flight) => f.timeline.filter((s) => s.event && s.event !== 'powerline').map((s) => s.event);

describe('combineUpgrades', () => {
  it('gives the neutral mods for no upgrades', () => {
    expect(combineUpgrades([])).toEqual({
      speed: 1,
      hawkMult: 1,
      greggsMult: 1,
      breadMult: 1,
      eventMult: 1,
      ignoreHunger: false,
      ignoreJetLag: false,
      ignorePayload: false,
      weatherproof: false,
      powerLines: false,
    });
  });

  it('combines the drone and the battery pack', () => {
    const m = combineUpgrades(['battery_pack', 'gov_drone']);
    expect(m).toMatchObject({
      speed: 3,
      hawkMult: 0,
      greggsMult: 0,
      breadMult: 0,
      eventMult: 0,
      ignoreHunger: true,
      ignoreJetLag: true,
      ignorePayload: true,
      weatherproof: true,
      powerLines: true,
    });
  });

  it('normalizes: sorted, unique, known kinds only', () => {
    expect(normalizeUpgrades(['gov_drone', 'wax_jacket', 'battery_pack', 'gov_drone'])).toEqual(['battery_pack', 'gov_drone']);
    expect(normalizeUpgrades(null)).toEqual([]);
  });
});

describe('buildFlight with upgrades', () => {
  it('a flight with upgrades: [] is the same as a flight with no upgrades field (rigged seed)', () => {
    const a = fly(RIG_SEED);
    const b = fly(RIG_SEED, []);
    expect(b).toEqual(a);
    expect('upgrades' in b).toBe(false);
    // The rigged Greggs stop is still there.
    expect(a.timeline.some((s) => s.event === 'greggs')).toBe(true);
  });

  it('stores the sorted upgrades on the flight', () => {
    const f = fly('up-store', ['gov_drone', 'battery_pack']);
    expect(f.upgrades).toEqual(['battery_pack', 'gov_drone']);
  });

  it('a drone flight has no Greggs or toddler events in 500 seeds, and arrives earlier', () => {
    let greggsWithout = 0;
    for (let i = 0; i < 500; i++) {
      const plain = fly(`drone-${i}`);
      const drone = fly(`drone-${i}`, ['gov_drone']);
      greggsWithout += plain.timeline.filter((s) => s.event === 'greggs').length;
      expect(drone.timeline.some((s) => s.event === 'greggs' || s.event === 'bread')).toBe(false);
      if (plain.outcome === 'delivered' && drone.outcome === 'delivered') {
        expect(drone.arrivesAt).toBeLessThan(plain.arrivesAt);
      }
    }
    // The lazy pigeon without the drone does stop at Greggs.
    expect(greggsWithout).toBeGreaterThan(50);
  });

  it('a drone flight has no random events, is never lost, and is about 3x faster (500 seeds)', () => {
    for (let i = 0; i < 500; i++) {
      const plain = fly(`drone-ev-${i}`, undefined, { pigeon: pigeon('loyal'), chars: 0 });
      const drone = fly(`drone-ev-${i}`, ['gov_drone'], { pigeon: pigeon('loyal'), chars: 0 });
      expect(drone.outcome).toBe('delivered');
      expect(drone.timeline.every((s) => s.state === 'flying' && !s.event)).toBe(true);
      // No weather and no events: pure flying time at 3x the airspeed.
      const flyingMs = plain.timeline.filter((s) => s.state === 'flying' && s.event !== 'plane').reduce((t, s) => t + s.durMs, 0);
      if (plain.outcome === 'delivered' && !plain.timeline.some((s) => s.event === 'plane' || s.event === 'rival' || s.event === 'bread')) {
        expect((drone.arrivesAt - drone.departsAt) / flyingMs).toBeCloseTo(1 / 3, 3);
      }
    }
  });

  it('the drone ignores the rain, the jet lag and the payload', () => {
    const storm: WeatherPoint[] = [{ lng: -1.5, lat: 54, startMs: T0, windKmh: [0], windDirFrom: [0], precipMm: [12] }];
    const base = { chars: 280, weather: storm, weatherBaseMs: T0, jetLagged: true };
    const wet = fly('drone-wx', ['gov_drone'], base);
    const dry = fly('drone-wx', ['gov_drone'], { chars: 0 });
    expect(wet.rainMm).toBe(0);
    expect(wet.damage).toBe(0);
    expect(wet.payloadMult).toBe(1);
    expect(wet.timeline.some((s) => s.event === 'storm' || s.event === 'rain')).toBe(false);
    expect(wet.arrivesAt).toBe(dry.arrivesAt);
    // Without the drone, the same inputs give a storm stop and a soggy scroll.
    const plain = fly('drone-wx', undefined, base);
    expect(plain.rainMm).toBeGreaterThan(0);
    expect(plain.timeline.some((s) => s.event === 'storm')).toBe(true);
  });

  it('a drone with a battery pack still stops at power lines', () => {
    let stops = 0;
    for (let i = 0; i < 50; i++) stops += fly(`drone-bp-${i}`, ['battery_pack', 'gov_drone']).timeline.filter((s) => s.event === 'powerline').length;
    expect(stops).toBeGreaterThan(20);
  });

  it('the drone ignores hunger', () => {
    const starving = pigeon('loyal', T0 - 100 * 3_600_000);
    const fed = pigeon('loyal', T0);
    const a = fly('hunger-1', ['gov_drone'], { pigeon: starving });
    const b = fly('hunger-1', ['gov_drone'], { pigeon: fed });
    expect(a.arrivesAt).toBe(b.arrivesAt);
    const c = fly('hunger-1', undefined, { pigeon: starving });
    const d = fly('hunger-1', undefined, { pigeon: fed });
    expect(c.arrivesAt).toBeGreaterThan(d.arrivesAt);
  });

  it('the battery pack never changes the other events (own RNG stream)', () => {
    for (let i = 0; i < 200; i++) {
      const plain = fly(`bp-same-${i}`);
      const bp = fly(`bp-same-${i}`, ['battery_pack']);
      expect(otherEvents(bp)).toEqual(otherEvents(plain));
    }
  });

  it('the power line rate is about 4% for each bucket over land', () => {
    // No towns: every bucket is over land. Edinburgh is about 34 buckets of 15 km.
    let stops = 0;
    let buckets = 0;
    for (let i = 0; i < 1000; i++) {
      const f = fly(`pl-rate-${i}`, ['battery_pack']);
      if (f.outcome !== 'delivered') continue;
      stops += f.timeline.filter((s) => s.event === 'powerline').length;
      buckets += Math.ceil(f.distanceKm / 15);
    }
    const rate = stops / buckets;
    expect(rate).toBeGreaterThan(0.034);
    expect(rate).toBeLessThan(0.046);
  });

  it('a power line stop lasts 5 to 10 min and has a label with no emoji', () => {
    let seen = 0;
    for (let i = 0; i < 200; i++) {
      const f = fly(`pl-dur-${i}`, ['battery_pack'], { towns: TOWNS });
      for (const s of f.timeline.filter((x) => x.event === 'powerline')) {
        seen++;
        expect(s.state).toBe('stalled');
        expect(s.durMs).toBeGreaterThanOrEqual(5 * 60_000);
        expect(s.durMs).toBeLessThanOrEqual(10 * 60_000);
        expect(s.label).toMatch(/^Recharged on a power line/);
        expect(s.label).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('there are no power line stops over the sea', () => {
    // Most of the Atlantic crossing is far from all towns.
    for (let i = 0; i < 30; i++) {
      const f = fly(`pl-sea-${i}`, ['battery_pack'], { dest: NYC, towns: TOWNS });
      const idx = f.timeline.filter((s) => s.event === 'powerline');
      for (const s of idx) {
        // Over land near the UK (the first ~800 km) or near North America (the last ~800 km).
        expect(s.startKm < 800 || s.startKm > f.distanceKm - 800).toBe(true);
      }
    }
  });

  it('the boost stops at 1.3', () => {
    // Same seed with and without the pack: the other events are the same, so the speed ratio of each
    // flying segment is the battery boost. A long all-land route (no towns) gives many stops.
    let maxRatio = 0;
    let maxStops = 0;
    for (let i = 0; i < 100; i++) {
      const plain = fly(`pl-boost-${i}`, undefined, { dest: NYC });
      const bp = fly(`pl-boost-${i}`, ['battery_pack'], { dest: NYC });
      const fa = plain.timeline.filter((s) => s.state === 'flying' && s.event !== 'plane');
      const fb = bp.timeline.filter((s) => s.state === 'flying' && s.event !== 'plane');
      const n = Math.min(fa.length, fb.length);
      // The boost of a stop applies from the next bucket (the airspeed of a bucket is set at its start).
      let applied = 0;
      let pending = 0;
      let k = 0;
      for (const s of bp.timeline) {
        if (s.event === 'powerline') pending++;
        if (s.state !== 'flying' || s.event === 'plane') continue;
        if (k >= n) break;
        const ratio = fb[k].kmPerMs / fa[k].kmPerMs;
        expect(ratio).toBeCloseTo(Math.min(1.1 ** applied, POWERLINE_MAX_BOOST), 3);
        maxRatio = Math.max(maxRatio, ratio);
        applied += pending;
        pending = 0;
        k++;
      }
      const stopsSoFar = applied + pending;
      maxStops = Math.max(maxStops, stopsSoFar);
    }
    expect(maxStops).toBeGreaterThan(3);
    expect(maxRatio).toBeCloseTo(POWERLINE_MAX_BOOST, 3);
  });
});
