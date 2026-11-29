// Shared data for the scripts: demo users, demo routes and the recorded Open-Meteo fixtures.
// Pure Node. Do not import this file from the app.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decimate, greatCirclePath, type LngLat, type Town, type WeatherPoint } from '../../src/engine';
import { samplePoints, toWeatherPoints } from '../../src/api/openMeteoParse';
import { nearestFixture } from '../../src/api/plan';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURE_DIR = resolve(ROOT, 'fixtures/open-meteo');

export const TOWNS = JSON.parse(readFileSync(resolve(ROOT, 'fixtures/towns.json'), 'utf8')) as Town[];

export interface DemoUser {
  /** Internal key for ids, routes and fixtures (for example `cam`). Never shown in the app. Do not change it. */
  key: string;
  /** Login and display name. The auth email is `<username>@pigeonpost.test` (src/api/auth.ts emailForUsername). */
  username: string;
  email: string;
  /** Earlier auth emails of the same account. The seed renames such an account in place (same user id). */
  legacyEmails: string[];
  lat: number;
  lng: number;
  /** Same format as the geocoder of the sign-up page. */
  label: string;
  tz: string;
  /** true for the 4 accounts of the stage beats (TECH.md section 10). The others are background users. */
  scripted: boolean;
}

const user = (key: string, username: string, lat: number, lng: number, label: string, tz: string, scripted: boolean): DemoUser => ({
  key,
  username,
  email: `${username}@pigeonpost.test`,
  legacyEmails: scripted ? [`${key}@pigeonpost.test`] : [],
  lat,
  lng,
  label,
  tz,
  scripted,
});

export const DEMO_USERS: DemoUser[] = [
  // The stage accounts. `cam` (harriet) is the director.
  user('cam', 'harriet', 52.2053, 0.1218, 'Cambridge, England, United Kingdom', 'Europe/London', true),
  user('edi', 'callum', 55.9533, -3.1883, 'Edinburgh, Scotland, United Kingdom', 'Europe/London', true),
  user('bri', 'jess', 51.4545, -2.5879, 'Bristol, England, United Kingdom', 'Europe/London', true),
  user('nyc', 'marcus', 40.7128, -74.006, 'New York, United States', 'America/New_York', true),
  // Background users: they make the directory and the map look lived-in.
  user('lon', 'priya', 51.5072, -0.1276, 'London, England, United Kingdom', 'Europe/London', false),
  user('oxf', 'tom', 51.752, -1.2577, 'Oxford, England, United Kingdom', 'Europe/London', false),
  user('man', 'aisha', 53.4808, -2.2426, 'Manchester, England, United Kingdom', 'Europe/London', false),
  user('yrk', 'zara', 53.96, -1.0873, 'York, England, United Kingdom', 'Europe/London', false),
  user('car', 'owen', 51.4816, -3.1791, 'Cardiff, Wales, United Kingdom', 'Europe/London', false),
  user('bto', 'freddie', 50.8225, -0.1372, 'Brighton, England, United Kingdom', 'Europe/London', false),
  user('dub', 'niamh', 53.3498, -6.2603, 'Dublin, Ireland', 'Europe/Dublin', false),
  user('ams', 'lena', 52.3676, 4.9041, 'Amsterdam, Netherlands', 'Europe/Amsterdam', false),
];

export const demoUser = (key: string): DemoUser => {
  const u = DEMO_USERS.find((x) => x.key === key);
  if (!u) throw new Error(`Unknown demo user ${key}`);
  return u;
};

/** The key of the director account (it drives the clock and uses DEMO_PASSWORD). */
export const DIRECTOR_KEY = 'cam';

/**
 * Sign-in password rule. The director (`harriet`, key `cam`) uses the secret DEMO_PASSWORD.
 * All other demo accounts use their username as the password (for example `callum` / `callum`).
 */
export const usesSharedPassword = (key: string): boolean => key === DIRECTOR_KEY;

/** Home of a demo user, by key. */
export const homeOf = (key: string): LngLat => {
  const u = demoUser(key);
  return [u.lng, u.lat];
};

export interface DemoRoute {
  /** Fixture name in fixtures/open-meteo/ (without .json). */
  id: string;
  /** Keys of the demo users. */
  a: string;
  b: string;
}

export const ROUTES: DemoRoute[] = [
  { id: 'cambridge-edinburgh', a: 'cam', b: 'edi' },
  { id: 'cambridge-bristol', a: 'cam', b: 'bri' },
  { id: 'bristol-edinburgh', a: 'bri', b: 'edi' },
  { id: 'new-york-cambridge', a: 'nyc', b: 'cam' },
];

/** The recorded route between two demo users (keys), in either direction. */
export function routeFor(userA: string, userB: string): DemoRoute {
  const r = ROUTES.find((x) => (x.a === userA && x.b === userB) || (x.a === userB && x.b === userA));
  if (!r) throw new Error(`No demo route for ${userA} <-> ${userB}`);
  return r;
}

/**
 * The fixture for a trip between two demo users (keys): the recorded route if one exists, else the
 * nearest recorded route. This is the same fallback as the app (weatherForPath -> nearestFixture).
 */
export function fixtureFor(userA: string, userB: string): string {
  const r = ROUTES.find((x) => (x.a === userA && x.b === userB) || (x.a === userB && x.b === userA));
  return r ? r.id : nearestFixture([homeOf(userA), homeOf(userB)]);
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
