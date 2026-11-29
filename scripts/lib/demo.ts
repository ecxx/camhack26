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
  /** Login, display name and password. The auth email is `<username>@pigeonpost.test` (src/api/auth.ts emailForUsername). */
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
  /** The seed balance of the account just after the seed (a seed_grants row tops it up). Unset: no grant. */
  seeds?: number;
}

const user = (
  key: string,
  username: string,
  earlier: string[],
  lat: number,
  lng: number,
  label: string,
  tz: string,
  scripted: boolean,
  seeds?: number,
): DemoUser => ({
  key,
  username,
  email: `${username}@pigeonpost.test`,
  legacyEmails: earlier.map((n) => `${n}@pigeonpost.test`),
  lat,
  lng,
  label,
  tz,
  scripted,
  seeds,
});

export const DEMO_USERS: DemoUser[] = [
  // The stage accounts. `cam` (alice) is the director.
  user('cam', 'alice', ['harriet', 'cam'], 52.2053, 0.1218, 'Cambridge, England, United Kingdom', 'Europe/London', true),
  user('edi', 'adrian', ['callum', 'edi'], 55.9533, -3.1883, 'Edinburgh, Scotland, United Kingdom', 'Europe/London', true, 1000),
  user('bri', 'eason', ['jess', 'bri'], 51.4545, -2.5879, 'Bristol, England, United Kingdom', 'Europe/London', true),
  user('nyc', 'max', ['marcus', 'nyc'], 40.7128, -74.006, 'New York, United States', 'America/New_York', true),
  // Background users: they make the directory and the map look lived-in.
  user('lon', 'agam', ['priya'], 51.5072, -0.1276, 'London, England, United Kingdom', 'Europe/London', false),
  user('oxf', 'andrew', ['tom'], 51.752, -1.2577, 'Oxford, England, United Kingdom', 'Europe/London', false),
  user('man', 'leo', ['aisha'], 53.4808, -2.2426, 'Manchester, England, United Kingdom', 'Europe/London', false),
  user('car', 'peter', ['owen'], 51.4816, -3.1791, 'Cardiff, Wales, United Kingdom', 'Europe/London', false),
  user('bto', 'samuel', ['freddie'], 50.8225, -0.1372, 'Brighton, England, United Kingdom', 'Europe/London', false),
  user('dub', 'aidan', ['niamh'], 53.3498, -6.2603, 'Dublin, Ireland', 'Europe/Dublin', false),
];

/**
 * Auth emails of earlier demo accounts that the seed no longer uses (York and Amsterdam). The seed deletes
 * their data and their accounts, so the directory shows only the accounts above.
 */
export const RETIRED_EMAILS = ['zara@pigeonpost.test', 'lena@pigeonpost.test'];

export const demoUser = (key: string): DemoUser => {
  const u = DEMO_USERS.find((x) => x.key === key);
  if (!u) throw new Error(`Unknown demo user ${key}`);
  return u;
};

/** The key of the director account (it drives the clock and uses DEMO_PASSWORD). */
export const DIRECTOR_KEY = 'cam';

/**
 * Sign-in password rule. The director (`alice`, key `cam`) uses the secret DEMO_PASSWORD (.env.seed.local).
 * All other demo accounts use their username as the password (for example `adrian` / `adrian`).
 */
export const usesDemoPassword = (u: DemoUser): boolean => u.key === DIRECTOR_KEY;
export const passwordOf = (u: DemoUser, demoPassword: string): string => (usesDemoPassword(u) ? demoPassword : u.username);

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
