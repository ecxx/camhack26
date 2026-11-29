// U1 planning functions (pure engine + weather). contract.ts delegates to this file.
// Only TYPE imports from './contract' here, so there is no runtime import cycle.

import towns from '../../fixtures/towns.json';
import { realNow } from '../clock';
import {
  buildFlight,
  decimate,
  detectSwap,
  effectiveEnd,
  greatCirclePath,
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
  type BuildInput,
  type Flight,
  type LngLat,
  type Segment,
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
import type { ForcedEvent } from './forceEvent';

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

/** The build input of a delivery, without path and weather. */
function deliveryBase(input: PlanDeliveryInput) {
  return {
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
}

export async function planFlightImpl(
  input: PlanDeliveryInput,
): Promise<Flight> {
  const base = deliveryBase(input);
  // First pass only yields the path (its scenic roll has its own RNG stream, so it is stable).
  const path = buildFlight(base).path;
  const weather = await weatherForPath(path);
  // Weather is sampled at REAL time: the base is realNow(), not the virtual departure.
  return buildFlight({ ...base, path, weather, weatherBaseMs: realNow() });
}

// ---------------------------------------------------------------------------------------------
// Forced events (demo only, see forceEvent.ts)
// ---------------------------------------------------------------------------------------------

/** Wall ms that one forced hunt can take. One buildFlight is about 0.03 ms (London to Oxford) to 0.07 ms (Cambridge to Edinburgh) in Node. */
export const FORCE_BUDGET_MS = 1500;
/** Upper limit of candidates per hunt, whatever the time. */
export const FORCE_MAX_TRIES = 100_000;
/** Wall ms of one slice of the hunt. After each slice the hunt yields a macrotask, so the page can paint. */
export const FORCE_SLICE_MS = 25;
/** Max must start in this first part of the flight time, or the beat comes too late under warp. */
export const FORCE_MAX_BY = 0.2;
/** A marriage or a hawk loss before this part of the flight stops the hunt at once (the preferred result). */
export const FORCE_END_EARLY_BY = 0.3;
/** A marriage or a hawk loss up to this part counts as in time ('done'). Later is 'late'. */
export const FORCE_END_BY = 0.6;
/** A forced catch at least this many virtual ms after the chaser launches stops the hunt (the race shows under warp). */
export const FORCE_CATCH_MIN_MS = 10 * 60_000;

const samePath = (a: readonly LngLat[], b: readonly LngLat[]) =>
  a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);

/** The path of a delivery that is not scenic (the same as buildFlight builds). */
export const directPath = (origin: LngLat, dest: LngLat): LngLat[] => decimate(greatCirclePath(origin, dest));

/** Virtual ms from departure to the start of the first segment with this event, or null. */
function eventStartMs(f: Flight, event: Segment['event']): number | null {
  let t = 0;
  for (const s of f.timeline) {
    if (s.event === event) return t;
    t += s.durMs;
  }
  return null;
}

/** True when the flight ended with a hawk loss (event 'lost', outcome 'lost'), not a marriage. */
export function isHawkLoss(f: Pick<Flight, 'outcome' | 'timeline'>): boolean {
  return f.outcome === 'lost' && f.timeline.at(-1)?.event === 'lost';
}

export interface HuntBudget {
  /** Upper limit of candidates. Default FORCE_MAX_TRIES. */
  maxTries?: number;
  /** Wall ms. Default FORCE_BUDGET_MS. */
  budgetMs?: number;
  /** Wall ms per slice before a yield. Default FORCE_SLICE_MS. */
  sliceMs?: number;
  /** Wall clock in ms (tests). Default performance.now. */
  clock?: () => number;
}

export interface HuntRun {
  tries: number;
  /** Wall ms. */
  ms: number;
}

const wallMs = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const yieldMacrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Call `tryOne` until it returns true (found), or the budget of tries or wall time ends. After each
 * slice of FORCE_SLICE_MS it waits for a macrotask, so a long hunt does not freeze the page.
 */
export async function runTimeBoxed(tryOne: () => boolean, budget: HuntBudget = {}): Promise<HuntRun> {
  const maxTries = budget.maxTries ?? FORCE_MAX_TRIES;
  const budgetMs = budget.budgetMs ?? FORCE_BUDGET_MS;
  const sliceMs = budget.sliceMs ?? FORCE_SLICE_MS;
  const clock = budget.clock ?? wallMs;
  const start = clock();
  let tries = 0;
  for (;;) {
    const sliceStart = clock();
    while (tries < maxTries) {
      tries++;
      if (tryOne()) return { tries, ms: clock() - start };
      // Read the clock every 64 tries only: it costs more than a short candidate check.
      if ((tries & 63) === 0 && clock() - sliceStart >= sliceMs) break;
    }
    if (tries >= maxTries || clock() - start >= budgetMs) return { tries, ms: clock() - start };
    await yieldMacrotask();
    if (clock() - start >= budgetMs) return { tries, ms: clock() - start };
  }
}

export interface ForcedHunt {
  flight: Flight;
  /** Candidates built (for the log). */
  tries: number;
  /** Wall ms of the hunt. */
  ms: number;
  /** True when the event is inside its limit (Max: FORCE_MAX_BY; marriage and hawk loss: FORCE_END_BY). */
  early: boolean;
  /** When the event happens: Max start / flight time; marriage end / time of the same flight without it; hawk loss km / path km. */
  frac: number;
}

/** How a candidate scores for the wanted event: lower rank wins, then the lower frac. Null: not a candidate. */
function scoreForced(base: Omit<BuildInput, 'id' | 'path'>, f: Flight, want: ForcedEvent, direct: LngLat[]): { rank: number; frac: number } | null {
  const total = f.arrivesAt - f.departsAt;
  if (want === 'max') {
    const at = eventStartMs(f, 'max');
    if (at == null || total <= 0) return null;
    // 0 = delivered with Max, 1 = Max and then lost or married.
    return { rank: f.outcome === 'delivered' ? 0 : 1, frac: at / total };
  }
  if (want === 'married') {
    if (!isMarried(f)) return null;
    // The events before the marriage do not depend on canMarry, so this is the flight without it.
    const full = buildFlight({ ...base, id: f.id, path: direct, canMarry: false });
    return { rank: 0, frac: total / Math.max(1, full.arrivesAt - full.departsAt) };
  }
  if (!isHawkLoss(f)) return null;
  // The hawk roll is in the main event stream, so "the same flight without the loss" does not exist.
  // The part of the path flown before the loss is the measure.
  return { rank: 0, frac: f.timeline.at(-1)!.startKm / Math.max(1e-9, f.distanceKm) };
}

/**
 * Try new flight ids until buildFlight gives the wanted event early in the flight, inside a wall time
 * budget (see runTimeBoxed). `weather` was fetched for directPath(origin, dest), so only a candidate
 * that takes that path counts (a scenic one would fly in weather sampled for another path). Thus the
 * result is exactly what planFlightImpl gives for its id with this weather: seed = id, nothing else
 * changes. The candidates are built on the direct path (faster); a winner is built again without a path
 * and is kept only when it is the same, so a scenic id never wins.
 * - max: a delivered flight with Max in the first FORCE_MAX_BY of the flight time stops the hunt.
 * - married, lost: an end before FORCE_END_EARLY_BY stops the hunt. Otherwise the earliest one found.
 * Null when no candidate has the event, or for 'married' when the input cannot marry.
 */
export async function huntForcedFlight(
  base: Omit<BuildInput, 'id' | 'path'>,
  want: ForcedEvent,
  nextId: () => string,
  budget: HuntBudget = {},
): Promise<ForcedHunt | null> {
  if (want === 'married' && !base.canMarry) return null;
  const direct = directPath(base.origin, base.dest);
  const stopBy = want === 'max' ? FORCE_MAX_BY : FORCE_END_EARLY_BY;
  const okBy = want === 'max' ? FORCE_MAX_BY : FORCE_END_BY;
  let best: { flight: Flight; rank: number; frac: number } | null = null;
  const run = await runTimeBoxed(() => {
    const id = nextId();
    const f = buildFlight({ ...base, id, path: direct });
    const s = scoreForced(base, f, want, direct);
    if (!s) return false;
    if (best && (s.rank > best.rank || (s.rank === best.rank && s.frac >= best.frac))) return false;
    // The real flight of this id: without a path, as planFlightImpl builds it. A scenic id differs.
    const real = buildFlight({ ...base, id });
    if (!samePath(real.path, direct) || real.arrivesAt !== f.arrivesAt) return false;
    best = { flight: real, ...s };
    return s.rank === 0 && s.frac <= stopBy;
  }, budget);
  const found = best as { flight: Flight; rank: number; frac: number } | null;
  if (!found) return null;
  return { flight: found.flight, tries: run.tries, ms: run.ms, early: found.rank === 0 && found.frac <= okBy, frac: found.frac };
}

/**
 * A delivery with a forced event. Fetches the weather ONCE (for the direct path) and hunts with it.
 * Null when the hunt finds nothing: the caller plans the normal way.
 */
export async function planForcedFlightImpl(
  input: PlanDeliveryInput,
  want: ForcedEvent,
  nextId: () => string,
  budget?: HuntBudget,
): Promise<ForcedHunt | null> {
  const base = deliveryBase(input);
  if (want === 'married' && !base.canMarry) return null;
  const weather = await weatherForPath(directPath(base.origin, base.dest));
  return huntForcedFlight({ ...base, weather, weatherBaseMs: realNow() }, want, nextId, budget);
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

/**
 * Pure. The chaser of an intercept, with caughtAt and catchKm when it catches the target. `weather`
 * was fetched for target.path at real time `weatherBaseMs`.
 */
export function buildInterceptFlight(input: PlanInterceptInput, weather: WeatherPoint[], weatherBaseMs: number): Flight {
  const { target } = input;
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
    weatherBaseMs,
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

export async function planInterceptFlightImpl(
  input: PlanInterceptInput,
): Promise<Flight> {
  const weather = await weatherForPath(input.target.path);
  return buildInterceptFlight(input, weather, realNow());
}

export interface CatchHunt {
  flight: Flight;
  tries: number;
  /** Wall ms of the hunt. */
  ms: number;
  /** True when the catch is at least FORCE_CATCH_MIN_MS after the launch. */
  early: boolean;
}

/**
 * Pure apart from the time box. Try chaser ids until the chaser catches the target, at least
 * FORCE_CATCH_MIN_MS after the launch if possible (else the catch with the longest race). Every
 * candidate is buildInterceptFlight with the same weather, so the result is exactly what
 * planInterceptFlightImpl gives for its id. Null when no candidate catches (the target is too far ahead).
 */
export async function huntCatchFlight(
  input: Omit<PlanInterceptInput, 'id'>,
  weather: WeatherPoint[],
  weatherBaseMs: number,
  nextId: () => string,
  budget: HuntBudget = {},
): Promise<CatchHunt | null> {
  let best: { flight: Flight; race: number } | null = null;
  const run = await runTimeBoxed(() => {
    const f = buildInterceptFlight({ ...input, id: nextId() }, weather, weatherBaseMs);
    if (f.caughtAt == null) return false;
    const race = f.caughtAt - f.departsAt;
    if (!best || race > best.race) best = { flight: f, race };
    return race >= FORCE_CATCH_MIN_MS;
  }, budget);
  const found = best as { flight: Flight; race: number } | null;
  if (!found) return null;
  return { flight: found.flight, tries: run.tries, ms: run.ms, early: found.race >= FORCE_CATCH_MIN_MS };
}

/** A chaser that catches. Fetches the weather ONCE for target.path and hunts with it. Null: plan the normal way. */
export async function planForcedInterceptImpl(
  input: Omit<PlanInterceptInput, 'id'>,
  nextId: () => string,
  budget?: HuntBudget,
): Promise<CatchHunt | null> {
  const weather = await weatherForPath(input.target.path);
  return huntCatchFlight(input, weather, realNow(), nextId, budget);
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
