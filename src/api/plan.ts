// U1 planning functions (pure engine + weather). contract.ts delegates to this file.
// Only TYPE imports from './contract' here, so there is no runtime import cycle.

import towns from '../../fixtures/towns.json';
import { realNow } from '../clock';
import {
  buildFlight,
  detectSwap,
  effectiveEnd,
  haversineKm,
  indexPath,
  isMarried,
  jetlagUntil,
  offsetHoursBetween,
  makeRng,
  pointAtBearing,
  reversePath,
  slicePath,
  solveCatch,
  wildPersonality,
  type Flight,
  type LngLat,
  type Swap,
  type Town,
  type WeatherPoint,
  wasIntercepted,
} from '../engine';
import { fetchWeather, loadFixture, samplePoints } from './openMeteo';
import type {
  FlightRec,
  FlightRow,
  FlightSwapRow,
  PigeonStatus,
  PlanDeliveryInput,
  PlanInterceptInput,
  PlanReturnInput,
  PlanWildInput,
} from './contract';

const TOWNS = towns as Town[];

/** Routes of the recorded fixtures in fixtures/open-meteo/ (homes of the demo users: [lng, lat]). */
const CAM: LngLat = [0.1218, 52.2053];
const EDI: LngLat = [-3.1883, 55.9533];
const BRI: LngLat = [-2.5879, 51.4545];
const NYC: LngLat = [-74.006, 40.7128];
export const FIXTURE_ROUTES: readonly { name: string; a: LngLat; b: LngLat }[] = [
  { name: 'cambridge-edinburgh', a: CAM, b: EDI },
  { name: 'cambridge-bristol', a: CAM, b: BRI },
  { name: 'bristol-edinburgh', a: BRI, b: EDI },
  { name: 'new-york-cambridge', a: NYC, b: CAM },
];

/**
 * The recorded fixture whose route is nearest to the path. Compares origin and destination, in either
 * direction (wind is looked up by position, so a reversed route is fine). Ties go to the first fixture.
 */
export function nearestFixture(path: readonly LngLat[]): string {
  const o = path[0];
  const d = path[path.length - 1];
  let best = FIXTURE_ROUTES[0].name;
  let bestKm = Infinity;
  for (const r of FIXTURE_ROUTES) {
    const fwd = haversineKm(o, r.a) + haversineKm(d, r.b);
    const rev = haversineKm(o, r.b) + haversineKm(d, r.a);
    const km = Math.min(fwd, rev);
    if (km < bestKm) {
      bestKm = km;
      best = r.name;
    }
  }
  return best;
}

/** Weather for a path. Never throws: API -> nearest recorded fixture -> no weather (calm). */
export async function weatherForPath(path: LngLat[]): Promise<WeatherPoint[]> {
  if (path.length < 2) return [];
  const pts = samplePoints(path, 5);
  const fixture = nearestFixture(path);
  try {
    return await fetchWeather(pts, { fixture });
  } catch {
    try {
      return await loadFixture(fixture, pts);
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
    canMarry: input.canMarry,
    upgrades: input.upgrades,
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
    jetLagged: input.jetLagged,
    upgrades: input.upgrades,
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
    jetLagged: input.jetLagged,
    upgrades: input.upgrades,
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
  const end = pigeonEnd(latest, flights);
  const running = nowMs < end;
  // Married and retired: the flight ended at the marriage, not at an interceptor (TECH 7).
  if (latest.kind === 'delivery' && isMarried(latest) && !running && end >= latest.arrivesAt) return 'retired';
  switch (latest.kind) {
    case 'return':
      return running ? 'returning' : 'home';
    case 'wild':
      return running ? 'incoming' : 'home';
    default:
      return running ? 'outbound' : 'waiting';
  }
}

/** Pure. See isPigeonJetLagged in contract.ts. */
export function isPigeonJetLaggedImpl(
  pigeonId: string,
  recs: readonly FlightRec[],
  tzByUser: Readonly<Record<string, string>>,
  departsAt: number,
): boolean {
  const children = recs.map((r) => r.flight);
  let last: FlightRec | null = null;
  for (const r of recs) {
    const f = r.flight;
    if (f.kind !== 'delivery' || f.pigeonId !== pigeonId || f.outcome !== 'delivered') continue;
    if (wasIntercepted(f, children) || f.arrivesAt > departsAt) continue;
    if (!last || f.arrivesAt > last.flight.arrivesAt) last = r;
  }
  if (!last) return false;
  const { fromUser, toUser } = last.meta;
  const tzA = fromUser ? tzByUser[fromUser] : undefined;
  const tzB = toUser ? tzByUser[toUser] : undefined;
  if (!tzA || !tzB) return false;
  const at = last.flight.arrivesAt;
  return departsAt < jetlagUntil(at, offsetHoursBetween(tzA, tzB, at));
}

// ---------------------------------------------------------------------------------------------
// Scroll swaps (TECH 8.9)
// ---------------------------------------------------------------------------------------------

/** The seed of the swap roll of a pair. It is the same for the pair in any order. */
export function swapSeed(idA: string, idB: string): string {
  return idA < idB ? `swap:${idA}:${idB}` : `swap:${idB}:${idA}`;
}

/**
 * Pure. Compare a new flight with the flights in the air of the same conversation. The caller passes
 * only flights of kind delivery or intercept that have no swap row yet. Returns the swap with the
 * earliest `at`, or null.
 */
export function planSwapImpl(
  newFlight: Flight,
  others: readonly Flight[],
  children: readonly Flight[],
): FlightSwapRow | null {
  if (newFlight.kind !== 'delivery' && newFlight.kind !== 'intercept') return null;
  let best: Swap | null = null;
  for (const o of others) {
    if (o.id === newFlight.id || (o.kind !== 'delivery' && o.kind !== 'intercept')) continue;
    const s = detectSwap(newFlight, o, swapSeed(newFlight.id, o.id), children, TOWNS);
    if (s && (!best || s.at < best.at)) best = s;
  }
  return best ? { flight_a: best.flightA, flight_b: best.flightB, at: best.at, near_label: best.nearLabel } : null;
}

/** Pure. The message id that a flight delivers: the other message if the swap happened before it lands. */
export function carriedMessageIdImpl(
  rec: Pick<FlightRow, 'message_id' | 'arrives_at'>,
  swap: Pick<FlightSwapRow, 'at'> | null,
  otherRec: Pick<FlightRow, 'message_id'>,
): string | null {
  return swap && swap.at < rec.arrives_at ? otherRec.message_id : rec.message_id;
}
