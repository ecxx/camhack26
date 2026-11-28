import towns from '../../../fixtures/towns.json';
import type { FlightRec, PigeonRow, UserRow } from '../../api/contract';
import { nearestTown, positionAt, type Flight, type FlightEndInfo, type Position, type Town } from '../../engine';
import { computeEta } from '../../tracker/milestones';
import { windLine } from '../../copy/templates';
import type { IconName } from '../../ui/Icon';
import { textOfEvent } from '../../map/eventKinds';

export interface FlightView {
  rec: FlightRec;
  pos: Position;
  /** The flight ended (landed, lost, caught) at or before now. */
  over: boolean;
  end: FlightEndInfo | undefined;
  /** 0..1 */
  frac: number;
  stalled: boolean;
}

/** Position and end state of one flight. The end comes from flightEndInfos, so a caught flight stops at the catch. */
export function viewOf(rec: FlightRec, ends: ReadonlyMap<string, FlightEndInfo>, t: number): FlightView {
  const f = rec.flight;
  const end = ends.get(f.id);
  const endAt = end?.atMs ?? f.arrivesAt;
  const over = t >= endAt;
  const pos = positionAt(f, over ? endAt : t, endAt < f.arrivesAt ? endAt : null);
  const frac = f.distanceKm > 0 ? Math.max(0, Math.min(1, (over && end ? end.km : pos.km) / f.distanceKm)) : 0;
  return { rec, pos, over, end, frac, stalled: !over && (pos.state === 'stalled' || pos.state === 'detour') };
}

/**
 * Naive ETA in minutes. The same rule as the tracker and the chat (computeEta): distance left over the
 * current ground speed, so upgrades, hunger, payload and wind count. Never the true arrival. null when unknown.
 */
export function naiveEtaMin(v: FlightView, t: number, children: readonly Flight[] = []): number | null {
  if (v.over || v.pos.state === 'waiting') return null;
  const eta = computeEta(v.rec.flight, t, children);
  return eta ? Math.max(0, (eta.etaMs - t) / 60_000) : null;
}

/** Icon and text of the current stall, from the engine event. */
export function stallOf(v: FlightView): { icon: IconName; text: string; why?: string } | null {
  if (!v.stalled) return null;
  const ev = v.rec.flight.timeline[v.pos.segmentIndex]?.event;
  if (!ev) return null;
  const t = textOfEvent(ev);
  return { icon: t.icon, text: t.label, why: t.why };
}

/** The wind line of the current flying segment, or null when the timeline has no wind data. */
export function windOf(v: FlightView, pigeon: PigeonRow | undefined): string | null {
  if (v.over || v.pos.state !== 'flying') return null;
  const seg = v.rec.flight.timeline[v.pos.segmentIndex];
  if (seg?.windKmh == null) return null;
  const wind = seg.windKmh;
  const tail = seg.tailKmh ?? 0;
  const air = Math.max(pigeon?.base_speed_kmh ?? 80, 1);
  const kind = wind < 5 ? 'calm' : Math.abs(tail) < wind * 0.35 ? 'cross' : tail > 0 ? 'tail' : 'head';
  // The percent is an estimate against the base speed of the pigeon.
  return windLine(kind, wind, Math.round((tail / air) * 100));
}

const townList = towns as Town[];

/** Home town of a user, else the nearest town to a point. null when neither is known. */
export function placeOf(userId: string | null, point: [number, number], users: ReadonlyMap<string, UserRow> | undefined): string | null {
  const u = userId ? users?.get(userId) : undefined;
  if (u?.home_label) return u.home_label;
  return nearestTown(townList, point, 60)?.town.name ?? null;
}
