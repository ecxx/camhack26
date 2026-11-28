// Shared data for the scripts: demo users, demo routes and the recorded Open-Meteo fixtures.
// Pure Node. Do not import this file from the app.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decimate, greatCirclePath, type LngLat, type Town, type WeatherPoint } from '../../src/engine';
import { samplePoints, toWeatherPoints } from '../../src/api/openMeteoParse';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURE_DIR = resolve(ROOT, 'fixtures/open-meteo');

export const TOWNS = JSON.parse(readFileSync(resolve(ROOT, 'fixtures/towns.json'), 'utf8')) as Town[];

export interface DemoUser {
  username: string;
  email: string;
  lat: number;
  lng: number;
  label: string;
  tz: string;
}

export const DEMO_USERS: DemoUser[] = [
  { username: 'cam', email: 'cam@pigeonpost.test', lat: 52.2053, lng: 0.1218, label: 'Cambridge', tz: 'Europe/London' },
  { username: 'edi', email: 'edi@pigeonpost.test', lat: 55.9533, lng: -3.1883, label: 'Edinburgh', tz: 'Europe/London' },
  { username: 'bri', email: 'bri@pigeonpost.test', lat: 51.4545, lng: -2.5879, label: 'Bristol', tz: 'Europe/London' },
  { username: 'nyc', email: 'nyc@pigeonpost.test', lat: 40.7128, lng: -74.006, label: 'New York', tz: 'America/New_York' },
];

/**
 * Sign-in password rule. `cam` (the director: it drives the clock) uses the secret DEMO_PASSWORD.
 * All other demo accounts use their username as the password (for example `edi` / `edi`).
 */
export const usesSharedPassword = (username: string): boolean => username === 'cam';

export const homeOf = (username: string): LngLat => {
  const u = DEMO_USERS.find((x) => x.username === username);
  if (!u) throw new Error(`Unknown demo user ${username}`);
  return [u.lng, u.lat];
};

export interface DemoRoute {
  /** Fixture name in fixtures/open-meteo/ (without .json). */
  id: string;
  a: string;
  b: string;
}

export const ROUTES: DemoRoute[] = [
  { id: 'cambridge-edinburgh', a: 'cam', b: 'edi' },
  { id: 'cambridge-bristol', a: 'cam', b: 'bri' },
  { id: 'bristol-edinburgh', a: 'bri', b: 'edi' },
  { id: 'new-york-cambridge', a: 'nyc', b: 'cam' },
];

/** The route (and fixture) that serves a trip between two demo users, in either direction. */
export function routeFor(userA: string, userB: string): DemoRoute {
  const r = ROUTES.find((x) => (x.a === userA && x.b === userB) || (x.a === userB && x.b === userA));
  if (!r) throw new Error(`No demo route for ${userA} <-> ${userB}`);
  return r;
}

/** The 5 sample coordinates the app uses for this route (great circle, decimated, same as buildFlight). */
export function routeSamplePoints(r: DemoRoute): LngLat[] {
  return samplePoints(decimate(greatCirclePath(homeOf(r.a), homeOf(r.b))), 5);
}

/**
 * Weather of a recorded fixture. Hour 0 of the fixture = `baseMs`. The points keep the coordinates
 * that Open-Meteo returned, so the nearest-point lookup works for a trip in either direction.
 */
export function loadWeather(fixture: string, baseMs: number): WeatherPoint[] {
  const json: unknown = JSON.parse(readFileSync(resolve(FIXTURE_DIR, `${fixture}.json`), 'utf8'));
  return toWeatherPoints(json, [], baseMs);
}

/** Small deterministic PRNG for the scripts (so search results never change between runs). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
