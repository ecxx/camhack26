// TEMPORARY until U1 lands planReturnFlight; delete this file then (and call planReturnFlight directly).
//
// planReturnFlight is a U1 function. While it is a stub that throws 'not implemented', this wrapper
// builds the return flight locally with the engine. The result follows INTERFACE.md §7.2:
// reversed and sliced parent path, seed = parent.id + 'return', parentFlightId = parent.id.

import towns from '../../fixtures/towns.json';
import {
  buildFlight,
  greatCirclePath,
  indexPath,
  reversePath,
  slicePath,
  type Flight,
  type LngLat,
  type Town,
  type WeatherPoint,
} from '../engine';
import { planReturnFlight, type PlanReturnInput } from './contract';
import { fetchWeather, samplePoints } from './openMeteo';

let warned = false;

const isNotImplemented = (e: unknown): boolean => e instanceof Error && e.message.startsWith('not implemented:');

/** Never throws: a weather problem gives no weather (calm, dry flight). */
async function safeWeather(path: LngLat[]): Promise<WeatherPoint[]> {
  try {
    return await fetchWeather(samplePoints(path, 5), { offline: true, fixture: 'cambridge-edinburgh' });
  } catch (e) {
    console.warn('return weather fixture failed; flying without weather', e);
    return [];
  }
}

/** Build a return flight with the engine. Exported for tests. */
export async function buildReturnLocally(input: PlanReturnInput): Promise<Flight> {
  const { parent, pigeon, departsAt } = input;
  const idx = indexPath(parent.path);
  const total = idx.totalKm;
  const fromKm = Math.min(Math.max(input.fromKm ?? total, Math.min(0.5, total)), total);
  let path: LngLat[];
  if (parent.path.length < 2) path = [parent.path[0], parent.path[0]];
  else if (fromKm >= total - 1e-9) path = reversePath(parent.path);
  else path = reversePath(slicePath(idx, 0, fromKm));
  // A path of one repeated point has no length: use a minimal real path.
  if (path.length < 2 || (path[0][0] === path[path.length - 1][0] && path[0][1] === path[path.length - 1][1])) {
    const p = path[0];
    path = greatCirclePath(p, [p[0] + 0.005, p[1]], 2);
  }
  const weather = await safeWeather(path);
  return buildFlight({
    id: input.id,
    seed: `${parent.id}return`,
    kind: 'return',
    pigeon,
    origin: path[0],
    dest: path[path.length - 1],
    path,
    departsAt,
    chars: 0,
    weather,
    weatherBaseMs: weather[0]?.startMs,
    towns: towns as Town[],
    speedMult: input.limping ? 0.5 : 1,
    parentFlightId: parent.id,
  });
}

/** planReturnFlight, with the local engine build when U1 has not implemented it yet. */
export async function planReturn(input: PlanReturnInput): Promise<Flight> {
  try {
    return await planReturnFlight(input);
  } catch (e) {
    if (!isNotImplemented(e)) throw e;
    if (!warned) {
      warned = true;
      console.warn('planReturnFlight is not implemented yet (U1): building return flights locally.');
    }
    return buildReturnLocally(input);
  }
}
