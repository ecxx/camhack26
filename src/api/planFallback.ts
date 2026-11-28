// TEMPORARY until U1 lands the planners; delete then.
//
// planFlight, planInterceptFlight and canIntercept are U1 functions (INTERFACE.md §7.2). While they
// are stubs that throw 'not implemented: ...', the wrappers here use a local engine build instead.
// When U1 lands them: delete this file and call the contract functions directly from messages.ts
// and unsend.ts. (The planReturnFlight fallback lives in returnFallback.ts.)

import towns from '../../fixtures/towns.json';
import { realNow } from '../clock';
import { buildFlight, greatCirclePath, solveCatch, type Flight, type LngLat, type Town, type WeatherPoint } from '../engine';
import {
  canIntercept,
  planFlight,
  planInterceptFlight,
  UNSEND_CUTOFF_MS,
  type PlanDeliveryInput,
  type PlanInterceptInput,
} from './contract';
import { fetchWeather, samplePoints } from './openMeteo';

const warned = new Set<string>();

export const isNotImplemented = (e: unknown): boolean =>
  e instanceof Error && e.message.startsWith('not implemented:');

function warnOnce(name: string): void {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(`${name} is not implemented yet (U1): using the local fallback in src/api/planFallback.ts.`);
}

/**
 * Call the contract function `realFn`. If it throws (or rejects with) an Error whose message starts
 * with 'not implemented:', warn once and return `fallbackFn(input)`. Other errors pass through.
 */
export function callPlan<I, O>(name: string, realFn: (input: I) => O, fallbackFn: (input: I) => O, input: I): O {
  let out: O;
  try {
    out = realFn(input);
  } catch (e) {
    if (!isNotImplemented(e)) throw e;
    warnOnce(name);
    return fallbackFn(input);
  }
  if (out instanceof Promise) {
    return out.catch((e: unknown) => {
      if (!isNotImplemented(e)) throw e;
      warnOnce(name);
      return fallbackFn(input);
    }) as O;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Local fallbacks (engine only, never touch the DB)
// ---------------------------------------------------------------------------------------------

/** Never throws: a fixture problem gives no weather (a calm, dry flight). */
async function safeWeather(path: readonly LngLat[]): Promise<WeatherPoint[]> {
  try {
    return await fetchWeather(samplePoints(path, 5), { offline: true, fixture: 'cambridge-edinburgh' });
  } catch (e) {
    console.warn('weather fixture failed; flying without weather', e);
    return [];
  }
}

/** Delivery flight with the engine and the recorded weather fixture. */
export async function fallbackPlanFlight(input: PlanDeliveryInput): Promise<Flight> {
  const weather = await safeWeather(greatCirclePath(input.origin, input.dest));
  return buildFlight({
    id: input.id,
    kind: 'delivery',
    pigeon: input.pigeon,
    origin: input.origin,
    dest: input.dest,
    departsAt: input.departsAt,
    chars: input.chars,
    jetLagged: input.jetLagged,
    weather,
    // The fixture is re-based to real now; the engine samples weather at real time.
    weatherBaseMs: weather[0]?.startMs ?? realNow(),
    towns: towns as Town[],
  });
}

/** Intercept flight on the path of the target, speedMult 1.25, one solveCatch. */
export async function fallbackPlanInterceptFlight(input: PlanInterceptInput): Promise<Flight> {
  const { target } = input;
  const path = target.path;
  const weather = await safeWeather(path);
  const chaser = buildFlight({
    id: input.id,
    kind: 'intercept',
    pigeon: input.pigeon,
    origin: path[0],
    dest: path[path.length - 1],
    path,
    departsAt: input.departsAt,
    chars: 0,
    weather,
    weatherBaseMs: weather[0]?.startMs ?? realNow(),
    towns: towns as Town[],
    speedMult: 1.25,
    parentFlightId: target.id,
  });
  const c = solveCatch(target, chaser);
  // floor: the stored (integer) caughtAt stays strictly before the arrival of the target.
  if (c) return { ...chaser, caughtAt: Math.floor(c.t), catchKm: c.km };
  return { ...chaser, caughtAt: null, catchKm: null };
}

/** Pure. Not landed (with the cutoff), not lost. Swaps are not known here (milestone 3). */
export function fallbackCanIntercept(target: Flight, nowMs: number): boolean {
  return target.kind === 'delivery' && target.outcome !== 'lost' && nowMs < target.arrivesAt - UNSEND_CUTOFF_MS;
}

// ---------------------------------------------------------------------------------------------
// Wrappers used by messages.ts and unsend.ts
// ---------------------------------------------------------------------------------------------

export interface Planners {
  planFlight: (input: PlanDeliveryInput) => Promise<Flight>;
  planInterceptFlight: (input: PlanInterceptInput) => Promise<Flight>;
  canIntercept: (target: Flight, nowMs: number) => boolean;
}

const defaultPlanners: Planners = {
  planFlight: (input) => callPlan('planFlight', planFlight, fallbackPlanFlight, input),
  planInterceptFlight: (input) => callPlan('planInterceptFlight', planInterceptFlight, fallbackPlanInterceptFlight, input),
  canIntercept: (target, nowMs) =>
    callPlan(
      'canIntercept',
      (a: [Flight, number]) => canIntercept(a[0], a[1]),
      (a: [Flight, number]) => fallbackCanIntercept(a[0], a[1]),
      [target, nowMs],
    ),
};

let planners: Planners = defaultPlanners;

/** The planners in use (the contract functions, with the local fallback). */
export function getPlanners(): Planners {
  return planners;
}

/** Tests only: replace some planners. Pass undefined to restore the defaults. */
export function setPlannersForTests(over: Partial<Planners> | undefined): void {
  planners = over ? { ...defaultPlanners, ...over } : defaultPlanners;
}
