import { indexPath, positionAtKm } from './geo';
import type { Flight, Position, PositionState, Segment } from './types';

interface TimelineIndex {
  /** startMs[i] = ms since departure at which segment i starts. */
  startMs: number[];
  /** startKm[i] = km at the start of segment i. */
  startKm: number[];
  totalMs: number;
  totalKm: number;
}

const tlCache = new WeakMap<Segment[], TimelineIndex>();

export function indexTimeline(timeline: Segment[]): TimelineIndex {
  const hit = tlCache.get(timeline);
  if (hit) return hit;
  const startMs: number[] = [];
  const startKm: number[] = [];
  let t = 0;
  let km = 0;
  for (const s of timeline) {
    startMs.push(t);
    startKm.push(km);
    t += s.durMs;
    km += s.kmPerMs * s.durMs;
  }
  const idx = { startMs, startKm, totalMs: t, totalKm: km };
  tlCache.set(timeline, idx);
  return idx;
}

/**
 * When the flight effectively ends: the catch time of its intercept child (if
 * any caught it), else its own arrivesAt. The target's end is DERIVED from the
 * child; flights are insert-only.
 */
export function effectiveEnd(f: Flight, children: readonly Flight[] = []): number {
  let end = f.arrivesAt;
  for (const c of children) {
    if (c.kind === 'intercept' && c.parentFlightId === f.id && c.caughtAt != null && c.caughtAt < end) end = c.caughtAt;
  }
  return end;
}

export function wasIntercepted(f: Flight, children: readonly Flight[] = []): boolean {
  return effectiveEnd(f, children) < f.arrivesAt;
}

export interface KmAt {
  km: number;
  state: PositionState;
  segmentIndex: number;
}

/** Km along the path at virtual time `now`. `endedAt` is the intercept time, if any. */
export function kmAt(f: Flight, now: number, endedAt: number | null = null): KmAt {
  const idx = indexTimeline(f.timeline);
  const last = Math.max(f.timeline.length - 1, 0);
  if (now < f.departsAt) return { km: 0, state: 'waiting', segmentIndex: 0 };

  const cutoff = endedAt != null && endedAt < f.arrivesAt ? endedAt : null;
  const t = Math.min(now, cutoff ?? Infinity) - f.departsAt;

  if (t >= idx.totalMs) {
    const state: PositionState = f.outcome === 'lost' ? 'lost' : 'arrived';
    return { km: idx.totalKm, state, segmentIndex: last };
  }
  // binary search for the last segment starting at or before t
  let lo = 0;
  let hi = f.timeline.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (idx.startMs[m] <= t) lo = m;
    else hi = m - 1;
  }
  const s = f.timeline[lo];
  const km = idx.startKm[lo] + s.kmPerMs * (t - idx.startMs[lo]);
  if (cutoff != null && now >= cutoff) return { km, state: 'intercepted', segmentIndex: lo };
  return { km, state: s.state, segmentIndex: lo };
}

export function positionAt(f: Flight, now: number, endedAt: number | null = null): Position {
  const k = kmAt(f, now, endedAt);
  const p = positionAtKm(indexPath(f.path), k.km);
  return { ...k, lng: p.lng, lat: p.lat, bearing: p.bearing, label: f.timeline[k.segmentIndex]?.label };
}

/** Absolute virtual times at which the flight's km(t) slope changes (including start and end). */
export function breakpoints(f: Flight): number[] {
  const idx = indexTimeline(f.timeline);
  return [...idx.startMs.map((m) => f.departsAt + m), f.departsAt + idx.totalMs];
}

/** Timeline entries that have started by `now`. Never render future entries. */
export function feedAt(f: Flight, now: number): { atMs: number; segment: Segment }[] {
  const idx = indexTimeline(f.timeline);
  const out: { atMs: number; segment: Segment }[] = [];
  f.timeline.forEach((segment, i) => {
    const at = f.departsAt + idx.startMs[i];
    if (segment.label && at <= now) out.push({ atMs: at, segment });
  });
  return out;
}
