import towns from '../../../fixtures/towns.json';
import { airspeedKmh, nearestTown, type EventKind, type Flight, type Position, type Town, type UpgradeKind } from '../../engine';
import type { PigeonRow } from '../../api/contract';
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
  wrongturn: 'wrongturn',
  spoons: 'spoons',
  tree: 'tree',
  max: 'max',
  roundabout: 'roundabout',
  plane: 'plane',
  dropped: 'dropped',
  married: 'married',
  powerline: 'powerline',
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

export type ChaseOutlook = 'catch' | 'far' | 'stop';

/**
 * Pure. Can a chaser at `chaserKmh` catch a target that is `gapKm` ahead, before the target lands?
 * `targetKmh` is the speed that the target showed so far. Uses only what the map shows: no hidden event.
 * 'stop' = the chaser is not faster. 'far' = faster, but the target lands first.
 */
export function chaseOutlook(gapKm: number, remainingKm: number, targetKmh: number, chaserKmh: number): ChaseOutlook {
  if (chaserKmh <= targetKmh) return 'stop';
  const catchHours = Math.max(gapKm, 0) / (chaserKmh - targetKmh);
  const landHours = Math.max(remainingKm, 0) / Math.max(targetKmh, 1e-9);
  return catchHours < landHours ? 'catch' : 'far';
}

/** The urgency of an interceptor (planInterceptFlight). */
export const CHASE_SPEED_MULT = 1.25;

/**
 * Pure. The airspeed of `p` as a chaser that leaves at `nowMs`, with the factors that the intercept
 * flight gets: personality, hunger, upgrades and the urgency. No wind. The caller removes the
 * upgrades that the player must not see yet (the drone before its reveal).
 */
export function chaserKmh(p: PigeonRow, nowMs: number, upgrades: readonly UpgradeKind[] = []): number {
  return airspeedKmh({
    kind: 'intercept',
    pigeon: { id: p.id, personality: p.personality, baseSpeedKmh: p.base_speed_kmh, fedAt: p.fed_at },
    departsAt: nowMs,
    chars: 0,
    speedMult: CHASE_SPEED_MULT,
    upgrades,
  });
}
