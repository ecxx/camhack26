import towns from '../../../fixtures/towns.json';
import { nearestTown, type EventKind, type Flight, type Position, type Town } from '../../engine';
import { eventText, type EventKind as TextKind, type EventText } from '../../copy/templates';
import { formatDuration } from '../../api/derive';

/** Engine event kind -> copy template kind. */
export const TEXT_KIND: Record<EventKind, TextKind> = {
  greggs: 'distraction',
  bread: 'toddler',
  turbine: 'turbine',
  hawk: 'hawk',
  rival: 'rivals',
  rain: 'rain',
  storm: 'rain',
  lost: 'hawk',
};

/** Copy for the stop that a flight is in at `pos`, or null when the flight is moving. */
export function stallOf(flight: Flight, pos: Position): EventText | null {
  if (pos.state !== 'stalled' && pos.state !== 'detour') return null;
  const ev = flight.timeline[pos.segmentIndex]?.event;
  if (!ev) return null;
  return eventText({ kind: TEXT_KIND[ev], town: townName(pos.lng, pos.lat) ?? undefined });
}

/** Name of the nearest bundled town (within 80 km), or null over the sea. */
export function townName(lng: number, lat: number): string | null {
  return nearestTown(towns as Town[], [lng, lat])?.town.name ?? null;
}

/** "just now" or "2h 05m ago". */
export const agoText = (ms: number): string => (ms < 60_000 ? 'just now' : `${formatDuration(ms)} ago`);
