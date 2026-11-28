import type { Personality } from './types';

export interface PersonalityMods {
  /** Multiplies airspeed. */
  speed: number;
  /** Multiplies probability of stall events (Greggs, bread). */
  stallMult: number;
  rivalMult: number;
  scenicProb: number;
  /** Extra airspeed multiplier on return flights. */
  returnSpeed: number;
  /** Multiplies probability of all random events. */
  eventMult: number;
}

const BASE: PersonalityMods = { speed: 1, stallMult: 1, rivalMult: 1, scenicProb: 0.3, returnSpeed: 1, eventMult: 1 };

export const PERSONALITIES: Record<Personality, PersonalityMods> = {
  lazy: { ...BASE, speed: 0.9, stallMult: 2 },
  showoff: { ...BASE, rivalMult: 3, scenicProb: 0.6 },
  loyal: { ...BASE, stallMult: 0.5, returnSpeed: 1.15 },
  chaotic: { ...BASE, eventMult: 1.8 },
};

export const HOUR_MS = 3_600_000;

/** 0 = fed, 1 = starving. Fully fed for 12h, then ramps over 24h. */
export function hungry(nowMs: number, fedAtMs: number): number {
  return Math.min(Math.max((nowMs - fedAtMs - 12 * HOUR_MS) / (24 * HOUR_MS), 0), 1);
}

export function hungerSpeedMult(nowMs: number, fedAtMs: number): number {
  return 1 - 0.25 * hungry(nowMs, fedAtMs);
}
