// Pigeons (owner U2). INTERFACE.md §6. feedPigeon is wave 2.

import { useMemo } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { now, useNow } from '../clock';
import { effectiveEnd, isMarried, type Flight, type Personality } from '../engine';
import {
  ContractError,
  MARRIAGE_MIN_PIGEONS,
  derivePigeonStatus,
  newId,
  toVirtualMs,
  type Live,
  type PigeonRow,
  type PigeonStatus,
  type PigeonWithStatus,
} from './contract';
import { useMyFlights } from './flights';
import { requireClient, requireUserId, toContractError, uniqueIds, unwrap, useLive, useSessionState } from './internal';

export const STARTER_SPEED_KMH = 80;
export const PERSONALITY_LIST: readonly Personality[] = ['lazy', 'showoff', 'loyal', 'chaotic', 'fussy', 'disorganised'];
export const STARTER_NAMES: readonly string[] = [
  'Gregory Peck',
  'Pidge',
  'Coo Lee',
  'Feathers McGraw',
  'Sir Flaps',
  'Beryl',
  'Dave',
  'Wing Commander',
  'Crumbs',
  'Nigel',
  'Squab Marley',
  'Big Trev',
];

// ---------------------------------------------------------------------------------------------
// Change notification (pigeons are not in the Realtime publication)
// ---------------------------------------------------------------------------------------------

const changeListeners = new Set<() => void>();

/** Tell every usePigeons hook in this tab to fetch again (after an insert or update of a pigeon). */
export function notifyPigeonsChanged(): void {
  changeListeners.forEach((l) => l());
}

/** Subscribe to notifyPigeonsChanged. Returns the unsubscribe function. */
export function onPigeonsChanged(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
}

// ---------------------------------------------------------------------------------------------
// Starter flock
// ---------------------------------------------------------------------------------------------

/** Pure. Two different personalities and two different names. `rng` returns [0, 1). */
export function pickStarterPigeons(rng: () => number = Math.random): { name: string; personality: Personality }[] {
  const pickTwo = <T>(list: readonly T[]): [T, T] => {
    const i = Math.floor(rng() * list.length) % list.length;
    let j = Math.floor(rng() * (list.length - 1)) % (list.length - 1);
    if (j >= i) j += 1;
    return [list[i], list[j]];
  };
  const [p1, p2] = pickTwo(PERSONALITY_LIST);
  const [n1, n2] = pickTwo(STARTER_NAMES);
  return [
    { name: n1, personality: p1 },
    { name: n2, personality: p2 },
  ];
}

async function selectPigeons(client: SupabaseClient, ownerId: string): Promise<PigeonRow[]> {
  const res = await client
    .from('pigeons')
    .select('*')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: true });
  return unwrap(res, 'load pigeons') ?? [];
}

/**
 * Insert the 2 starter pigeons of the signed-in user. Does nothing when the user has pigeons.
 * Returns the pigeons of the user, as read from the DB. Over the cap: 'forbidden'.
 */
export async function createStarterFlock(): Promise<PigeonRow[]> {
  const client = requireClient();
  const userId = await requireUserId(client);
  const existing = await selectPigeons(client, userId);
  if (existing.length > 0) return existing;

  const fedAt = toVirtualMs(now());
  const rows = pickStarterPigeons().map((p) => ({
    id: newId(),
    owner_id: userId,
    name: p.name,
    personality: p.personality,
    base_speed_kmh: STARTER_SPEED_KMH,
    fed_at: fedAt,
    source: 'starter' as const,
  }));
  const res = await client.from('pigeons').insert(rows).select('*');
  if (res.error) {
    const code = (res.error as { code?: string }).code;
    // 42501: RLS cap of 4; 23514: the server-side cap trigger.
    if (code === '42501' || code === '23514') {
      throw new ContractError('forbidden', 'pigeon cap reached', { cause: res.error });
    }
    throw toContractError(res.error, 'insert starter pigeons');
  }
  notifyPigeonsChanged();
  return (res.data as PigeonRow[]) ?? [];
}

// ---------------------------------------------------------------------------------------------
// Rename
// ---------------------------------------------------------------------------------------------

export async function renamePigeon(pigeonId: string, name: string): Promise<PigeonRow> {
  const clean = name.trim();
  if (clean.length < 1 || clean.length > 24) throw new ContractError('invalid', 'a pigeon name has 1 to 24 characters');
  const client = requireClient();
  await requireUserId(client);
  const res = await client.from('pigeons').update({ name: clean }).eq('id', pigeonId).select('*').maybeSingle();
  const row = unwrap(res, 'rename pigeon') as PigeonRow | null;
  // RLS hides a pigeon of another owner from the UPDATE: zero rows, no error.
  if (!row) throw new ContractError('forbidden', 'not my pigeon, or no such pigeon');
  notifyPigeonsChanged();
  return row;
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

const NO_PIGEONS: PigeonRow[] = [];

/** Pigeons of an owner (default: me). Fetches again after notifyPigeonsChanged(). */
export function usePigeons(ownerId?: string): Live<PigeonRow[]> {
  const session = useSessionState();
  const owner = ownerId ?? session.userId;
  const live = useLive((client) => selectPigeons(client, owner!), [owner], {
    initial: NO_PIGEONS,
    enabled: !!owner,
    refetchOn: onPigeonsChanged,
  });
  if (!owner && session.loading) return { ...live, loading: true };
  return live;
}

async function selectPigeonsByIds(client: SupabaseClient, ids: readonly string[]): Promise<PigeonRow[]> {
  if (ids.length === 0) return [];
  const res = await client.from('pigeons').select('*').in('id', ids as string[]);
  return (unwrap(res, 'load pigeons by id') as PigeonRow[] | null) ?? [];
}

/** Pigeons by id, of any owner (RLS lets a signed-in user read all pigeons). Unknown ids are absent. */
export async function getPigeons(ids: readonly string[]): Promise<PigeonRow[]> {
  const list = uniqueIds(ids);
  if (list.length === 0) return [];
  return selectPigeonsByIds(requireClient(), list);
}

/**
 * Live form of getPigeons, for the map labels (e.g. the ids of useMyFlights()). A new array with the
 * same ids does not fetch again. Fetches again after notifyPigeonsChanged().
 */
export function usePigeonsByIds(ids: readonly string[]): Live<PigeonRow[]> {
  const session = useSessionState();
  const key = uniqueIds(ids).join(',');
  const live = useLive((client) => selectPigeonsByIds(client, key ? key.split(',') : []), [key], {
    initial: NO_PIGEONS,
    enabled: key.length > 0 && !!session.userId,
    refetchOn: onPigeonsChanged,
  });
  if (key && !session.userId && session.loading) return { ...live, loading: true };
  return live;
}

// ---------------------------------------------------------------------------------------------
// Marriage (TECH 7): a married pigeon retires
// ---------------------------------------------------------------------------------------------

/**
 * Pure. Pigeons that married on a delivery, now or later (the outcome is stored at send time). A delivery
 * that an interceptor caught before the marriage does not count. `flights`: the flights of my pigeons.
 */
export function marriedPigeonIds(flights: readonly Flight[]): Set<string> {
  const out = new Set<string>();
  for (const f of flights) {
    if (f.kind !== 'delivery' || !f.pigeonId || !isMarried(f)) continue;
    if (effectiveEnd(f, flights) >= f.arrivesAt) out.add(f.pigeonId);
  }
  return out;
}

/**
 * Pure. How many deliveries of one send can end in a marriage. Each marriage takes a pigeon out of the
 * loft, and the loft must keep MARRIAGE_MIN_PIGEONS - 1 pigeons. 0 when the loft is too small.
 */
export function marriageSlots(pigeonIds: readonly string[], flights: readonly Flight[]): number {
  const married = marriedPigeonIds(flights);
  const active = pigeonIds.filter((id) => !married.has(id)).length;
  return Math.max(0, active - (MARRIAGE_MIN_PIGEONS - 1));
}

let warnedDerive = false;

/**
 * derivePigeonStatus is a U1 function. Until U1 lands it, the stub throws: fall back to 'home'
 * (with one console.warn) so the UI works.
 */
export function safeDeriveStatus(pigeonId: string, flights: readonly Flight[], nowMs: number): PigeonStatus {
  try {
    return derivePigeonStatus(pigeonId, flights, nowMs);
  } catch (e) {
    if (!warnedDerive) {
      warnedDerive = true;
      console.warn('derivePigeonStatus failed; every pigeon shows as home until U1 implements it.', e);
    }
    return 'home';
  }
}

/**
 * Pure. Status and deciding flight for each pigeon. The deciding flight is the newest flight of the
 * pigeon that has departed (a pigeon flies one flight at a time). null when the status is 'home'.
 */
export function pigeonStatuses(
  pigeons: readonly PigeonRow[],
  flights: readonly Flight[],
  nowMs: number,
  derive: (pigeonId: string, flights: readonly Flight[], nowMs: number) => PigeonStatus = safeDeriveStatus,
): PigeonWithStatus[] {
  const byPigeon = new Map<string, Flight[]>();
  for (const f of flights) {
    if (!f.pigeonId) continue;
    const list = byPigeon.get(f.pigeonId);
    if (list) list.push(f);
    else byPigeon.set(f.pigeonId, [f]);
  }
  const byParent = new Map<string, Flight[]>();
  for (const f of flights) {
    if (!f.parentFlightId) continue;
    const list = byParent.get(f.parentFlightId);
    if (list) list.push(f);
    else byParent.set(f.parentFlightId, [f]);
  }
  return pigeons.map((pigeon) => {
    const own = byPigeon.get(pigeon.id) ?? [];
    // Also pass the children of the own flights (an interceptor flies another pigeon): a caught target
    // ends at the caughtAt of its interceptor (INTERFACE 6). derivePigeonStatus filters by pigeonId itself.
    const children = own.flatMap((f) => (byParent.get(f.id) ?? []).filter((c) => c.pigeonId !== pigeon.id));
    const status = derive(pigeon.id, children.length ? [...own, ...children] : own, nowMs);
    let flightId: string | null = null;
    if (status !== 'home') {
      let best: Flight | null = null;
      for (const f of own) {
        if (f.departsAt <= nowMs && (!best || f.departsAt >= best.departsAt)) best = f;
      }
      flightId = best?.id ?? null;
    }
    return { pigeon, status, flightId };
  });
}

/** My pigeons with derived status. Re-renders every second (virtual time moves fast in a warp). */
export function usePigeonStatuses(): Live<PigeonWithStatus[]> {
  const pigeons = usePigeons();
  const flights = useMyFlights();
  const nowMs = useNow(1000);
  const flightList = useMemo(() => flights.data.map((r) => r.flight), [flights.data]);
  const data = useMemo(() => pigeonStatuses(pigeons.data, flightList, nowMs), [pigeons.data, flightList, nowMs]);
  const refetchPigeons = pigeons.refetch;
  const refetchFlights = flights.refetch;
  const refetch = useMemo(
    () => async () => {
      await Promise.all([refetchPigeons(), refetchFlights()]);
    },
    [refetchPigeons, refetchFlights],
  );
  return {
    data,
    loading: pigeons.loading || flights.loading,
    // Flights 'not_signed_in' while signed out is not an error of this hook; pigeons decide.
    error: pigeons.error ?? (flights.error?.code === 'not_signed_in' ? null : flights.error),
    refetch,
  };
}
