// Shared helpers for the U2 api modules (auth, pigeons, flights, and the wave 2 modules).
// Not part of the contract: import contract types from './contract', helpers from here.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { ContractError, type Live, type SessionState, type UserRow } from './contract';

// ---------------------------------------------------------------------------------------------
// Client access
// ---------------------------------------------------------------------------------------------

let clientOverride: SupabaseClient | null | undefined;

/** Tests only: replace the Supabase client (null = offline). Pass undefined to restore the real one. */
export function setClientForTests(client: SupabaseClient | null | undefined): void {
  clientOverride = client;
}

/** The Supabase client, or null when the app runs offline. */
export function getClient(): SupabaseClient | null {
  return clientOverride !== undefined ? clientOverride : supabase;
}

/** The Supabase client. Throws ContractError('offline') when there is none. */
export function requireClient(): SupabaseClient {
  const c = getClient();
  if (!c) throw new ContractError('offline', 'no Supabase client (missing env vars)');
  return c;
}

/** auth.uid() of the current session. Throws 'offline' or 'not_signed_in'. */
export async function requireUserId(client: SupabaseClient = requireClient()): Promise<string> {
  const { data, error } = await client.auth.getSession();
  if (error) throw toContractError(error);
  const id = data.session?.user.id;
  if (!id) throw new ContractError('not_signed_in', 'this call needs a session');
  return id;
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

interface PgLikeError {
  code?: string;
  message?: string;
  details?: string;
}

const errCode = (e: unknown): string | undefined =>
  e && typeof e === 'object' && 'code' in e && typeof (e as PgLikeError).code === 'string'
    ? (e as PgLikeError).code
    : undefined;

/** Postgres unique violation. Callers handle it first (select the winner) before toContractError. */
export const isUniqueViolation = (e: unknown): boolean => errCode(e) === '23505';

/**
 * Map a PostgREST / Supabase / fetch error to a ContractError.
 * 42501 (RLS, privilege) -> forbidden; 23505 -> conflict; 23514 (check, server-side caps) -> invalid;
 * anything else -> network with the original error in `cause`. A ContractError passes through.
 */
export function toContractError(e: unknown, context?: string): ContractError {
  if (e instanceof ContractError) return e;
  const code = errCode(e);
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as PgLikeError).message) : String(e);
  const text = context ? `${context}: ${msg}` : msg;
  if (code === '42501') return new ContractError('forbidden', text, { cause: e });
  if (code === '23505') return new ContractError('conflict', text, { cause: e });
  if (code === '23514') return new ContractError('invalid', text, { cause: e });
  return new ContractError('network', text, { cause: e });
}

/** Unwrap a Supabase result: throw the mapped error, else return data. */
export function unwrap<T>(res: { data: T | null; error: unknown }, context?: string): T {
  if (res.error) throw toContractError(res.error, context);
  return res.data as T;
}

// ---------------------------------------------------------------------------------------------
// Realtime channel names
// ---------------------------------------------------------------------------------------------

let channelSeq = 0;

/**
 * supabase.channel(name) returns the EXISTING channel when the name is in use. Two hooks with the
 * same name would then share (and remove) one channel. Use this for every per-hook channel.
 */
/** Pure. Distinct, non-empty ids in a stable order (a good hook dependency key). */
export const uniqueIds = (ids: readonly string[]): string[] => [...new Set(ids.filter(Boolean))].sort();

export function uniqueChannelName(base: string): string {
  channelSeq += 1;
  return `${base}:${channelSeq}`;
}

// ---------------------------------------------------------------------------------------------
// Session store (one per tab). auth.ts exposes it as useSession(); other modules read it here
// so that they do not import auth.ts (no import cycles).
// ---------------------------------------------------------------------------------------------

const INITIAL_SESSION: SessionState = { userId: null, profile: null, loading: true, error: null };
let sessionState: SessionState = INITIAL_SESSION;
const sessionListeners = new Set<() => void>();
let sessionStarted = false;
/** Bumped on each auth change and each manual profile set. An older profile fetch is dropped. */
let profileSeq = 0;

function setSessionState(next: SessionState) {
  const s = sessionState;
  if (s.userId === next.userId && s.profile === next.profile && s.loading === next.loading && s.error === next.error) {
    return;
  }
  sessionState = next;
  sessionListeners.forEach((l) => l());
}

async function loadProfile(client: SupabaseClient, userId: string): Promise<void> {
  const seq = ++profileSeq;
  // A new user: never show the profile of the previous user. The same user: keep the profile.
  if (sessionState.userId !== userId) setSessionState({ userId, profile: null, loading: true, error: null });
  const res = await client.from('users').select('*').eq('id', userId).maybeSingle();
  if (seq !== profileSeq) return;
  if (res.error) {
    setSessionState({ userId, profile: null, loading: false, error: toContractError(res.error, 'load profile') });
  } else {
    setSessionState({ userId, profile: (res.data as UserRow | null) ?? null, loading: false, error: null });
  }
}

/** Start the auth listener once (lazy, on the first subscriber). */
export function startSessionStore(): void {
  if (sessionStarted) return;
  sessionStarted = true;
  const client = getClient();
  if (!client) {
    setSessionState({
      userId: null,
      profile: null,
      loading: false,
      error: new ContractError('offline', 'no Supabase client'),
    });
    return;
  }
  // INITIAL_SESSION fires on subscribe, so no separate getSession() call is needed.
  client.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null;
    if (!userId) {
      profileSeq++;
      setSessionState({ userId: null, profile: null, loading: false, error: null });
      return;
    }
    // TOKEN_REFRESHED and similar events for the same user: keep the profile.
    if (userId === sessionState.userId && !sessionState.loading && sessionState.profile) return;
    // Supabase warns against awaiting client calls inside this callback: defer the fetch.
    setTimeout(() => void loadProfile(client, userId), 0);
  });
}

export function getSessionState(): SessionState {
  return sessionState;
}

export function subscribeSession(fn: () => void): () => void {
  startSessionStore();
  sessionListeners.add(fn);
  return () => {
    sessionListeners.delete(fn);
  };
}

/** Set the profile after an own insert or sign-in. An older profile fetch in flight is dropped. */
export function setSessionProfile(userId: string, profile: UserRow | null): void {
  profileSeq++;
  setSessionState({ userId, profile, loading: false, error: null });
}

/** Reload the profile of the current user from the DB. */
export async function refreshSessionProfile(): Promise<void> {
  const client = getClient();
  const userId = sessionState.userId;
  if (client && userId) await loadProfile(client, userId);
}

/** React binding of the session store. auth.ts re-exports it as useSession(). */
export function useSessionState(): SessionState {
  return useSyncExternalStore(subscribeSession, getSessionState, getSessionState);
}

/** Tests only. */
export function resetSessionStoreForTests(): void {
  sessionStarted = false;
  profileSeq++;
  sessionState = INITIAL_SESSION;
  sessionListeners.clear();
}

// ---------------------------------------------------------------------------------------------
// useLive: the INTERFACE.md §12 hook pattern
// ---------------------------------------------------------------------------------------------

/**
 * `onChange` for a channel factory. Call it with no argument to fetch again. Call it with an updater
 * to change the data in place (for example: merge a Realtime row by id) without a fetch.
 */
export type LiveOnChange<T> = (update?: (prev: T) => T) => void;

export interface UseLiveOptions<T> {
  /** Data before the first fetch, and after a deps change. Read once per deps change. */
  initial: T;
  /** false: no fetch and no channel. data = initial, loading = false, error = null. Default true. */
  enabled?: boolean;
  /**
   * Build a Realtime channel with its .on(...) handlers. Do NOT call .subscribe(): useLive does,
   * and fetches again on each SUBSCRIBED. Use uniqueChannelName() for the name. useLive calls
   * removeChannel on cleanup.
   */
  channel?: (client: SupabaseClient, onChange: LiveOnChange<T>) => RealtimeChannel;
  /**
   * Subscribe to any other trigger (for example onFlightInsert from flights.ts). Call `refetch` to
   * fetch again. Return the unsubscribe function.
   */
  refetchOn?: (refetch: () => void) => () => void;
}

interface LiveState<T> {
  data: T;
  loading: boolean;
  error: ContractError | null;
}

/**
 * Generic live query hook. Steps (INTERFACE.md §12):
 *  1. fetch with `fetcher(client)`;
 *  2. subscribe to the optional channel; fetch again on every SUBSCRIBED (repairs missed events);
 *  3. fetch again when the tab becomes visible;
 *  4. on cleanup, removeChannel and remove the listeners.
 * With no Supabase client: data = initial, error.code = 'offline'.
 * A fetch that ends after a newer fetch started (or after a deps change) is ignored.
 * `deps` work like useEffect deps: a change starts a new fetch and a new channel.
 *
 * Example (wave 2):
 *   useLive((c) => fetchMessages(c, id), [id], {
 *     initial: [],
 *     enabled: !!id,
 *     channel: (c, onChange) => c.channel(uniqueChannelName(`messages-${id}`))
 *       .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages',
 *            filter: `conversation_id=eq.${id}` }, () => onChange()),
 *     refetchOn: (refetch) => onFlightInsert((rec) => { if (rec.meta.conversationId === id) refetch(); }),
 *   });
 */
export function useLive<T>(
  fetcher: (client: SupabaseClient) => Promise<T>,
  deps: readonly unknown[],
  options: UseLiveOptions<T>,
): Live<T> {
  const enabled = options.enabled ?? true;
  const [state, setState] = useState<LiveState<T>>(() => ({
    data: options.initial,
    loading: enabled && getClient() !== null,
    error: getClient() === null && enabled ? new ContractError('offline', 'no Supabase client') : null,
  }));

  // Latest callbacks without re-running the effect on every render.
  const fetcherRef = useRef(fetcher);
  const optionsRef = useRef(options);
  useEffect(() => {
    fetcherRef.current = fetcher;
    optionsRef.current = options;
  });

  const seqRef = useRef(0);
  const refetchRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    const opts = optionsRef.current;
    const client = getClient();
    // Each run of the effect is one "generation"; results of older generations are dropped.
    const generation = ++seqRef.current;
    let disposed = false;

    if (!enabled) {
      setState({ data: opts.initial, loading: false, error: null });
      refetchRef.current = async () => {};
      return;
    }
    if (!client) {
      setState({ data: opts.initial, loading: false, error: new ContractError('offline', 'no Supabase client') });
      refetchRef.current = async () => {};
      return;
    }

    setState({ data: opts.initial, loading: true, error: null });

    let fetchSeq = 0;
    const run = async () => {
      const mySeq = ++fetchSeq;
      try {
        const data = await fetcherRef.current(client);
        if (disposed || generation !== seqRef.current || mySeq !== fetchSeq) return;
        setState({ data, loading: false, error: null });
      } catch (e) {
        if (disposed || generation !== seqRef.current || mySeq !== fetchSeq) return;
        setState((s) => ({ data: s.data, loading: false, error: toContractError(e) }));
      }
    };
    refetchRef.current = run;
    void run();

    const onChange: LiveOnChange<T> = (update) => {
      if (disposed) return;
      if (update) setState((s) => ({ ...s, data: update(s.data) }));
      else void run();
    };

    let channel: RealtimeChannel | null = null;
    if (opts.channel) {
      channel = opts.channel(client, onChange);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') void run();
      });
    }
    const offTrigger = opts.refetchOn ? opts.refetchOn(() => void run()) : null;

    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    const hasDocument = typeof document !== 'undefined';
    if (hasDocument) document.addEventListener('visibilitychange', onVisible);

    return () => {
      disposed = true;
      if (hasDocument) document.removeEventListener('visibilitychange', onVisible);
      offTrigger?.();
      if (channel) void client.removeChannel(channel);
    };
    // The deps are the caller's (like useEffect). fetcher and options are read through refs.
  }, [enabled, ...deps]);

  const refetch = useCallback(() => refetchRef.current(), []);
  return { data: state.data, loading: state.loading, error: state.error, refetch };
}
