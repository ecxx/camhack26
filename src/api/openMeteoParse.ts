// Pure Open-Meteo helpers. No Vite or browser APIs, so scripts (tsx) can import this file.
import type { LngLat, WeatherPoint } from '../engine';

export interface OmLocation {
  latitude: number;
  longitude: number;
  hourly: { time: number[]; wind_speed_10m: number[]; wind_direction_10m: number[]; precipitation: number[] };
}

/** One location returns an object, several return a list. Normalise to a list. */
export function normalizeResponse(json: unknown): OmLocation[] {
  return (Array.isArray(json) ? json : [json]) as OmLocation[];
}

/** Convert Open-Meteo responses (timeformat=unixtime) into engine WeatherPoints at the REQUESTED coordinates. */
export function toWeatherPoints(json: unknown, coords: readonly LngLat[], rebaseTo?: number): WeatherPoint[] {
  return normalizeResponse(json).map((loc, i) => {
    const h = loc.hourly;
    return {
      lng: coords[i]?.[0] ?? loc.longitude,
      lat: coords[i]?.[1] ?? loc.latitude,
      startMs: rebaseTo ?? h.time[0] * 1000,
      windKmh: h.wind_speed_10m,
      windDirFrom: h.wind_direction_10m,
      precipMm: h.precipitation,
    };
  });
}

/** `n` evenly spaced sample coordinates along a path (inclusive of both ends). */
export function samplePoints(path: readonly LngLat[], n = 5): LngLat[] {
  return Array.from({ length: n }, (_, i) => path[Math.round((i * (path.length - 1)) / (n - 1))]);
}
