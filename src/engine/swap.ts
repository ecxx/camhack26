import type { Flight } from './types';

export interface Swap {
  flightA: string;
  flightB: string;
  /** Virtual ms of the closest approach. */
  at: number;
  nearLabel: string;
  distanceKm: number;
}

/**
 * TODO: continuous segment-to-segment closest approach between two flights
 * (or sample at 30s), pre-filtered by bounding box and time-window overlap.
 * Only flights in the same conversation, kinds delivery/intercept.
 */
export function closestApproach(_a: Flight, _b: Flight): { at: number; distanceKm: number } | null {
  return null;
}

/**
 * TODO: if closestApproach < 3 km and rng('swap') < 0.15, return a canonical
 * swap (flightA < flightB). Skip if either flight ended before `at`, or the
 * target of an interceptor. Decision is stored in flight_swaps, never recomputed.
 */
export function detectSwap(_a: Flight, _b: Flight, _seed: string): Swap | null {
  return null;
}
