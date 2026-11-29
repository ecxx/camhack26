import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import towns from '../../../fixtures/towns.json';
import { buildFlight, isMarried, type Flight, type Town } from '../../engine';
import { CAMBRIDGE, EDINBURGH, T0, pigeon } from '../../engine/__tests__/helpers';
import {
  FORCE_EVENT_KEY,
  consumeForcedEvent,
  readForcedEvent,
  subscribeForcedEvent,
  writeForcedEvent,
} from '../forceEvent';
import { fakeStorage } from './fakeStorage';
import { FORCE_MARRIED_BY, FORCE_MAX_BY, directPath, huntForcedFlight, planForcedFlightImpl, weatherForPath } from '../plan';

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

async function baseInput(canMarry: boolean) {
  const weather = await weatherForPath(directPath(CAMBRIDGE, EDINBURGH));
  return {
    kind: 'delivery' as const,
    pigeon: pigeon(),
    origin: CAMBRIDGE,
    dest: EDINBURGH,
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

describe('huntForcedFlight', () => {
  it('finds a clean flight with Max early, and the id rebuilds the same flight', async () => {
    const base = await baseInput(true);
    const hunt = huntForcedFlight(base, 'max', counter('max'))!;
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
    expect(huntForcedFlight(await baseInput(false), 'married', counter('wed'))).toBeNull();
    const base = await baseInput(true);
    const hunt = huntForcedFlight(base, 'married', counter('wed'))!;
    expect(hunt.early).toBe(true);
    const f = hunt.flight;
    expect(isMarried(f)).toBe(true);
    expect(buildFlight({ ...base, id: f.id })).toEqual(f);
    const full = buildFlight({ ...base, id: f.id, canMarry: false });
    expect((f.arrivesAt - T0) / (full.arrivesAt - T0)).toBeLessThanOrEqual(FORCE_MARRIED_BY);
  });

  it('gives null when the budget finds nothing, and the best late one when none is early', async () => {
    const base = await baseInput(true);
    expect(huntForcedFlight(base, 'married', counter('none'), 3)).toBeNull();
    // Take a Max flight that is late (one id only): it is returned with early = false.
    const direct = JSON.stringify(directPath(CAMBRIDGE, EDINBURGH));
    let late: string | null = null;
    for (let i = 0; !late && i < 5000; i++) {
      const f = buildFlight({ ...base, id: `late-${i}` });
      const at = startOf(f, 'max');
      if (at != null && JSON.stringify(f.path) === direct && at / (f.arrivesAt - T0) > FORCE_MAX_BY) late = f.id;
    }
    const hunt = huntForcedFlight(base, 'max', () => late!, 1)!;
    expect(hunt).toMatchObject({ early: false, tries: 1 });
    expect(hunt.flight.id).toBe(late);
  });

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
    off();
    localStorage.setItem(FORCE_EVENT_KEY, 'nonsense');
    expect(readForcedEvent()).toBeNull();
  });

  it('is none without storage', () => {
    vi.unstubAllGlobals();
    expect(readForcedEvent()).toBeNull();
    expect(() => writeForcedEvent('max')).not.toThrow();
  });
});
