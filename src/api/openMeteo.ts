import { realNow } from '../clock';
import type { LngLat, WeatherPoint } from '../engine';

const BASE = 'https://api.open-meteo.com/v1/forecast';

interface OmLocation {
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

const cache = new Map<string, Promise<WeatherPoint[]>>();

export interface WeatherOptions {
  /** Load a recorded fixture instead of calling the API (also on ?offline=1). */
  offline?: boolean;
  /** Fixture name in fixtures/open-meteo/, e.g. 'cambridge-edinburgh' or '...-rainy'. */
  fixture?: string;
}

export const isOfflineMode = () => typeof location !== 'undefined' && new URLSearchParams(location.search).get('offline') === '1';

const fixtures = import.meta.glob('../../fixtures/open-meteo/*.json', { import: 'default' }) as Record<
  string,
  () => Promise<unknown>
>;

/** Recorded fixtures are re-based so hour 0 starts at real "now" (they never go stale). */
export async function loadFixture(name: string, coords: readonly LngLat[]): Promise<WeatherPoint[]> {
  const loader = fixtures[`../../fixtures/open-meteo/${name}.json`];
  if (!loader) throw new Error(`No Open-Meteo fixture "${name}"`);
  return toWeatherPoints(await loader(), coords, realNow());
}

/**
 * Hourly wind + precipitation for several points in ONE request, cached per
 * (rounded coords, UTC day). Falls back to the fixture if the call fails.
 */
export function fetchWeather(coords: readonly LngLat[], opts: WeatherOptions = {}): Promise<WeatherPoint[]> {
  const fixture = opts.fixture ?? 'cambridge-edinburgh';
  if (opts.offline ?? isOfflineMode()) return loadFixture(fixture, coords);

  const lat = coords.map((c) => c[1].toFixed(2)).join(',');
  const lng = coords.map((c) => c[0].toFixed(2)).join(',');
  const key = `${lat}|${lng}|${Math.floor(realNow() / 86_400_000)}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const url =
    `${BASE}?latitude=${lat}&longitude=${lng}` +
    `&hourly=wind_speed_10m,wind_direction_10m,precipitation&wind_speed_unit=kmh` +
    `&timeformat=unixtime&timezone=GMT&forecast_days=3`;
  const p = fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
      return r.json();
    })
    .then((json) => toWeatherPoints(json, coords))
    .catch((err) => {
      console.warn('Open-Meteo failed, using fixture', err);
      cache.delete(key);
      return loadFixture(fixture, coords);
    });
  cache.set(key, p);
  return p;
}

/** `n` evenly spaced sample coordinates along a path (inclusive of both ends). */
export function samplePoints(path: readonly LngLat[], n = 5): LngLat[] {
  return Array.from({ length: n }, (_, i) => path[Math.round((i * (path.length - 1)) / (n - 1))]);
}
