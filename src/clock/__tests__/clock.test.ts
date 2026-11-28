import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyClockRow, now, realNow, resetLocalClock, setLocalMult, setSkew, skewFromServerNow } from '../clock';

afterEach(() => {
  vi.useRealTimers();
  setSkew(0);
});

describe('clock', () => {
  it('virtual time advances mult x faster than real time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    resetLocalClock();
    const t0 = now();
    setLocalMult(600);
    vi.advanceTimersByTime(1000);
    expect(now() - t0).toBe(600_000);
  });

  it('re-anchoring never moves virtual time backwards', () => {
    vi.useFakeTimers();
    vi.setSystemTime(2_000_000);
    resetLocalClock();
    setLocalMult(3600);
    vi.advanceTimersByTime(500);
    const before = now();
    setLocalMult(1);
    expect(now()).toBe(before);
  });

  it('skew sign: serverSkew = serverNow - Date.now()', () => {
    vi.useFakeTimers();
    vi.setSystemTime(5_000);
    expect(skewFromServerNow(10_000, 4_900, 5_100)).toBe(5_000);
    setSkew(5_000);
    expect(realNow()).toBe(10_000);
  });

  it('applyClockRow uses server real anchors', () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    setSkew(0);
    applyClockRow({ anchor_real: '100000', anchor_virtual: 500_000, mult: 60 });
    vi.advanceTimersByTime(2000);
    expect(now()).toBe(500_000 + 120_000);
  });
});
