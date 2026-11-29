// Build demo flights with the real engine and the recorded fixtures (no network, no database).
// Mirrors src/api/plan.ts, but reads weather from fixtures/ so the results never change.
import {
  buildFlight,
  indexPath,
  reversePath,
  slicePath,
  type Flight,
  type LngLat,
  type Personality,
  type PigeonSpec,
} from '../../src/engine';
import { TOWNS, fixtureFor, homeOf, loadWeather } from './demo';

export const HOUR = 3_600_000;
export const MIN = 60_000;

export interface DeliverySpec {
  id: string;
  seed: string;
  personality: Personality;
  pigeonId?: string | null;
  /** Keys of the demo users. */
  from: string;
  to: string;
  chars: number;
  departsAt: number;
  /** Fixture name. Default: the recorded route, else the nearest one (fixtureFor). */
  fixture?: string;
  jetLagged?: boolean;
  /** Same as the app: true when the loft of the sender has MARRIAGE_MIN_PIGEONS or more pigeons. */
  canMarry?: boolean;
  /** Virtual ms of the last feed. Default: one hour before departure (hunger 0). */
  fedAt?: number;
}

const pigeonOf = (id: string | null | undefined, personality: Personality, departsAt: number, fedAt?: number): PigeonSpec => ({
  id: id ?? null,
  personality,
  baseSpeedKmh: 80,
  // Default: fed one hour before departure, so no hunger penalty. Flight length then does not depend on departsAt.
  fedAt: fedAt ?? departsAt - HOUR,
});

export function buildDelivery(s: DeliverySpec): Flight {
  const fixture = s.fixture ?? fixtureFor(s.from, s.to);
  return buildFlight({
    id: s.id,
    seed: s.seed,
    kind: 'delivery',
    pigeon: pigeonOf(s.pigeonId, s.personality, s.departsAt, s.fedAt),
    origin: homeOf(s.from),
    dest: homeOf(s.to),
    departsAt: s.departsAt,
    chars: s.chars,
    jetLagged: s.jetLagged,
    canMarry: s.canMarry,
    weather: loadWeather(fixture, s.departsAt),
    weatherBaseMs: s.departsAt,
    towns: TOWNS,
  });
}

export interface ReturnSpec {
  id: string;
  parent: Flight;
  personality: Personality;
  pigeonId?: string | null;
  departsAt: number;
  fixture: string;
  fromKm?: number;
  limping?: boolean;
  jetLagged?: boolean;
  /** Virtual ms of the last feed. Default: one hour before departure (hunger 0). */
  fedAt?: number;
}

/** Same rules as planReturnFlightImpl in src/api/plan.ts. */
export function buildReturn(s: ReturnSpec): Flight {
  const idx = indexPath(s.parent.path);
  const path: LngLat[] = reversePath(slicePath(idx, 0, s.fromKm ?? idx.totalKm));
  return buildFlight({
    id: s.id,
    kind: 'return',
    seed: s.parent.id + 'return',
    pigeon: pigeonOf(s.pigeonId, s.personality, s.departsAt, s.fedAt),
    origin: path[0],
    dest: path[path.length - 1],
    path,
    departsAt: s.departsAt,
    chars: 0,
    weather: loadWeather(s.fixture, s.departsAt),
    weatherBaseMs: s.departsAt,
    towns: TOWNS,
    speedMult: s.limping ? 0.5 : 1,
    jetLagged: s.jetLagged,
    parentFlightId: s.parent.id,
  });
}

/** Chaser on the path of `target`. Same rules as planInterceptFlightImpl (speedMult 1.25). */
export function buildChaser(target: Flight, s: { id: string; personality: Personality; pigeonId?: string | null; departsAt: number; fixture: string }): Flight {
  return buildFlight({
    id: s.id,
    kind: 'intercept',
    pigeon: pigeonOf(s.pigeonId, s.personality, s.departsAt),
    origin: target.path[0],
    dest: target.path[target.path.length - 1],
    path: target.path,
    departsAt: s.departsAt,
    chars: 0,
    weather: loadWeather(s.fixture, s.departsAt),
    weatherBaseMs: s.departsAt,
    towns: TOWNS,
    speedMult: 1.25,
    parentFlightId: target.id,
  });
}

/** Total flight time in ms. Independent of departsAt for a fed pigeon. */
export const durationMs = (f: Flight): number => f.arrivesAt - f.departsAt;

/** Start (ms after departure) and length of the timeline segments with a given event. */
export function stallsOf(f: Flight, event: string): { startMs: number; durMs: number; startKm: number; label: string }[] {
  const out: { startMs: number; durMs: number; startKm: number; label: string }[] = [];
  let t = 0;
  for (const s of f.timeline) {
    if (s.event === event && s.state === 'stalled') out.push({ startMs: t, durMs: s.durMs, startKm: s.startKm, label: s.label ?? '' });
    t += s.durMs;
  }
  return out;
}
