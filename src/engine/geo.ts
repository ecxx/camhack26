import greatCircle from '@turf/great-circle';
import destination from '@turf/destination';
import type { LngLat, Town } from './types';

const EARTH_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function haversineKm(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing a -> b in degrees [0, 360). */
export function bearingDeg(a: LngLat, b: LngLat): number {
  const p1 = rad(a[1]);
  const p2 = rad(b[1]);
  const dl = rad(b[0] - a[0]);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Great-circle polyline. turf returns a MultiLineString across the antimeridian; flatten it. */
export function greatCirclePath(origin: LngLat, dest: LngLat, npoints = 64): LngLat[] {
  const feature = greatCircle(origin, dest, { npoints });
  const coords =
    feature.geometry.type === 'MultiLineString'
      ? (feature.geometry.coordinates as number[][][]).flat()
      : (feature.geometry.coordinates as number[][]);
  const path = coords.map((c) => [c[0], c[1]] as LngLat);
  path[0] = origin;
  path[path.length - 1] = dest;
  return path;
}

export interface ScenicWaypoint {
  /** Position along the great circle, 0 to 1 (exclusive). */
  t: number;
  /** Perpendicular offset as a fraction of the origin-destination distance (up to 0.25). */
  frac: number;
  /** +1 = right of the track, -1 = left. */
  side: 1 | -1;
}

/** The point `km` away from `origin` on the compass bearing `bearing` (degrees). */
export function pointAtBearing(origin: LngLat, bearing: number, km: number): LngLat {
  return destination(origin, km, bearing, { units: 'kilometers' }).geometry.coordinates as LngLat;
}

/**
 * Scenic route: offset waypoints perpendicular from the great circle, then a hand-written
 * quadratic Bezier per leg so the curve passes through every waypoint. The control point of a
 * leg is the mean of the two Catmull-Rom tangent handles. Hand-written because
 * turf.bezierSpline overshoots and its `resolution` is not a spacing.
 * Returns at most `legs * samplesPerLeg + 1` points (default 4 * 30 + 1 = 121).
 */
export function scenicRoute(origin: LngLat, dest: LngLat, wps: ScenicWaypoint[], samplesPerLeg = 30): LngLat[] {
  const dist = haversineKm(origin, dest);
  const base = greatCirclePath(origin, dest, 128);
  const sorted = [...wps].sort((x, y) => x.t - y.t);
  const pts: LngLat[] = [origin];
  for (const w of sorted) {
    const on = base[Math.round(w.t * (base.length - 1))];
    const perp = (bearingDeg(on, dest) + 90 * w.side + 360) % 360;
    const c = destination(on, dist * w.frac, perp, { units: 'kilometers' }).geometry.coordinates as number[];
    pts.push([c[0], c[1]]);
  }
  pts.push(dest);
  const n = pts.length;
  const tan = (i: number): LngLat => {
    const a = pts[Math.max(i - 1, 0)];
    const b = pts[Math.min(i + 1, n - 1)];
    const k = i === 0 || i === n - 1 ? 1 : 0.5;
    return [(b[0] - a[0]) * k, (b[1] - a[1]) * k];
  };
  const out: LngLat[] = [origin];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const t0 = tan(i);
    const t1 = tan(i + 1);
    const ctrl: LngLat = [
      (p0[0] + t0[0] / 2 + p1[0] - t1[0] / 2) / 2,
      (p0[1] + t0[1] / 2 + p1[1] - t1[1] / 2) / 2,
    ];
    for (let j = 1; j <= samplesPerLeg; j++) {
      const t = j / samplesPerLeg;
      const u = 1 - t;
      out.push([
        u * u * p0[0] + 2 * u * t * ctrl[0] + t * t * p1[0],
        u * u * p0[1] + 2 * u * t * ctrl[1] + t * t * p1[1],
      ]);
    }
  }
  out[out.length - 1] = dest;
  return out;
}

/** One-waypoint scenic route (detour at the midpoint). */
export function scenicPath(origin: LngLat, dest: LngLat, offsetFrac: number, side: 1 | -1, samples = 60): LngLat[] {
  return scenicRoute(origin, dest, [{ t: 0.5, frac: offsetFrac, side }], samples);
}

/** Reduce a polyline to at most `max` points (uniform index decimation, endpoints kept). */
export function decimate(path: LngLat[], max = 150): LngLat[] {
  if (path.length <= max) return path;
  const out: LngLat[] = [];
  for (let i = 0; i < max; i++) out.push(path[Math.round((i * (path.length - 1)) / (max - 1))]);
  return out;
}

export interface PathIndex {
  path: LngLat[];
  /** cumKm[i] = km from path[0] to path[i]. */
  cumKm: number[];
  totalKm: number;
}

const indexCache = new WeakMap<LngLat[], PathIndex>();

/** Cumulative-km index for a path, cached per path array. */
export function indexPath(path: LngLat[]): PathIndex {
  const hit = indexCache.get(path);
  if (hit) return hit;
  const cumKm = [0];
  for (let i = 1; i < path.length; i++) cumKm.push(cumKm[i - 1] + haversineKm(path[i - 1], path[i]));
  const idx = { path, cumKm, totalKm: cumKm[cumKm.length - 1] };
  indexCache.set(path, idx);
  return idx;
}

export function pathLengthKm(path: LngLat[]): number {
  return indexPath(path).totalKm;
}

/** Index of the segment [i, i+1] containing `km` (binary search). */
function segmentAt(cum: number[], km: number): number {
  let lo = 0;
  let hi = cum.length - 2;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (cum[m] <= km) lo = m;
    else hi = m - 1;
  }
  return lo;
}

export interface PathPoint {
  lng: number;
  lat: number;
  bearing: number;
}

/** Position `km` along the path (clamped). Linear interpolation between vertices. */
export function positionAtKm(idx: PathIndex, km: number): PathPoint {
  const { path, cumKm, totalKm } = idx;
  if (path.length < 2) return { lng: path[0][0], lat: path[0][1], bearing: 0 };
  const k = Math.min(Math.max(km, 0), totalKm);
  const i = segmentAt(cumKm, k);
  const a = path[i];
  const b = path[i + 1];
  const segLen = cumKm[i + 1] - cumKm[i];
  const f = segLen > 0 ? (k - cumKm[i]) / segLen : 0;
  return { lng: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, bearing: bearingDeg(a, b) };
}

/** Sub-polyline between two km marks (for flown/remaining rendering and return paths). */
export function slicePath(idx: PathIndex, startKm: number, endKm: number): LngLat[] {
  const { path, cumKm, totalKm } = idx;
  const s = Math.min(Math.max(startKm, 0), totalKm);
  const e = Math.min(Math.max(endKm, 0), totalKm);
  const p0 = positionAtKm(idx, s);
  const out: LngLat[] = [[p0.lng, p0.lat]];
  for (let i = 0; i < path.length; i++) if (cumKm[i] > s && cumKm[i] < e) out.push(path[i]);
  const p1 = positionAtKm(idx, e);
  out.push([p1.lng, p1.lat]);
  return out;
}

export function reversePath(path: LngLat[]): LngLat[] {
  return [...path].reverse();
}

/** "over <town>" label for a position; falls back to the sea when nothing is within `maxKm`. */
export function nearestTown(towns: readonly Town[], p: LngLat, maxKm = 80): { town: Town; km: number } | null {
  let best: Town | null = null;
  let bestKm = Infinity;
  for (const t of towns) {
    const d = haversineKm(p, [t.lng, t.lat]);
    if (d < bestKm) {
      bestKm = d;
      best = t;
    }
  }
  return best && bestKm <= maxKm ? { town: best, km: bestKm } : null;
}

/** Open water near the UK, by a rough box: east of the mainland is the North Sea, the rest the Atlantic. */
export function seaName(p: LngLat): 'the North Sea' | 'the Atlantic' {
  const [lng, lat] = p;
  if (lng >= 0.5 || (lat >= 55 && lng >= -2)) return 'the North Sea';
  return 'the Atlantic';
}

export function placeLabel(towns: readonly Town[], p: LngLat, maxKm = 80): string {
  const near = nearestTown(towns, p, maxKm);
  if (near) return `over ${near.town.name}`;
  // Only claim a sea if we know towns exist; otherwise stay vague.
  return towns.length ? `over ${seaName(p)}` : 'in the middle of nowhere';
}
