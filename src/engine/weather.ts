import { haversineKm } from './geo';
import { HOUR_MS } from './personality';
import type { LngLat, WeatherPoint, WeatherSample } from './types';

export const MAX_WEATHER_AHEAD_MS = 15 * 24 * HOUR_MS;
export const CALM: WeatherSample = { windKmh: 0, windDirFrom: 0, precipMm: 0 };

/**
 * Weather is sampled at REAL time: realNow + offset into the flight, never the
 * warped virtual clock (Open-Meteo only covers ~16 days ahead of real time).
 */
export function weatherTimeMs(realNowMs: number, offsetIntoFlightMs: number): number {
  return realNowMs + Math.min(offsetIntoFlightMs, MAX_WEATHER_AHEAD_MS);
}

/** Nearest sample point, hourly index clamped to the data we have. */
export function weatherAt(points: readonly WeatherPoint[], p: LngLat, realMs: number): WeatherSample {
  if (!points.length) return CALM;
  let best = points[0];
  let bestKm = Infinity;
  for (const w of points) {
    const d = haversineKm(p, [w.lng, w.lat]);
    if (d < bestKm) {
      bestKm = d;
      best = w;
    }
  }
  const last = best.windKmh.length - 1;
  if (last < 0) return CALM;
  const i = Math.min(Math.max(Math.floor((realMs - best.startMs) / HOUR_MS), 0), last);
  return { windKmh: best.windKmh[i], windDirFrom: best.windDirFrom[i], precipMm: best.precipMm[i] };
}
