// Parcel tracker milestones (TECH 8.5). Pure. Never returns an entry after `now`,
// never reads arrivesAt before the flight has ended, never reveals a future loss.

import { feedWithOutcome, flightEndInfo, indexPath, kmAt, nearestTown, pathLengthKm, positionAtKm, type FeedKind, type Flight, type Town } from '../engine';
import { stripEmoji } from '../map/eventKinds';

export interface Milestone {
  atMs: number;
  label: string;
  kind: 'collected' | 'departed' | 'passing' | 'event' | 'out_for_delivery' | 'end';
  /** The engine event of an 'event' or 'end' milestone. The page shows its icon (the label has no emoji). */
  event?: FeedKind;
}

export const TOWN_GAP_KM = 20;
export const OUT_FOR_DELIVERY_KM = 10;
const SAMPLE_KM = 2;
const TOWN_RADIUS_KM = 15;

/** Virtual time at which the flight reaches `km`, or null when the timeline never gets there. */
export function timeAtKm(f: Flight, km: number): number | null {
  if (km <= 0) return f.departsAt;
  let t = f.departsAt;
  let k = 0;
  for (const s of f.timeline) {
    const segKm = s.kmPerMs * s.durMs;
    if (s.kmPerMs > 0 && k + segKm >= km) return t + (km - k) / s.kmPerMs;
    k += segKm;
    t += s.durMs;
  }
  return null;
}

export interface MilestoneInput {
  flight: Flight;
  children?: readonly Flight[];
  now: number;
  towns: readonly Town[];
  fromLabel?: string | null;
}

export function buildMilestones({ flight: f, children = [], now, towns, fromLabel }: MilestoneInput): Milestone[] {
  const out: Milestone[] = [];
  if (now < f.departsAt) return out;
  const end = flightEndInfo(f, children);
  const ended = now >= end.atMs;
  const cutoff = ended ? end.atMs : now;
  const kmNow = kmAt(f, now, ended ? end.atMs : null).km;

  out.push({ atMs: f.departsAt, label: fromLabel ? `Scroll collected from ${fromLabel}` : 'Scroll collected', kind: 'collected' });
  out.push({ atMs: f.departsAt, label: 'Took to the skies', kind: 'departed' });

  // Passing <town>: nearest town changed and at least TOWN_GAP_KM since the last town milestone.
  const idx = indexPath(f.path);
  let lastTown: string | null = null;
  let lastKm = -Infinity;
  for (let km = SAMPLE_KM; km <= kmNow; km += SAMPLE_KM) {
    const p = positionAtKm(idx, km);
    const near = nearestTown(towns, [p.lng, p.lat], TOWN_RADIUS_KM);
    if (!near || near.town.name === lastTown || km - lastKm < TOWN_GAP_KM) continue;
    const at = timeAtKm(f, km);
    if (at == null || at > cutoff) break;
    out.push({ atMs: at, label: `Spotted over ${near.town.name}`, kind: 'passing' });
    lastTown = near.town.name;
    lastKm = km;
  }

  // Out for delivery. Only when the timeline reaches the last 10 km (a flight that is lost earlier never does).
  const total = pathLengthKm(f.path);
  if (total > OUT_FOR_DELIVERY_KM * 2) {
    const at = timeAtKm(f, total - OUT_FOR_DELIVERY_KM);
    if (at != null && at <= cutoff) out.push({ atMs: at, label: 'Out for delivery, circling for the window', kind: 'out_for_delivery' });
  }

  // Timeline events and the end. feedWithOutcome only holds entries with atMs <= now.
  for (const e of feedWithOutcome(f, now, children, towns)) {
    if (!e.event || !e.label) continue;
    const isEnd = e.event === 'delivered' || e.event === 'intercepted' || e.event === 'caught' || e.event === 'lost' || e.event === 'married';
    out.push({ atMs: e.atMs, label: stripEmoji(e.label), kind: isEnd ? 'end' : 'event', event: e.event });
  }
  return out.filter((m) => m.atMs <= now).sort((a, b) => a.atMs - b.atMs);
}

export interface Eta {
  etaMs: number;
  remainingKm: number;
  speedKmh: number;
}

/**
 * Naive ETA: remaining km / current ground speed. A stalled flight uses the last flying speed. A flight
 * that starts with a stall has no last flying speed: it uses the next flying speed (not a 747 hop). The
 * ETA never adds the time of a stall or of a future event. Null when ended or unknown.
 */
export function computeEta(f: Flight, now: number, children: readonly Flight[] = []): Eta | null {
  const end = flightEndInfo(f, children);
  if (now >= end.atMs || now < f.departsAt) return null;
  const { km, segmentIndex } = kmAt(f, now);
  const remainingKm = Math.max(0, pathLengthKm(f.path) - km);
  let speed = 0;
  for (let i = segmentIndex; i >= 0 && speed <= 0; i--) speed = f.timeline[i]?.kmPerMs ?? 0;
  for (let i = segmentIndex + 1; i < f.timeline.length && speed <= 0; i++) {
    const s = f.timeline[i];
    if (s.state === 'flying' && s.event !== 'plane') speed = s.kmPerMs;
  }
  if (speed <= 0) return null;
  return { etaMs: now + remainingKm / speed, remainingKm, speedKmh: speed * 3_600_000 };
}

/** 0..1 progress along the path. */
export function progressFraction(f: Flight, now: number, children: readonly Flight[] = []): number {
  const end = flightEndInfo(f, children);
  const total = pathLengthKm(f.path);
  if (total <= 0) return 0;
  const km = kmAt(f, now, now >= end.atMs ? end.atMs : null).km;
  return Math.min(1, Math.max(0, km / total));
}
