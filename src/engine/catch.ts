import { breakpoints, kmAt } from './position';
import type { Flight } from './types';

export interface CatchResult {
  /** Virtual ms of the catch. */
  t: number;
  km: number;
}

/**
 * Exact catch time of `target` by `chaser` (same path, so km is comparable).
 * Both km(t) are piecewise linear, so on each interval between the merged
 * breakpoints the gap d(t) = chaserKm - targetKm is linear and we solve it
 * directly. Returns null if the chaser never catches it while it is airborne
 * (target arrived/lost first, or the chaser was lost / landed first).
 *
 * The caller runs this once and stores `caughtAt`/`catchKm` on the intercept
 * flight, so cross-client float differences never matter.
 */
export function solveCatch(target: Flight, chaser: Flight): CatchResult | null {
  const t0 = chaser.departsAt;
  const tEnd = Math.min(target.arrivesAt, chaser.arrivesAt);
  // Target already gone (arrived or lost) before the chaser left: nothing to catch.
  if (t0 >= target.arrivesAt) return null;
  if (t0 >= tEnd) return null;

  const gap = (t: number) => kmAt(chaser, t).km - kmAt(target, t).km;

  const times = [...breakpoints(target), ...breakpoints(chaser)]
    .filter((t) => t > t0 && t < tEnd)
    .sort((a, b) => a - b);
  times.unshift(t0);
  times.push(tEnd);

  let da = gap(times[0]);
  if (da >= 0) return { t: t0, km: kmAt(target, t0).km };
  for (let i = 1; i < times.length; i++) {
    const a = times[i - 1];
    const b = times[i];
    if (b === a) continue;
    // At the very end the target has arrived: gap there is not a catch while airborne.
    const db = gap(b);
    if (db >= 0) {
      const t = a + ((b - a) * -da) / (db - da);
      if (t >= target.arrivesAt) return null;
      return { t, km: kmAt(target, t).km };
    }
    da = db;
  }
  return null;
}
