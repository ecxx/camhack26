// U1 planning functions (pure engine + weather). contract.ts delegates to this file.
// Only TYPE imports from './contract' here, so there is no runtime import cycle.

import towns from '../../fixtures/towns.json';
import { realNow } from '../clock';
import {
  buildFlight,
  effectiveEnd,
  indexPath,
  makeRng,
  pointAtBearing,
  reversePath,
  slicePath,
  solveCatch,
  wildPersonality,
  type Flight,
  type LngLat,
  type Town,
  type WeatherPoint,
} from '../engine';
import { fetchWeather, loadFixture, samplePoints } from './openMeteo';
import type {
  PigeonStatus,
  PlanDeliveryInput,
  PlanInterceptInput,
  PlanReturnInput,
  PlanWildInput,
} from './contract';

const TOWNS = towns as Town[];
const FIXTURE = 'cambridge-edinburgh';

/** Weather for a path. Never throws: API -> fixture -> no weather (calm). */
export async function weatherForPath(path: LngLat[]): Promise<WeatherPoint[]> {
  if (path.length < 2) return [];
  const pts = samplePoints(path, 5);
  try {
    return await fetchWeather(pts, { fixture: FIXTURE });
  } catch {
    try {
      return await loadFixture(FIXTURE, pts);
    } catch {
      return [];
    }
  }
}

export async function planFlightImpl(
  input: PlanDeliveryInput,
): Promise<Flight> {
  const base = {
    id: input.id,
    kind: 'delivery' as const,
    pigeon: input.pigeon,
    origin: input.origin,
    dest: input.dest,
    departsAt: input.departsAt,
    chars: input.chars,
    jetLagged: input.jetLagged,
    towns: TOWNS,
  };
  // First pass only yields the path (its scenic roll has its own RNG stream, so it is stable).
  const path = buildFlight(base).path;
  const weather = await weatherForPath(path);
  // Weather is sampled at REAL time: the base is realNow(), not the virtual departure.
  return buildFlight({ ...base, path, weather, weatherBaseMs: realNow() });
}

export async function planReturnFlightImpl(
  input: PlanReturnInput,
): Promise<Flight> {
  const { parent } = input;
  const idx = indexPath(parent.path);
  const path = reversePath(slicePath(idx, 0, input.fromKm ?? idx.totalKm));
  const weather = await weatherForPath(path);
  return buildFlight({
    id: input.id,
    kind: 'return',
    seed: parent.id + 'return',
    pigeon: input.pigeon,
    origin: path[0],
    dest: path[path.length - 1],
    path,
    departsAt: input.departsAt,
    chars: 0,
    weather,
    weatherBaseMs: realNow(),
    towns: TOWNS,
    speedMult: input.limping ? 0.5 : 1,
    parentFlightId: parent.id,
  });
}

export async function planInterceptFlightImpl(
  input: PlanInterceptInput,
): Promise<Flight> {
  const { target } = input;
  const weather = await weatherForPath(target.path);
  const chaser = buildFlight({
    id: input.id,
    kind: 'intercept',
    pigeon: input.pigeon,
    origin: target.path[0],
    dest: target.path[target.path.length - 1],
    path: target.path,
    departsAt: input.departsAt,
    chars: 0,
    weather,
    weatherBaseMs: realNow(),
    towns: TOWNS,
    speedMult: 1.25,
    parentFlightId: target.id,
  });
  const hit = solveCatch(target, chaser);
  if (!hit) return chaser;
  return { ...chaser, caughtAt: Math.round(hit.t), catchKm: hit.km };
}

/** Pure. Where a wild pigeon starts: 20 to 80 km from the loft, random bearing (stream 'wild'). */
export function wildStart(id: string, ownerHome: LngLat): LngLat {
  const rng = makeRng(id, 'wild');
  const km = rng.range(20, 80);
  const bearing = rng.range(0, 360);
  return pointAtBearing(ownerHome, bearing, km);
}

/**
 * Pure and synchronous. A wild flight from a random point to the loft, with events.
 * The personality comes from wildPersonality(id): U2 must use the flight id as the lure id.
 */
export function buildWildFlight(
  input: PlanWildInput,
  weather: WeatherPoint[] = [],
): Flight {
  return buildFlight({
    id: input.id,
    kind: 'wild',
    pigeon: {
      id: null,
      personality: wildPersonality(input.id),
      baseSpeedKmh: 80,
      // Fed on departure: no hunger penalty.
      fedAt: input.departsAt,
    },
    origin: wildStart(input.id, input.ownerHome),
    dest: input.ownerHome,
    departsAt: input.departsAt,
    chars: 0,
    weather,
    weatherBaseMs: realNow(),
    towns: TOWNS,
  });
}

export async function planWildFlightImpl(input: PlanWildInput): Promise<Flight> {
  const path = buildWildFlight(input).path;
  return buildWildFlight(input, await weatherForPath(path));
}

/**
 * Pure. Unsend window for a delivery flight. Uses time only: for a lost flight arrivesAt is the loss
 * time, so a future loss is not leaked. It cannot check swaps (no argument): the caller must also
 * check that `flight_swaps` has no row for this flight.
 */
export function canInterceptImpl(
  target: Flight,
  nowMs: number,
  cutoffMs: number,
): boolean {
  return target.kind === 'delivery' && nowMs < target.arrivesAt - cutoffMs;
}

/** End of a flight for its own pigeon: a caught chaser stops at its catch time too. */
function pigeonEnd(f: Flight, all: readonly Flight[]): number {
  const end = effectiveEnd(f, all);
  return f.kind === 'intercept' && f.caughtAt != null
    ? Math.min(end, f.caughtAt)
    : end;
}

export function derivePigeonStatusImpl(
  pigeonId: string,
  flights: readonly Flight[],
  nowMs: number,
): PigeonStatus {
  let latest: Flight | null = null;
  for (const f of flights) {
    if (f.pigeonId !== pigeonId || f.departsAt > nowMs) continue;
    if (!latest || f.departsAt >= latest.departsAt) latest = f;
  }
  if (!latest) return 'home';
  const running = nowMs < pigeonEnd(latest, flights);
  switch (latest.kind) {
    case 'return':
      return running ? 'returning' : 'home';
    case 'wild':
      return running ? 'incoming' : 'home';
    default:
      return running ? 'outbound' : 'waiting';
  }
}
