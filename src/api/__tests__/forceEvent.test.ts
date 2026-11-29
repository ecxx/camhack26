import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import towns from '../../../fixtures/towns.json';
import { buildFlight, isMarried, type Flight, type LngLat, type Town } from '../../engine';
import { CAMBRIDGE, EDINBURGH, T0, pigeon } from '../../engine/__tests__/helpers';
import {
  FORCE_CATCH_KEY,
  FORCE_CATCH_LAST_KEY,
  FORCE_EVENT_KEY,
  FORCE_EVENT_LAST_KEY,
  consumeForceCatch,
  consumeForcedEvent,
  parseForceRecord,
  readForceCatch,
  readForceRecord,
  readForcedEvent,
  subscribeForcedEvent,
  writeForceCatch,
  writeForceRecord,
  writeForcedEvent,
} from '../forceEvent';
import { lastText } from '../../components/secrets/ForceEvent';
import { fakeStorage } from './fakeStorage';
import {
  FORCE_CATCH_MIN_MS,
  FORCE_END_BY,
  FORCE_END_EARLY_BY,
  FORCE_MAX_BY,
  buildInterceptFlight,
  directPath,
  huntCatchFlight,
  huntForcedFlight,
  isHawkLoss,
  planForcedFlightImpl,
  planForcedInterceptImpl,
  runTimeBoxed,
  weatherForPath,
} from '../plan';

const LONDON: LngLat = [-0.1276, 51.5072];
const OXFORD: LngLat = [-1.2577, 51.752];

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}-${n++}`;
};

const startOf = (f: Flight, event: string) => {
  let t = 0;
  for (const s of f.timeline) {
    if (s.event === event) return t;
    t += s.durMs;
  }
  return null;
};

async function baseInput(canMarry: boolean, origin: LngLat = CAMBRIDGE, dest: LngLat = EDINBURGH) {
  const weather = await weatherForPath(directPath(origin, dest));
  return {
    kind: 'delivery' as const,
    pigeon: pigeon(),
    origin,
    dest,
    departsAt: T0,
    chars: 40,
    canMarry,
    towns: towns as Town[],
    weather,
    weatherBaseMs: T0,
  };
}

beforeEach(() => {
  // No network: the weather comes from the recorded fixture.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('runTimeBoxed', () => {
  it('stops at a hit, at the try cap, or at the wall budget, and yields between slices', async () => {
    let n = 0;
    expect(await runTimeBoxed(() => ++n === 7)).toMatchObject({ tries: 7 });
    expect((await runTimeBoxed(() => false, { maxTries: 300 })).tries).toBe(300);
    // A fake clock: each read moves 1 ms. The budget of 50 ms ends the hunt long before the cap.
    let t = 0;
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const run = await runTimeBoxed(() => false, { budgetMs: 50, sliceMs: 5, clock: () => t++, maxTries: 1e9 });
    expect(run.tries).toBeLessThan(1e9);
    expect(run.ms).toBeGreaterThanOrEqual(50);
    expect(timers).toHaveBeenCalled();
  });
});

describe('huntForcedFlight', () => {
  it('finds a clean flight with Max early, and the id rebuilds the same flight', async () => {
    const base = await baseInput(true);
    const hunt = (await huntForcedFlight(base, 'max', counter('max')))!;
    expect(hunt.early).toBe(true);
    const f = hunt.flight;
    expect(f.outcome).toBe('delivered');
    expect(f.seed).toBe(f.id);
    expect(startOf(f, 'max')! / (f.arrivesAt - f.departsAt)).toBeLessThanOrEqual(FORCE_MAX_BY);
    // The same as planFlightImpl builds for this id: its own (direct) path, same weather.
    expect(buildFlight({ ...base, id: f.id })).toEqual(f);
    expect(f.path).toEqual(directPath(CAMBRIDGE, EDINBURGH));
  });

  it('finds a marriage early only when the pigeon can marry', async () => {
    expect(await huntForcedFlight(await baseInput(false), 'married', counter('wed'))).toBeNull();
    const base = await baseInput(true);
    const hunt = (await huntForcedFlight(base, 'married', counter('wed')))!;
    expect(hunt.early).toBe(true);
    const f = hunt.flight;
    expect(isMarried(f)).toBe(true);
    expect(buildFlight({ ...base, id: f.id })).toEqual(f);
    const full = buildFlight({ ...base, id: f.id, canMarry: false });
    expect((f.arrivesAt - T0) / (full.arrivesAt - T0)).toBeLessThanOrEqual(FORCE_END_EARLY_BY);
    expect(hunt.frac).toBeCloseTo((f.arrivesAt - T0) / (full.arrivesAt - T0), 9);
  });

  it('finds a hawk loss early (event lost, outcome lost, not a marriage), and the id rebuilds it', async () => {
    for (const canMarry of [false, true]) {
      const base = await baseInput(canMarry);
      const hunt = (await huntForcedFlight(base, 'lost', counter(`hawk-${canMarry}`)))!;
      const f = hunt.flight;
      expect(isHawkLoss(f)).toBe(true);
      expect(isMarried(f)).toBe(false);
      expect(f.outcome).toBe('lost');
      expect(f.timeline.at(-1)!.event).toBe('lost');
      expect(f.timeline.at(-1)!.label).toMatch(/^Lost to a hawk/);
      // Early: the part of the path flown before the loss.
      expect(hunt.early).toBe(true);
      expect(f.timeline.at(-1)!.startKm / f.distanceKm).toBeLessThanOrEqual(FORCE_END_EARLY_BY);
      expect(buildFlight({ ...base, id: f.id })).toEqual(f);
      expect(f.path).toEqual(directPath(CAMBRIDGE, EDINBURGH));
    }
  });

  it('a scenic id never wins: the candidates are checked against the flight without a path', async () => {
    const base = await baseInput(true);
    // A showoff flies scenic 60% of the time: the winners must still be direct.
    const showoff = { ...base, pigeon: pigeon('showoff') };
    for (const want of ['max', 'married', 'lost'] as const) {
      const hunt = (await huntForcedFlight(showoff, want, counter(`scenic-${want}`)))!;
      expect(buildFlight({ ...showoff, id: hunt.flight.id })).toEqual(hunt.flight);
      expect(hunt.flight.path).toEqual(directPath(CAMBRIDGE, EDINBURGH));
    }
  });

  it('gives null when the budget finds nothing, and the best late one when none is early', async () => {
    const base = await baseInput(true);
    expect(await huntForcedFlight(base, 'married', counter('none'), { maxTries: 3 })).toBeNull();
    // Take a Max flight that is late (one id only): it is returned with early = false.
    const direct = JSON.stringify(directPath(CAMBRIDGE, EDINBURGH));
    let late: string | null = null;
    for (let i = 0; !late && i < 5000; i++) {
      const f = buildFlight({ ...base, id: `late-${i}` });
      const at = startOf(f, 'max');
      if (at != null && f.outcome === 'delivered' && JSON.stringify(f.path) === direct && at / (f.arrivesAt - T0) > FORCE_MAX_BY) late = f.id;
    }
    const hunt = (await huntForcedFlight(base, 'max', () => late!, { maxTries: 1 }))!;
    expect(hunt).toMatchObject({ early: false, tries: 1 });
    expect(hunt.flight.id).toBe(late);
  });

  it('a marriage later than the early limit is kept as the earliest one found', async () => {
    const base = await baseInput(true);
    // Collect married direct ids with their frac, then hunt over a list with no early one.
    const direct = JSON.stringify(directPath(CAMBRIDGE, EDINBURGH));
    const wed: { id: string; frac: number }[] = [];
    for (let i = 0; wed.length < 3 && i < 200_000; i++) {
      const f = buildFlight({ ...base, id: `w-${i}` });
      if (!isMarried(f) || JSON.stringify(f.path) !== direct) continue;
      const full = buildFlight({ ...base, id: f.id, canMarry: false });
      const frac = (f.arrivesAt - T0) / (full.arrivesAt - T0);
      if (frac > FORCE_END_EARLY_BY) wed.push({ id: f.id, frac });
    }
    expect(wed.length).toBe(3);
    const ids = wed.map((w) => w.id);
    let k = 0;
    const hunt = (await huntForcedFlight(base, 'married', () => ids[k++ % ids.length], { maxTries: 3 }))!;
    const best = wed.reduce((a, b) => (b.frac < a.frac ? b : a));
    expect(hunt.flight.id).toBe(best.id);
    expect(hunt.early).toBe(best.frac <= FORCE_END_BY);
  });

  it('time-boxed: a short route (London to Oxford) finds an early marriage and hawk loss in every run', async () => {
    const base = await baseInput(true, LONDON, OXFORD);
    const runs = 10;
    let found = 0;
    for (let r = 0; r < runs; r++) {
      for (const want of ['married', 'lost'] as const) {
        const hunt = await huntForcedFlight(base, want, counter(`short-${want}-${r}`));
        expect(hunt).not.toBeNull();
        if (hunt!.frac <= FORCE_END_BY) found++;
        expect(buildFlight({ ...base, id: hunt!.flight.id })).toEqual(hunt!.flight);
      }
    }
    expect(found).toBe(runs * 2);
  }, 60_000);

  it('planForcedFlightImpl fetches the weather once and never for a loft that cannot marry', async () => {
    const fetchMock = vi.mocked(fetch);
    const input = { id: 'ignored', pigeon: pigeon(), origin: CAMBRIDGE, dest: EDINBURGH, departsAt: T0, chars: 10, canMarry: false };
    expect(await planForcedFlightImpl(input, 'married', counter('a'))).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    const hunt = await planForcedFlightImpl(input, 'max', counter('b'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(hunt!.flight.id).not.toBe('ignored');
    expect(startOf(hunt!.flight, 'max')).not.toBeNull();
  });
});

describe('huntCatchFlight', () => {
  const HOUR = 3_600_000;
  async function targetAt(leadMs: number) {
    const base = await baseInput(false);
    // A clean delivery (no loss) that left `leadMs` before the chaser.
    let target: Flight | null = null;
    for (let i = 0; !target; i++) {
      const f = buildFlight({ ...base, id: `t-${i}`, departsAt: T0 - leadMs });
      if (f.outcome === 'delivered') target = f;
    }
    const weather = await weatherForPath(target.path);
    const input = { target, pigeon: { ...pigeon(), id: 'chaser' }, departsAt: T0, jetLagged: false, upgrades: [] };
    return { target, weather, input };
  }

  it('catches, with a race of at least 10 minutes, and the id rebuilds the same chaser', async () => {
    const { target, weather, input } = await targetAt(HOUR);
    const hunt = (await huntCatchFlight(input, weather, T0, counter('c')))!;
    const f = hunt.flight;
    expect(hunt.early).toBe(true);
    expect(f.caughtAt).not.toBeNull();
    expect(f.caughtAt! - f.departsAt).toBeGreaterThanOrEqual(FORCE_CATCH_MIN_MS);
    expect(f.caughtAt!).toBeLessThan(target.arrivesAt);
    expect(f.seed).toBe(f.id);
    expect(f.path).toEqual(target.path);
    // Exactly what planInterceptFlightImpl builds for this id with the same weather.
    expect(buildInterceptFlight({ ...input, id: f.id }, weather, T0)).toEqual(f);
  });

  it('prefers a race of 10 minutes or more over a quick catch', async () => {
    const { weather, input } = await targetAt(HOUR);
    // Find one id that catches quickly and one with a long race.
    let quick: string | null = null;
    let long: string | null = null;
    for (let i = 0; (!quick || !long) && i < 20_000; i++) {
      const f = buildInterceptFlight({ ...input, id: `q-${i}` }, weather, T0);
      if (f.caughtAt == null) continue;
      if (f.caughtAt - f.departsAt < FORCE_CATCH_MIN_MS) quick ??= f.id;
      else long ??= f.id;
    }
    if (quick) {
      // Only the quick one: it is taken, with early = false.
      const q = (await huntCatchFlight(input, weather, T0, () => quick!, { maxTries: 5 }))!;
      expect(q).toMatchObject({ early: false });
      expect(q.flight.id).toBe(quick);
    }
    const ids = [quick, long].filter((x): x is string => !!x);
    let k = 0;
    const h = (await huntCatchFlight(input, weather, T0, () => ids[k++ % ids.length], { maxTries: 5 }))!;
    expect(h.flight.id).toBe(long);
    expect(h.early).toBe(true);
  });

  it('gives null when no chaser can catch (the target lands first)', async () => {
    const { target, weather, input } = await targetAt(0);
    // The chaser leaves a minute before the target lands.
    const late = { ...input, departsAt: target.arrivesAt - 60_000 };
    expect(await huntCatchFlight(late, weather, T0, counter('x'), { budgetMs: 100 })).toBeNull();
  });

  it('planForcedInterceptImpl fetches the weather once for the target path', async () => {
    const { input } = await targetAt(HOUR);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    const hunt = await planForcedInterceptImpl(input, counter('p'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(hunt!.flight.caughtAt).not.toBeNull();
  });
});

describe('forced event storage', () => {
  beforeEach(() => vi.stubGlobal('localStorage', fakeStorage()));

  it('reads, writes, consumes once and notifies', () => {
    const cb = vi.fn();
    const off = subscribeForcedEvent(cb);
    expect(readForcedEvent()).toBeNull();
    writeForcedEvent('max');
    expect(localStorage.getItem(FORCE_EVENT_KEY)).toBe('max');
    expect(readForcedEvent()).toBe('max');
    // A new choice is not cleared by the consume of the old one.
    writeForcedEvent('married');
    consumeForcedEvent('max');
    expect(readForcedEvent()).toBe('married');
    consumeForcedEvent('married');
    expect(readForcedEvent()).toBeNull();
    expect(cb).toHaveBeenCalledTimes(3);
    writeForcedEvent('lost');
    expect(readForcedEvent()).toBe('lost');
    off();
    localStorage.setItem(FORCE_EVENT_KEY, 'nonsense');
    expect(readForcedEvent()).toBeNull();
  });

  it('the catch toggle is a separate key', () => {
    expect(readForceCatch()).toBe(false);
    writeForceCatch(true);
    expect(localStorage.getItem(FORCE_CATCH_KEY)).toBe('1');
    writeForcedEvent('max');
    consumeForceCatch();
    expect(readForceCatch()).toBe(false);
    expect(localStorage.getItem(FORCE_CATCH_KEY)).toBeNull();
    expect(readForcedEvent()).toBe('max');
  });

  it('records the last result of a send and of an unsend', () => {
    writeForceRecord({ event: 'married', ok: false, reason: 'not_found', tries: 9000, ms: 1500 });
    writeForceRecord({ event: 'catch', ok: true, reason: 'done', tries: 3, ms: 1 });
    expect(readForceRecord(FORCE_EVENT_LAST_KEY)).toMatchObject({ event: 'married', ok: false, reason: 'not_found', tries: 9000 });
    expect(readForceRecord(FORCE_CATCH_LAST_KEY)).toMatchObject({ event: 'catch', ok: true, reason: 'done' });
    expect(typeof readForceRecord(FORCE_EVENT_LAST_KEY)!.at).toBe('number');
    expect(parseForceRecord('{')).toBeNull();
    expect(parseForceRecord(JSON.stringify({ event: 'x', ok: true, reason: 'done', at: 1 }))).toBeNull();
  });

  it('the director text says when it is still armed', () => {
    const rec = (over: object) => ({ event: 'married' as const, ok: false, reason: 'not_found' as const, at: 1, ...over });
    expect(lastText('send', null, false)).toBeNull();
    expect(lastText('send', rec({}), true)).toBe('Last send (Marriage): not found, still armed.');
    expect(lastText('send', rec({ ok: true, reason: 'done', tries: 12, ms: 3 }), false)).toBe('Last send (Marriage): done (12 tries, 3 ms).');
    expect(lastText('send', rec({ reason: 'no_slot' }), true)).toMatch(/skipped, the loft has fewer than \d pigeons, still armed\./);
    expect(lastText('unsend', { event: 'catch', ok: false, reason: 'not_found', at: 1 }, true)).toBe('Last unsend (Catch): no catch possible, still armed.');
    expect(lastText('send', rec({ event: 'lost', ok: true, reason: 'done' }), false)).toBe('Last send (Hawk loss): done.');
  });

  it('is none without storage', () => {
    vi.unstubAllGlobals();
    expect(readForcedEvent()).toBeNull();
    expect(readForceCatch()).toBe(false);
    expect(() => writeForcedEvent('max')).not.toThrow();
    expect(() => writeForceRecord({ event: 'max', ok: true, reason: 'done' })).not.toThrow();
  });
});
