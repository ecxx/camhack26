import { indexPath, placeLabel, positionAtKm } from './geo';
import { effectiveEnd, feedAt, kmAt } from './position';
import type { EventKind, Flight, FlightKind, Segment, Town } from './types';

export type FeedKind = EventKind | 'delivered' | 'intercepted' | 'caught';

export interface FeedEntry {
  /** Virtual ms. Never greater than the `now` that was used to build the feed. */
  atMs: number;
  label: string;
  event?: FeedKind;
  /** Set for entries that come from the timeline. Absent for the derived outcome entry. */
  segment?: Segment;
}

/** How a flight ends, as seen by the clients. Same rule as effectiveEnd, plus a caught interceptor. */
export type FlightEnd = 'delivered' | 'lost' | 'intercepted' | 'caught';

export interface FlightEndInfo {
  atMs: number;
  how: FlightEnd;
  /** Km along the path at the end. */
  km: number;
}

/** Virtual time, kind and place of the end of a flight. `children` = flights with parentFlightId = f.id. */
export function flightEndInfo(f: Flight, children: readonly Flight[] = []): FlightEndInfo {
  if (f.kind === 'intercept' && f.caughtAt != null && f.caughtAt < f.arrivesAt) {
    return { atMs: f.caughtAt, how: 'caught', km: kmAt(f, f.caughtAt, f.caughtAt).km };
  }
  const end = effectiveEnd(f, children);
  if (end < f.arrivesAt) return { atMs: end, how: 'intercepted', km: kmAt(f, end, end).km };
  return { atMs: f.arrivesAt, how: f.outcome === 'lost' ? 'lost' : 'delivered', km: kmAt(f, f.arrivesAt).km };
}

const DELIVERED: Record<FlightKind, string> = {
  delivery: 'Delivered',
  return: 'Home with the receipt',
  intercept: 'Delivered the urgent message',
  wild: 'Landed',
};

/**
 * Event feed of one flight at virtual time `now`, oldest first. Contains only
 * entries that started by `now` and not after the end of the flight. A derived
 * outcome entry is added once the flight has ended. A lost flight already ends
 * with its own 'lost' entry, so no second entry is added.
 */
export function feedWithOutcome(
  f: Flight,
  now: number,
  children: readonly Flight[] = [],
  towns: readonly Town[] = [],
): FeedEntry[] {
  const end = flightEndInfo(f, children);
  const out: FeedEntry[] = feedAt(f, now)
    .filter((e) => e.atMs <= end.atMs)
    .map((e) => ({ atMs: e.atMs, label: e.segment.label ?? '', event: e.segment.event, segment: e.segment }));
  if (now < end.atMs || end.how === 'lost') return out;

  const where = () => {
    const p = positionAtKm(indexPath(f.path), end.km);
    return towns.length ? ` near ${placeLabel(towns, [p.lng, p.lat]).replace(/^over /, '')}` : '';
  };
  if (end.how === 'delivered') out.push({ atMs: end.atMs, label: DELIVERED[f.kind], event: 'delivered' });
  else if (end.how === 'intercepted') {
    out.push({ atMs: end.atMs, label: `Intercepted${where()}`, event: 'intercepted' });
  } else out.push({ atMs: end.atMs, label: `Caught the target${where()}`, event: 'caught' });
  return out;
}

/**
 * Pure. Remove emoji from a label. The engine labels have no emoji now, but the flights that are
 * in the database from before still have them (design/README.md "Icons").
 */
export const stripEmoji = (s: string): string =>
  s
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
