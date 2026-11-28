// Auth and profiles (owner U2). INTERFACE.md §5, TECH.md §9.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ContractError,
  type GeoPlace,
  type Live,
  type OnboardingInput,
  PASSWORD_MIN,
  type PigeonRow,
  type SessionState,
  type UserRow,
  USERNAME_PATTERN,
} from './contract';
import { createStarterFlock } from './pigeons';
import {
  getClient,
  isUniqueViolation,
  requireClient,
  setSessionProfile,
  toContractError,
  uniqueIds,
  unwrap,
  useLive,
  useSessionState,
} from './internal';

export const USERNAME_MIN = 2;
export const USERNAME_MAX = 24;

/** Current session and profile. One shared store: many callers cause one profile fetch per auth change. */
export function useSession(): SessionState {
  return useSessionState();
}

async function selectProfile(client: SupabaseClient, userId: string): Promise<UserRow | null> {
  const res = await client.from('users').select('*').eq('id', userId).maybeSingle();
  return (unwrap(res, 'load profile') as UserRow | null) ?? null;
}

/** Demo accounts (seed script) only. Resolves with the profile. Wrong password: 'forbidden'. */
export async function signInWithPassword(email: string, password: string): Promise<UserRow> {
  const client = requireClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    const status = (error as { status?: number }).status;
    const code = (error as { code?: string }).code;
    if (code === 'invalid_credentials' || status === 400 || status === 401) {
      throw new ContractError('forbidden', 'wrong email or password', { cause: error });
    }
    throw new ContractError('network', `sign-in failed: ${error.message}`, { cause: error });
  }
  const userId = data.user?.id ?? data.session?.user.id;
  if (!userId) throw new ContractError('network', 'sign-in returned no user');
  const profile = await selectProfile(client, userId);
  if (!profile) throw new ContractError('invalid', 'this account has no profile (run the seed script)');
  setSessionProfile(userId, profile);
  return profile;
}

/** Email domain of the accounts that can sign in with a password (the seed script makes them). */
export const LOGIN_EMAIL_DOMAIN = 'pigeonpost.test';

/** Pure. The auth email of a username: trimmed, lower case, `@pigeonpost.test`. */
export const emailForUsername = (username: string): string => `${username.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;

/**
 * Sign in with a username and a password (the login form). Only accounts with a password can sign in:
 * the demo accounts of the seed script. Anonymous accounts have no password.
 * 'invalid' for an empty username or password. 'forbidden' for a wrong username or password.
 */
export async function signInWithUsername(username: string, password: string): Promise<UserRow> {
  if (!username.trim() || !password) throw new ContractError('invalid', 'enter a username and a password');
  return signInWithPassword(emailForUsername(username), password);
}

/**
 * Throws 'invalid' for a username outside 2..24 characters, a username with a character outside USERNAME_PATTERN,
 * a bad home pin, or (when a password is given) a password shorter than PASSWORD_MIN.
 */
export function validateOnboarding(input: OnboardingInput & { password?: string }): void {
  const name = input.username.trim();
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) {
    throw new ContractError('invalid', `a username has ${USERNAME_MIN} to ${USERNAME_MAX} characters`);
  }
  if (!USERNAME_PATTERN.test(name)) {
    throw new ContractError('invalid', 'a username has letters, digits, - and _ only');
  }
  if (input.password !== undefined && input.password.length < PASSWORD_MIN) {
    throw new ContractError('invalid', `a password has at least ${PASSWORD_MIN} characters`);
  }
  const { homeLat, homeLng } = input;
  if (!Number.isFinite(homeLat) || !Number.isFinite(homeLng) || Math.abs(homeLat) > 90 || Math.abs(homeLng) > 180) {
    throw new ContractError('invalid', 'the home pin is not a valid point');
  }
}

/** A 23505 on users: the primary key (a race on the same session) or the username. */
const isPrimaryKeyConflict = (e: unknown): boolean => {
  const err = e as { message?: string; details?: string };
  const text = `${err.message ?? ''} ${err.details ?? ''}`;
  return text.includes('users_pkey') || text.includes('Key (id)');
};

/**
 * Shared tail of both sign-ups: insert the users row (skip when it exists), createStarterFlock, set the session profile.
 * 'username_taken' on a unique violation of users.username. With `signOutOnTaken` the session ends first
 * (the auth user of a password sign-up has the email of the taken name, so it is of no use).
 */
async function completeSignUp(
  client: SupabaseClient,
  userId: string,
  input: OnboardingInput,
  signOutOnTaken: boolean,
): Promise<{ profile: UserRow; pigeons: PigeonRow[] }> {
  let profile = await selectProfile(client, userId);
  if (!profile) {
    const res = await client
      .from('users')
      .insert({
        id: userId,
        username: input.username.trim(),
        home_lat: input.homeLat,
        home_lng: input.homeLng,
        home_label: input.homeLabel,
        tz: input.tz,
      })
      .select('*')
      .single();
    if (res.error) {
      if (!isUniqueViolation(res.error)) throw toContractError(res.error, 'insert profile');
      if (!isPrimaryKeyConflict(res.error)) {
        if (signOutOnTaken) await client.auth.signOut().catch(() => undefined);
        throw new ContractError('username_taken', 'this username is taken', { cause: res.error });
      }
      profile = await selectProfile(client, userId);
      if (!profile) throw new ContractError('conflict', 'profile conflict, but no row is visible', { cause: res.error });
    } else {
      profile = res.data as UserRow;
    }
  }

  const pigeons = await createStarterFlock();
  setSessionProfile(userId, profile);
  return { profile, pigeons };
}

/**
 * Anonymous sign-up: signInAnonymously (or reuse the current session), insert the users row (skip
 * when it exists), createStarterFlock. 'username_taken' on a unique violation of users.username.
 * The onboarding page does not call it (it calls signUpWithPassword).
 */
export async function signUpAnonymous(input: OnboardingInput): Promise<{ profile: UserRow; pigeons: PigeonRow[] }> {
  validateOnboarding(input);
  const client = requireClient();

  // Reuse a session that survived an earlier failed attempt. Never sign in twice.
  const current = await client.auth.getSession();
  let userId = current.data.session?.user.id ?? null;
  if (!userId) {
    const { data, error } = await client.auth.signInAnonymously();
    if (error) throw new ContractError('network', `anonymous sign-in failed: ${error.message}`, { cause: error });
    userId = data.user?.id ?? data.session?.user.id ?? null;
    if (!userId) throw new ContractError('network', 'anonymous sign-in returned no user');
  }
  return completeSignUp(client, userId, input, false);
}

/**
 * Sign-up with a username and a password: client.auth.signUp with the email `<username>@pigeonpost.test`,
 * then the same tail as signUpAnonymous. Needs "Confirm email" off in Supabase (task S20).
 * Session rule: no session, sign up. A session with this email (an earlier attempt failed after the sign-up):
 * use it. Any other session: sign out, sign up.
 * 'invalid' for a bad username, a short or weak password. 'username_taken' for an email that exists or a taken
 * username (the session ends). 'network' for other errors, and when email confirmation is on.
 */
export async function signUpWithPassword(input: OnboardingInput & { password: string }): Promise<{ profile: UserRow; pigeons: PigeonRow[] }> {
  validateOnboarding(input);
  const client = requireClient();
  const email = emailForUsername(input.username);

  const current = await client.auth.getSession();
  const session = current.data.session;
  let userId: string | null = null;
  if (session) {
    if ((session.user.email ?? '').toLowerCase() === email) {
      userId = session.user.id;
    } else {
      // An old session (anonymous or another email): the new username could not sign in with it.
      const { error } = await client.auth.signOut();
      if (error) throw toContractError(error, 'sign out');
    }
  }

  if (!userId) {
    const { data, error } = await client.auth.signUp({
      email,
      password: input.password,
      options: { data: { username: input.username.trim() } },
    });
    if (error) {
      const { code, message } = error as { code?: string; message?: string };
      if (code === 'user_already_exists' || (message ?? '').includes('User already registered')) {
        throw new ContractError('username_taken', 'this username is taken', { cause: error });
      }
      if (code === 'weak_password') throw new ContractError('invalid', message || 'the password is too weak', { cause: error });
      throw new ContractError('network', `sign-up failed: ${message}`, { cause: error });
    }
    if (!data.session) throw new ContractError('network', 'sign-up gave no session: email confirmation is on');
    userId = data.user?.id ?? data.session.user.id;
  }

  return completeSignUp(client, userId, input, true);
}

/**
 * True when nobody has the username yet (case-insensitive), and no auth user has its email. Works signed out
 * (RPC `username_available`, migration 0008). For the name step of the sign-up: signUpWithPassword still
 * throws 'username_taken' when two users pick the same name at the same time.
 * 'invalid' for a username that fails validateOnboarding's name rules. 'network' when the RPC fails.
 */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  const name = username.trim();
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX || !USERNAME_PATTERN.test(name)) {
    throw new ContractError('invalid', `a username has ${USERNAME_MIN} to ${USERNAME_MAX} characters: letters, digits, - and _`);
  }
  const client = requireClient();
  const res = await client.rpc('username_available', { p_name: name });
  if (res.error) throw toContractError(res.error, 'check username');
  if (typeof res.data !== 'boolean') throw new ContractError('network', 'username check returned no answer');
  return res.data;
}

/** True when the current session is an anonymous account (no password: a sign-out loses it for good). */
export async function isAnonymousSession(): Promise<boolean> {
  const client = getClient();
  if (!client) return false;
  const { data } = await client.auth.getSession();
  return data.session?.user.is_anonymous ?? false;
}

export async function signOut(): Promise<void> {
  const client = requireClient();
  const { error } = await client.auth.signOut();
  if (error) throw toContractError(error, 'sign out');
}

// ---------------------------------------------------------------------------------------------
// Geocoding (Open-Meteo, no key)
// ---------------------------------------------------------------------------------------------

/** GeoPlace plus the IANA time zone that Open-Meteo returns. The contract GeoPlace has no tz field. */
export interface GeoPlaceWithTz extends GeoPlace {
  tz: string | null;
}

interface OpenMeteoGeoResult {
  name?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  admin1?: string;
  timezone?: string;
}

/** Pure. Map an Open-Meteo geocoding response to places. */
export function parseGeocoding(json: unknown): GeoPlaceWithTz[] {
  const results = (json as { results?: OpenMeteoGeoResult[] } | null)?.results;
  if (!Array.isArray(results)) return [];
  return results
    .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number' && r.name)
    .slice(0, 5)
    .map((r) => {
      const parts = [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : null, r.country].filter(Boolean);
      return { label: parts.join(', '), lat: r.latitude!, lng: r.longitude!, tz: r.timezone ?? null };
    });
}

/** geocodePlace with the time zone of each place. For the onboarding page. */
export async function geocodePlaceWithTz(query: string, signal?: AbortSignal): Promise<GeoPlaceWithTz[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=en&format=json`;
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    throw new ContractError('network', 'geocoding request failed', { cause: e });
  }
  if (!res.ok) throw new ContractError('network', `geocoding failed: HTTP ${res.status}`);
  try {
    return parseGeocoding(await res.json());
  } catch (e) {
    throw new ContractError('network', 'geocoding returned bad JSON', { cause: e });
  }
}

/** Geocode a place name for the home pin. Up to 5 results. [] for no result. */
export function geocodePlace(query: string): Promise<GeoPlace[]> {
  return geocodePlaceWithTz(query);
}

// ---------------------------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------------------------

async function fetchUsers(client: SupabaseClient, ids: readonly string[]): Promise<UserRow[]> {
  if (ids.length === 0) return [];
  const res = await client.from('users').select('*').in('id', ids as string[]);
  return (unwrap(res, 'load users') as UserRow[] | null) ?? [];
}

/** Users by id. Unknown ids are absent from the result. */
export async function getUsers(ids: readonly string[]): Promise<UserRow[]> {
  const list = uniqueIds(ids);
  if (list.length === 0) return [];
  return fetchUsers(requireClient(), list);
}

const NO_USERS: UserRow[] = [];

/** Live form of getUsers. A new array with the same ids does not fetch again. */
export function useUsers(ids: readonly string[]): Live<UserRow[]> {
  const session = useSessionState();
  const key = uniqueIds(ids).join(',');
  const live = useLive((client) => fetchUsers(client, key ? key.split(',') : []), [key], {
    initial: NO_USERS,
    enabled: key.length > 0 && !!session.userId,
  });
  if (key && !session.userId && session.loading) return { ...live, loading: true };
  return live;
}

/** Escape the LIKE wildcards of a user input. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Users whose username starts with the prefix (case-insensitive). Up to 10 results. */
export async function searchUsers(usernamePrefix: string): Promise<UserRow[]> {
  const prefix = usernamePrefix.trim();
  if (!prefix) return [];
  const client = requireClient();
  const res = await client
    .from('users')
    .select('*')
    .ilike('username', `${escapeLike(prefix)}%`)
    .order('username', { ascending: true })
    .limit(10);
  return (unwrap(res, 'search users') as UserRow[] | null) ?? [];
}

/** True when the app has a Supabase client. */
export const hasBackend = (): boolean => getClient() !== null;
