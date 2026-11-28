import { makeRng } from './rng';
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
  /** Airspeed multiplier in rain (precipitation >= 2 mm/h). */
  rainSpeed: number;
  /** Precipitation (mm/h) at which the pigeon stops for an hour. 8 = only a storm grounds it. */
  stormMm: number;
  /** Multiplies probability of hawk events (scares and losses). */
  hawkMult: number;
  /** Per-bucket probability of a wrong turn (own RNG stream 'wrongturn'). 0 = never. */
  wrongTurnP: number;
}

const BASE: PersonalityMods = {
  speed: 1,
  stallMult: 1,
  rivalMult: 1,
  scenicProb: 0.3,
  returnSpeed: 1,
  eventMult: 1,
  rainSpeed: 0.6,
  stormMm: 8,
  hawkMult: 1,
  wrongTurnP: 0,
};

export const PERSONALITIES: Record<Personality, PersonalityMods> = {
  lazy: { ...BASE, speed: 0.9, stallMult: 2 },
  showoff: { ...BASE, rivalMult: 3, scenicProb: 0.6 },
  loyal: { ...BASE, stallMult: 0.5, returnSpeed: 1.15 },
  chaotic: { ...BASE, eventMult: 1.8 },
  fussy: { ...BASE, rainSpeed: 0.4, stormMm: 4, hawkMult: 0.3 },
  disorganised: { ...BASE, speed: 1.05, wrongTurnP: 0.05 },
};

export const HOUR_MS = 3_600_000;

/** 0 = fed, 1 = starving. Fully fed for 12h, then ramps over 24h. */
export function hungry(nowMs: number, fedAtMs: number): number {
  return Math.min(Math.max((nowMs - fedAtMs - 12 * HOUR_MS) / (24 * HOUR_MS), 0), 1);
}

export function hungerSpeedMult(nowMs: number, fedAtMs: number): number {
  return 1 - 0.25 * hungry(nowMs, fedAtMs);
}

export const ALL_PERSONALITIES: readonly Personality[] = ['lazy', 'showoff', 'loyal', 'chaotic', 'fussy', 'disorganised'];

/** Chance that a hatched chick has the personality of its parent (TECH 8.6). */
export const EGG_INHERIT_PROB = 0.8;

/** Pure. The personality of a wild pigeon, from its lure id. Own RNG stream 'personality'. */
export function wildPersonality(lureId: string): Personality {
  return makeRng(lureId, 'personality').pick(ALL_PERSONALITIES);
}

/** Pure. The personality of a chick: the parent's with probability 0.8, else a random one. Stream 'hatch'. */
export function hatchPersonality(eggId: string, parentPersonality: Personality): Personality {
  const rng = makeRng(eggId, 'hatch');
  const inherit = rng.chance(EGG_INHERIT_PROB);
  const other = rng.pick(ALL_PERSONALITIES);
  return inherit ? parentPersonality : other;
}
