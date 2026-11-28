// Flights data (owner U2). INTERFACE.md §7.1 and §12.
// - createFlight / createFlights insert and always return the rows read back from the DB.
// - useMyFlights is ONE shared store with ONE shared Realtime channel (flights INSERT, no filter).
// - onFlightInsert / useOnFlightInsert let other modules react to a new flight (for example useMessages).
// Flights are insert-only: this module never updates or deletes a flight row.

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { Flight } from '../engine';
import {
  ContractError,
  flightRecFromRow,
  flightToInsert,
  type FlightInsert,
  type FlightInsertExtra,
  type FlightRec,
  type FlightRow,
  type Live,
} from './contract';
import {
  getClient,
  getSessionState,
  isUniqueViolation,
  requireClient,
  subscribeSession,
  toContractError,
  uniqueChannelName,
} from './internal';

// ---------------------------------------------------------------------------------------------
// Pure helpers (tested without React)
// ---------------------------------------------------------------------------------------------

const byDeparture = (a: FlightRec, b: FlightRec) =>
  a.flight.departsAt - b.flight.departsAt || (a.flight.id < b.flight.id ? -1 : a.flight.id > b.flight.id ? 1 : 0);

/**
 * Union of two flight lists by id, sorted by departsAt (then id). A row that `existing` already has
 * is ignored (flights are insert-only, so both copies are equal). Returns `existing` itself when
 * nothing is new, so React sees no change.
 */
export function mergeFlights(existing: readonly FlightRec[], incoming: readonly FlightRec[]): FlightRec[] {
  const ids = new Set(existing.map((r) => r.flight.id));
  const added: FlightRec[] = [];
  for (const r of incoming) {
    if (ids.has(r.flight.id)) continue;
    ids.add(r.flight.id);
    added.push(r);
  }
  if (added.length === 0) return existing as FlightRec[];
  return [...existing, ...added].sort(byDeparture);
}

/** True when a Realtime payload holds a complete flight row (jsonb columns parsed). */
export function isCompleteFlightRow(row: unknown): row is FlightRow {
  if (!row || typeof row !== 'object') return false;
  const r = row as Partial<FlightRow>;
  return typeof r.id === 'string' && Array.isArray(r.path) && Array.isArray(r.timeline) && r.departs_at != null;
}

/**
 * For each insert row, find the DB row that won a unique violation: the same id, or the same
 * (parent_flight_id, kind). Returns a map from insert id to the winner row.
 */
export function matchWinners(rows: readonly FlightInsert[], found: readonly FlightRow[]): Map<string, FlightRow> {
  const out = new Map<string, FlightRow>();
  for (const ins of rows) {
    const w =
      found.find((f) => f.id === ins.id) ??
      (ins.parent_flight_id != null
        ? found.find((f) => f.parent_flight_id === ins.parent_flight_id && f.kind === ins.kind)
        : undefined);
    if (w) out.set(ins.id, w);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Shared store
// ---------------------------------------------------------------------------------------------

interface StoreState {
  data: FlightRec[];
  loading: boolean;
  error: ContractError | null;
}

const EMPTY: FlightRec[] = [];
let state: StoreState = { data: EMPTY, loading: true, error: null };
const listeners = new Set<() => void>();
const insertListeners = new Set<(rec: FlightRec) => void>();

let refCount = 0;
let running = false;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let channel: RealtimeChannel | null = null;
let channelClient: SupabaseClient | null = null;
let offSession: (() => void) | null = null;
let offVisible: (() => void) | null = null;
/** The user whose flights the store holds. */
let storeUserId: string | null = null;
/** Bumped on a user change and on stop: older fetches are dropped. */
let generation = 0;

function setState(next: StoreState) {
  if (next.data === state.data && next.loading === state.loading && next.error === state.error) return;
  state = next;
  listeners.forEach((l) => l());
}

/** Merge rows into the store. Fires the insert listeners for each row that is new. */
function mergeIntoStore(recs: readonly FlightRec[], notify: boolean) {
  const before = new Set(state.data.map((r) => r.flight.id));
  const data = mergeFlights(state.data, recs);
  if (data !== state.data) setState({ ...state, data });
  if (!notify) return;
  for (const r of recs) {
    if (before.has(r.flight.id)) continue;
    before.add(r.flight.id);
    insertListeners.forEach((l) => {
      try {
        l(r);
      } catch (e) {
        console.error('onFlightInsert listener failed', e);
      }
    });
  }
}

async function fetchAll(): Promise<void> {
  const client = getClient();
  if (!client || !storeUserId) return;
  const gen = generation;
  const res = await client.from('flights').select('*').order('departs_at', { ascending: true });
  if (gen !== generation) return;
  if (res.error) {
    setState({ ...state, loading: false, error: toContractError(res.error, 'load flights') });
    return;
  }
  const recs = (res.data as FlightRow[]).map(flightRecFromRow);
  // Insert-only table: a union with rows that Realtime delivered meanwhile is always correct.
  // Rows found by a refetch (missed while the tab slept) also fire the insert listeners.
  const hadData = state.data.length > 0 || !state.loading;
  setState({ data: state.data, loading: false, error: null });
  mergeIntoStore(recs, hadData);
}

async function fetchOne(id: string): Promise<void> {
  const client = getClient();
  if (!client) return;
  const gen = generation;
  const res = await client.from('flights').select('*').eq('id', id).maybeSingle();
  if (gen !== generation || res.error || !res.data) return;
  mergeIntoStore([flightRecFromRow(res.data as FlightRow)], true);
}

function onSessionChange() {
  const s = getSessionState();
  if (s.loading && !s.userId) return; // initial session not known yet
  const userId = s.userId;
  if (userId === storeUserId && !state.loading) return;
  if (userId === storeUserId && state.loading && userId) return; // fetch already running
  generation++;
  storeUserId = userId;
  if (!userId) {
    setState({ data: EMPTY, loading: false, error: new ContractError('not_signed_in', 'no session') });
    return;
  }
  setState({ data: EMPTY, loading: true, error: null });
  void fetchAll();
}

function start() {
  running = true;
  const client = getClient();
  if (!client) {
    setState({ data: EMPTY, loading: false, error: new ContractError('offline', 'no Supabase client') });
    return;
  }
  channelClient = client;
  channel = client
    .channel(uniqueChannelName('flights-inserts'))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'flights' }, (payload) => {
      const row = payload.new as unknown;
      if (isCompleteFlightRow(row)) mergeIntoStore([flightRecFromRow(row)], true);
      else if (row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string') {
        void fetchOne((row as { id: string }).id);
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED' && storeUserId) void fetchAll();
    });

  if (typeof document !== 'undefined') {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && storeUserId) void fetchAll();
    };
    document.addEventListener('visibilitychange', onVisible);
    offVisible = () => document.removeEventListener('visibilitychange', onVisible);
  }

  offSession = subscribeSession(onSessionChange);
  storeUserId = null;
  setState({ data: EMPTY, loading: true, error: null });
  onSessionChange();
}

function stop() {
  running = false;
  generation++;
  offSession?.();
  offSession = null;
  offVisible?.();
  offVisible = null;
  if (channel && channelClient) void channelClient.removeChannel(channel);
  channel = null;
  channelClient = null;
  storeUserId = null;
  state = { data: EMPTY, loading: true, error: null };
}

/** Keep the store (and its channel) alive. Returns the release function. */
function retain(): () => void {
  refCount++;
  if (stopTimer) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (!running) start();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    refCount--;
    if (refCount === 0) {
      // Short grace period: StrictMode and route changes unmount and mount again at once.
      stopTimer = setTimeout(() => {
        stopTimer = null;
        if (refCount === 0 && running) stop();
      }, 1000);
    }
  };
}

function subscribeStore(fn: () => void): () => void {
  listeners.add(fn);
  const release = retain();
  return () => {
    listeners.delete(fn);
    release();
  };
}

const getSnapshot = () => state;

const refetchStore = async (): Promise<void> => {
  if (!running) return;
  await fetchAll();
};

/**
 * Call `fn` once for each flight that is new to the store: a Realtime INSERT, a flight found by a
 * refetch, or a flight that this tab created. Keeps the shared store and channel alive until the
 * returned function is called. The first load of the store does not fire `fn`.
 */
export function onFlightInsert(fn: (rec: FlightRec) => void): () => void {
  insertListeners.add(fn);
  const release = retain();
  return () => {
    insertListeners.delete(fn);
    release();
  };
}

/** Hook form of onFlightInsert. The latest `fn` is used; no deps are needed. */
export function useOnFlightInsert(fn: (rec: FlightRec) => void): void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => onFlightInsert((rec) => ref.current(rec)), []);
}

/** Tests only: stop the store at once and clear all listeners. */
export function resetFlightStoreForTests(): void {
  if (stopTimer) clearTimeout(stopTimer);
  stopTimer = null;
  if (running) stop();
  refCount = 0;
  listeners.clear();
  insertListeners.clear();
}

// ---------------------------------------------------------------------------------------------
// Inserts
// ---------------------------------------------------------------------------------------------

async function selectExisting(client: SupabaseClient, rows: readonly FlightInsert[]): Promise<FlightRow[]> {
  const ids = rows.map((r) => r.id);
  const parents = [...new Set(rows.map((r) => r.parent_flight_id).filter((p): p is string => p != null))];
  const [byId, byParent] = await Promise.all([
    client.from('flights').select('*').in('id', ids),
    parents.length > 0
      ? client.from('flights').select('*').in('parent_flight_id', parents)
      : Promise.resolve({ data: [] as FlightRow[], error: null }),
  ]);
  if (byId.error) throw toContractError(byId.error, 'select winner');
  if (byParent.error) throw toContractError(byParent.error, 'select winner');
  return [...((byId.data as FlightRow[]) ?? []), ...((byParent.data as FlightRow[]) ?? [])];
}

/**
 * Insert several flights in one request (all or none). On 23505: select the winners by id or by
 * (parent_flight_id, kind), then insert the rest again. Returns DB rows in the order of `items`.
 */
export async function createFlights(
  items: readonly { flight: Flight; extra: FlightInsertExtra }[],
): Promise<FlightRec[]> {
  if (items.length === 0) return [];
  const client = requireClient();
  const rows = items.map((i) => flightToInsert(i.flight, i.extra)); // throws 'invalid'
  const result = new Map<string, FlightRow>();
  let pending = rows;

  // Each round resolves at least one row, so rows.length + 1 rounds are enough.
  for (let round = 0; round <= rows.length && pending.length > 0; round++) {
    const res = await client.from('flights').insert(pending).select('*');
    if (!res.error) {
      const back = (res.data as FlightRow[]) ?? [];
      for (const ins of pending) {
        const row = back.find((r) => r.id === ins.id);
        if (!row) throw new ContractError('forbidden', `flight ${ins.id} was inserted but cannot be read back`);
        result.set(ins.id, row);
      }
      pending = [];
      break;
    }
    if (!isUniqueViolation(res.error)) throw toContractError(res.error, 'insert flights');
    const winners = matchWinners(pending, await selectExisting(client, pending));
    if (winners.size === 0) {
      throw new ContractError('conflict', 'unique violation, but no winner row is visible', { cause: res.error });
    }
    for (const [id, row] of winners) result.set(id, row);
    pending = pending.filter((r) => !winners.has(r.id));
  }
  if (pending.length > 0) throw new ContractError('conflict', 'could not resolve the unique violations');

  const recs = rows.map((r) => flightRecFromRow(result.get(r.id)!));
  if (running) mergeIntoStore(recs, true);
  return recs;
}

/** Insert one flight. On 23505 select the winner and return it. Always returns the DB row. */
export async function createFlight(flight: Flight, extra: FlightInsertExtra): Promise<FlightRec> {
  const [rec] = await createFlights([{ flight, extra }]);
  return rec;
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

/**
 * Every flight that RLS lets me read, sorted by departsAt. One shared store and one shared
 * Realtime channel for all components. Signed out: data [] and error 'not_signed_in'.
 */
export function useMyFlights(): Live<FlightRec[]> {
  const s = useSyncExternalStore(subscribeStore, getSnapshot, getSnapshot);
  return { data: s.data, loading: s.loading, error: s.error, refetch: refetchStore };
}

/** Flights of one conversation: a filter over the useMyFlights store. */
export function useConversationFlights(conversationId: string): Live<FlightRec[]> {
  const all = useMyFlights();
  const data = useMemo(
    () => all.data.filter((r) => r.meta.conversationId === conversationId),
    [all.data, conversationId],
  );
  return { ...all, data };
}

/** One flight from the store, or null. If the store does not have it after the load, one select by id. */
export function useFlight(flightId: string): Live<FlightRec | null> {
  const all = useMyFlights();
  const data = useMemo(() => all.data.find((r) => r.flight.id === flightId) ?? null, [all.data, flightId]);
  const missing = !all.loading && !all.error && data === null && !!flightId;
  const triedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!missing || triedRef.current === flightId) return;
    triedRef.current = flightId;
    void fetchOne(flightId);
  }, [missing, flightId]);
  return { ...all, data };
}
