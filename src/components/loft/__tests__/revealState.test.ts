import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlightRec } from '../../../api/contract';
import { droneRevealKey } from '../../../api/upgrades';
import { barsGone, droneRevealSeen, markDroneRevealSeen, prefersReducedMotion, unseenDronePigeon } from '../revealState';

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  return store;
}

const rec = (pigeonId: string, upgrades?: string[]) => ({ flight: { pigeonId, upgrades } }) as unknown as FlightRec;

describe('drone reveal helpers', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    stubStorage();
  });

  it('shows the final text at once with reduced motion', () => {
    expect(barsGone(0, true)).toBe(2);
    expect(barsGone(0, false)).toBe(0);
    expect(barsGone(1, false)).toBe(1);
    expect(barsGone(9, false)).toBe(2);
  });

  it('reads prefers-reduced-motion', () => {
    expect(prefersReducedMotion()).toBe(false);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    expect(prefersReducedMotion()).toBe(true);
  });

  it('plays one time for each pigeon', () => {
    expect(droneRevealSeen('p1')).toBe(false);
    markDroneRevealSeen('p1');
    expect(droneRevealSeen('p1')).toBe(true);
    expect(localStorage.getItem(droneRevealKey('p1'))).not.toBeNull();
    expect(droneRevealSeen('p2')).toBe(false);
  });

  it('finds the first unseen drone flight', () => {
    const recs = [rec('a', ['battery_pack']), rec('b', ['gov_drone']), rec('c', ['gov_drone'])];
    expect(unseenDronePigeon(recs)).toBe('b');
    markDroneRevealSeen('b');
    expect(unseenDronePigeon(recs)).toBe('c');
    markDroneRevealSeen('c');
    expect(unseenDronePigeon(recs)).toBeNull();
  });
});
