import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RETURN_WAIT_MS,
  UNSEND_CUTOFF_MS,
  canIntercept,
  derivePigeonStatus,
  planFlight,
  planInterceptFlight,
  planReturnFlight,
} from '../contract';
import {
  effectiveEnd,
  indexPath,
  haversineKm,
  type Flight,
} from '../../engine';
import {
  CAMBRIDGE,
  EDINBURGH,
  T0,
  pigeon,
} from '../../engine/__tests__/helpers';

beforeEach(() => {
  // No network: fetch fails, so the planners must fall back to the recorded fixture.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const delivery = (over: Partial<Parameters<typeof planFlight>[0]> = {}) =>
  planFlight({
    id: 'd1',
    pigeon: pigeon(),
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt: T0,
    chars: 100,
    ...over,
  });

describe('planFlight', () => {
  it('builds a delivery and is deterministic', async () => {
    const a = await delivery();
    const b = await delivery();
    expect(a.kind).toBe('delivery');
    expect(a.id).toBe('d1');
    expect(a.seed).toBe('d1');
    expect(a.parentFlightId).toBeNull();
    expect(a.timeline.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
  });

  it('does not reject when the weather fails everywhere', async () => {
    const f = await delivery({ id: 'd2' });
    expect(f.arrivesAt).toBeGreaterThan(T0);
  });
});

describe('planReturnFlight', () => {
  it('reverses the whole parent path by default', async () => {
    const parent = await delivery();
    const r = await planReturnFlight({
      id: 'r1',
      parent,
      pigeon: pigeon(),
      departsAt: parent.arrivesAt,
    });
    expect(r.kind).toBe('return');
    expect(r.parentFlightId).toBe('d1');
    expect(r.seed).toBe('d1return');
    expect(r.path[0]).toEqual(parent.path[parent.path.length - 1]);
    expect(r.path[r.path.length - 1]).toEqual(parent.path[0]);
    expect(r.distanceKm).toBeCloseTo(parent.distanceKm, 3);
    expect(RETURN_WAIT_MS).toBeGreaterThan(0);
  });

  it('starts at fromKm and ends at the parent origin', async () => {
    const parent = await delivery();
    const r = await planReturnFlight({
      id: 'r2',
      parent,
      pigeon: pigeon(),
      departsAt: T0,
      fromKm: 200,
    });
    const idx = indexPath(parent.path);
    expect(r.distanceKm).toBeCloseTo(200, 0);
    expect(r.path[r.path.length - 1]).toEqual(parent.path[0]);
    expect(idx.totalKm).toBeGreaterThan(200);
    expect(haversineKm(r.path[0], parent.path[0])).toBeGreaterThan(150);
  });

  it('is slower when limping, and is deterministic', async () => {
    const parent = await delivery();
    const base = { id: 'r3', parent, pigeon: pigeon(), departsAt: T0 };
    const fast = await planReturnFlight(base);
    const slow = await planReturnFlight({ ...base, limping: true });
    expect(slow.arrivesAt - slow.departsAt).toBeGreaterThan(
      (fast.arrivesAt - fast.departsAt) * 1.5,
    );
    expect(await planReturnFlight(base)).toEqual(fast);
  });
});

describe('planInterceptFlight', () => {
  it('catches a target that left earlier but is slow', async () => {
    const target = await delivery({ pigeon: pigeon('lazy'), id: 'slow' });
    const c = await planInterceptFlight({
      id: 'c1',
      target,
      pigeon: pigeon('showoff'),
      departsAt: T0 + 60_000,
    });
    expect(c.kind).toBe('intercept');
    expect(c.parentFlightId).toBe('slow');
    expect(c.path).toBe(target.path);
    expect(c.caughtAt).toBeGreaterThan(T0);
    expect(c.caughtAt).toBeLessThan(target.arrivesAt);
    expect(c.catchKm).toBeGreaterThan(0);
  });

  it('escapes when the chaser leaves after the target landed', async () => {
    const target = await delivery();
    const c = await planInterceptFlight({
      id: 'c2',
      target,
      pigeon: pigeon(),
      departsAt: target.arrivesAt + 1000,
    });
    expect(c.caughtAt ?? null).toBeNull();
    expect(c.catchKm ?? null).toBeNull();
  });

  it('escapes when the chaser leaves far too late', async () => {
    const target = await delivery();
    const late = T0 + (target.arrivesAt - T0) * 0.98;
    const c = await planInterceptFlight({
      id: 'c3',
      target,
      pigeon: pigeon('lazy'),
      departsAt: Math.round(late),
    });
    expect(c.caughtAt ?? null).toBeNull();
  });
});

describe('canIntercept', () => {
  const mk = (over: Partial<Flight>): Flight => ({
    ...(base as Flight),
    ...over,
  });
  const base = {
    kind: 'delivery',
    arrivesAt: 10_000_000,
    outcome: 'delivered',
  } as Partial<Flight>;

  it('is true before the cutoff and false at and after it', () => {
    const f = mk({});
    expect(canIntercept(f, f.arrivesAt - UNSEND_CUTOFF_MS - 1)).toBe(true);
    expect(canIntercept(f, f.arrivesAt - UNSEND_CUTOFF_MS)).toBe(false);
    expect(canIntercept(f, f.arrivesAt + 1)).toBe(false);
  });

  it('does not leak a future loss', () => {
    const f = mk({ outcome: 'lost' });
    expect(canIntercept(f, f.arrivesAt - UNSEND_CUTOFF_MS - 1)).toBe(true);
    expect(canIntercept(f, f.arrivesAt)).toBe(false);
  });

  it('only allows deliveries', () => {
    expect(canIntercept(mk({ kind: 'return' }), 0)).toBe(false);
    expect(canIntercept(mk({ kind: 'intercept' }), 0)).toBe(false);
  });
});

describe('derivePigeonStatus', () => {
  const mk = (
    id: string,
    kind: Flight['kind'],
    departsAt: number,
    arrivesAt: number,
    extra: Partial<Flight> = {},
  ): Flight =>
    ({
      id,
      kind,
      pigeonId: 'p1',
      departsAt,
      arrivesAt,
      outcome: 'delivered',
      ...extra,
    }) as Flight;
  const d = mk('d', 'delivery', 1000, 2000);

  it('is home with no flights, a future flight, or another pigeon', () => {
    expect(derivePigeonStatus('p1', [], 5000)).toBe('home');
    expect(derivePigeonStatus('p1', [d], 500)).toBe('home');
    expect(derivePigeonStatus('p2', [d], 1500)).toBe('home');
  });

  it('is outbound during a delivery, waiting after landing', () => {
    expect(derivePigeonStatus('p1', [d], 1500)).toBe('outbound');
    expect(derivePigeonStatus('p1', [d], 2000)).toBe('waiting');
  });

  it('is waiting after a loss, and outbound before it', () => {
    const lost = mk('l', 'delivery', 1000, 2000, { outcome: 'lost' });
    expect(derivePigeonStatus('p1', [lost], 1999)).toBe('outbound');
    expect(derivePigeonStatus('p1', [lost], 3000)).toBe('waiting');
  });

  it('is returning during a return (future return keeps waiting), home after', () => {
    const r = mk('r', 'return', 3000, 4000, { parentFlightId: 'd' });
    expect(derivePigeonStatus('p1', [d, r], 2500)).toBe('waiting');
    expect(derivePigeonStatus('p1', [d, r], 3500)).toBe('returning');
    expect(derivePigeonStatus('p1', [d, r], 4000)).toBe('home');
  });

  it('treats an intercept flight as outbound, then waiting', () => {
    const c = mk('c', 'intercept', 1200, 2500, { parentFlightId: 'x' });
    expect(derivePigeonStatus('p1', [c], 2000)).toBe('outbound');
    expect(derivePigeonStatus('p1', [c], 2500)).toBe('waiting');
  });

  it('ends a caught target at caughtAt, using a chaser of another pigeon', () => {
    const chaser = mk('c', 'intercept', 1200, 2500, {
      pigeonId: 'p2',
      parentFlightId: 'd',
      caughtAt: 1600,
      catchKm: 5,
    });
    const all = [d, chaser];
    expect(effectiveEnd(d, all)).toBe(1600);
    expect(derivePigeonStatus('p1', all, 1500)).toBe('outbound');
    expect(derivePigeonStatus('p1', all, 1600)).toBe('waiting');
    // the chaser also stops at the catch
    expect(derivePigeonStatus('p2', all, 1500)).toBe('outbound');
    expect(derivePigeonStatus('p2', all, 1600)).toBe('waiting');
  });

  it('handles an incoming wild flight passed with the pigeon id', () => {
    const w = mk('w', 'wild', 1000, 2000);
    expect(derivePigeonStatus('p1', [w], 1500)).toBe('incoming');
    expect(derivePigeonStatus('p1', [w], 2500)).toBe('home');
  });
});
