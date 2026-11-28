import { haversineKm, nearestTown, seaName } from './geo';
import { makeRng } from './rng';
import { effectiveEnd, positionAt } from './position';
import type { Flight, LngLat, Town } from './types';

export interface Swap {
  flightA: string;
  flightB: string;
  /** Virtual ms of the closest approach. */
  at: number;
  /** Town name (or sea name) near the swap point, without "over". */
  nearLabel: string;
  distanceKm: number;
}

/** Two pigeons that fly closer than this can swap scrolls (TECH 8.9). */
export const SWAP_DISTANCE_KM = 3;
/** Chance of a swap for a close pair. Drawn from makeRng(seed, 'swap'). */
export const SWAP_PROBABILITY = 0.15;
/** Step of the closest-approach search, in virtual ms. */
export const SWAP_STEP_MS = 30_000;
/** Margin of the bounding box pre-filter, in degrees (more than 3 km at any latitude of the demo). */
const BBOX_MARGIN_DEG = 0.15;

function bbox(path: readonly LngLat[]): [number, number, number, number] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of path) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLng, minLat, maxLng, maxLat];
}

function bboxesNear(a: readonly LngLat[], b: readonly LngLat[]): boolean {
  const [aw, as, ae, an] = bbox(a);
  const [bw, bs, be, bn] = bbox(b);
  const m = BBOX_MARGIN_DEG;
  return aw - m <= be && bw - m <= ae && as - m <= bn && bs - m <= an;
}

/**
 * Closest approach of two flights. Pre-filter: bounding boxes and the overlap of the two time windows.
 * Then step both flights with positionAt every 30 virtual seconds. The window of each flight ends at its
 * effective end (the catch time of an interceptor that caught it, else arrivesAt).
 * `ends` can hold the effective end of each flight. Default: arrivesAt.
 * Returns null when the windows or the boxes do not overlap. Pure.
 */
export function closestApproach(
  a: Flight,
  b: Flight,
  ends: { a?: number; b?: number } = {},
): { at: number; distanceKm: number } | null {
  const endA = ends.a ?? a.arrivesAt;
  const endB = ends.b ?? b.arrivesAt;
  const from = Math.max(a.departsAt, b.departsAt);
  const to = Math.min(endA, endB);
  if (from > to) return null;
  if (!bboxesNear(a.path, b.path)) return null;
  const cutA = endA < a.arrivesAt ? endA : null;
  const cutB = endB < b.arrivesAt ? endB : null;
  let best: { at: number; distanceKm: number } | null = null;
  const sample = (t: number) => {
    const pa = positionAt(a, t, cutA);
    const pb = positionAt(b, t, cutB);
    const d = haversineKm([pa.lng, pa.lat], [pb.lng, pb.lat]);
    if (!best || d < best.distanceKm) best = { at: t, distanceKm: d };
  };
  for (let t = from; t < to; t += SWAP_STEP_MS) sample(t);
  sample(to);
  return best;
}

function nameNear(towns: readonly Town[], p: LngLat): string {
  const near = nearestTown(towns, p);
  if (near) return near.town.name;
  return towns.length ? seaName(p) : 'the middle of nowhere';
}

/**
 * A swap happens if the closest approach is below 3 km and makeRng(seed, 'swap') gives less than 0.15.
 * Skip if either flight has an interceptor in `children` (any intercept flight with parentFlightId = the
 * flight), or if either flight ends (lost or caught) at or before the closest approach.
 * Returns the canonical pair (flightA < flightB). The caller stores the result in flight_swaps and never
 * computes it again. `seed` must be the same for the same pair (see planSwap). Pure.
 */
export function detectSwap(
  a: Flight,
  b: Flight,
  seed: string,
  children: readonly Flight[] = [],
  towns: readonly Town[] = [],
): Swap | null {
  if (a.id === b.id) return null;
  const hasInterceptor = (f: Flight) => children.some((c) => c.kind === 'intercept' && c.parentFlightId === f.id);
  if (hasInterceptor(a) || hasInterceptor(b)) return null;
  const endA = effectiveEnd(a, children);
  const endB = effectiveEnd(b, children);
  const ca = closestApproach(a, b, { a: endA, b: endB });
  if (!ca || ca.distanceKm >= SWAP_DISTANCE_KM) return null;
  // A lost flight ends at arrivesAt: nothing is carried after that.
  if (ca.at >= endA || ca.at >= endB) return null;
  if (!(makeRng(seed, 'swap').next() < SWAP_PROBABILITY)) return null;
  const [first, second] = a.id < b.id ? [a, b] : [b, a];
  const p = positionAt(first, ca.at);
  return {
    flightA: first.id,
    flightB: second.id,
    at: Math.round(ca.at),
    nearLabel: nameNear(towns, [p.lng, p.lat]),
    distanceKm: ca.distanceKm,
  };
}
