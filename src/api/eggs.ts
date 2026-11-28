// Eggs (owner U2). TECH.md §8.6, HANDOFF-U2 §3.4.
// A pigeon lays an egg at each 5 delivered deliveries. The egg hatches 4 virtual hours later.
// A pigeon that marries on a delivery (event 'married') sends one egg home (milestone MARRIAGE_EGG_MILESTONE).
// useEggSweeper() (shell) lays the eggs and hatches the chicks. The DB keeps one egg for each
// (parent, milestone) and one chick for each egg, so tabs that race collide harmlessly (23505).

import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { now, realNow, useClock } from '../clock';
import { effectiveEnd, flightEndInfo, hatchPersonality, isMarried, type Flight } from '../engine';
import {
  EGG_HATCH_MS,
  EGG_MILESTONE_DELIVERIES,
  MARRIAGE_EGG_MILESTONE,
  ContractError,
  newId,
  toVirtualMs,
  type EggRow,
  type FlightRec,
  type Live,
  type PigeonRow,
} from './contract';
import { useMyFlights } from './flights';
import { isUniqueViolation, requireClient, toContractError, uniqueChannelName, unwrap, useLive, useSessionState } from './internal';
import { notifyPigeonsChanged, STARTER_SPEED_KMH, usePigeons } from './pigeons';
import { realDelayUntil, SWEEP_RETRY_MS } from './receipts';

/** Longest pigeon name that the app accepts (see renamePigeon). */
const MAX_NAME_LENGTH = 24;
const CHICK_SUFFIX = ' Jr.';

// ---------------------------------------------------------------------------------------------
// Pure helpers (tested without React or a client)
// ---------------------------------------------------------------------------------------------

/**
 * Delivered deliveries of each pigeon at `nowMs`: kind `delivery`, landed by `nowMs`, and not caught
 * by an interceptor. Every id of `pigeonIds` is in the result (0 when none).
 */
export function deliveryCounts(
  recs: readonly FlightRec[],
  pigeonIds: readonly string[],
  nowMs: number,
): Map<string, number> {
  const counts = new Map<string, number>(pigeonIds.map((id) => [id, 0]));
  const childrenOf = new Map<string, Flight[]>();
  for (const { flight } of recs) {
    if (!flight.parentFlightId) continue;
    const list = childrenOf.get(flight.parentFlightId);
    if (list) list.push(flight);
    else childrenOf.set(flight.parentFlightId, [flight]);
  }
  for (const { flight } of recs) {
    if (flight.kind !== 'delivery' || !flight.pigeonId || !counts.has(flight.pigeonId)) continue;
    const end = flightEndInfo(flight, childrenOf.get(flight.id) ?? []);
    if (end.how === 'delivered' && end.atMs <= nowMs) counts.set(flight.pigeonId, counts.get(flight.pigeonId)! + 1);
  }
  return counts;
}

/**
 * Eggs to lay now. Only the latest milestone of a pigeon counts (no backfill of older ones), and
 * only when the pigeon has no egg of that milestone or a later one.
 */
export function eggsToLay(
  pigeons: readonly PigeonRow[],
  counts: ReadonlyMap<string, number>,
  eggs: readonly EggRow[],
): { parent: PigeonRow; milestone: number }[] {
  const out: { parent: PigeonRow; milestone: number }[] = [];
  for (const parent of pigeons) {
    const milestone = Math.floor((counts.get(parent.id) ?? 0) / EGG_MILESTONE_DELIVERIES);
    if (milestone < 1) continue;
    const done = (e: EggRow) => e.parent_pigeon_id === parent.id && e.milestone !== MARRIAGE_EGG_MILESTONE && e.milestone >= milestone;
    if (eggs.some(done)) continue;
    out.push({ parent, milestone });
  }
  return out;
}

/**
 * Marriage eggs to lay now: one for each of my pigeons whose married delivery (not caught first) ended by
 * `nowMs`, when that pigeon has no marriage egg yet (TECH 7, 8.6).
 */
export function marriageEggsToLay(
  pigeons: readonly PigeonRow[],
  flights: readonly Flight[],
  eggs: readonly EggRow[],
  nowMs: number,
): { parent: PigeonRow; milestone: number }[] {
  const out: { parent: PigeonRow; milestone: number }[] = [];
  for (const parent of pigeons) {
    if (eggs.some((e) => e.parent_pigeon_id === parent.id && e.milestone === MARRIAGE_EGG_MILESTONE)) continue;
    const wed = flights.some(
      (f) =>
        f.kind === 'delivery' &&
        f.pigeonId === parent.id &&
        isMarried(f) &&
        f.arrivesAt <= nowMs &&
        effectiveEnd(f, flights) >= f.arrivesAt,
    );
    if (wed) out.push({ parent, milestone: MARRIAGE_EGG_MILESTONE });
  }
  return out;
}

/** Row to insert into public.eggs. laid_at is an integer virtual ms. */
export function eggInsert(parent: PigeonRow, milestone: number, nowMs: number): EggRow {
  const laidAt = toVirtualMs(nowMs);
  return {
    id: newId(),
    owner_id: parent.owner_id,
    parent_pigeon_id: parent.id,
    milestone,
    laid_at: laidAt,
    hatch_at: laidAt + EGG_HATCH_MS,
  };
}

/** "<parent> Jr.", cut to fit the name limit. The suffix stays. */
export function chickName(parentName: string): string {
  const base = parentName.trim().slice(0, MAX_NAME_LENGTH - CHICK_SUFFIX.length).trimEnd();
  return `${base || 'Pigeon'}${CHICK_SUFFIX}`;
}

/** Row to insert into public.pigeons for the chick of an egg. Same speed as the seed pigeons. */
export function chickInsert(egg: EggRow, parent: PigeonRow) {
  return {
    id: newId(),
    owner_id: egg.owner_id,
    name: chickName(parent.name),
    personality: hatchPersonality(egg.id, parent.personality),
    base_speed_kmh: STARTER_SPEED_KMH,
    fed_at: egg.hatch_at,
    source: 'egg' as const,
    parent_id: parent.id,
    egg_id: egg.id,
  };
}

/** Eggs that have no chick yet. */
export function unhatchedEggs(eggs: readonly EggRow[], pigeons: readonly PigeonRow[]): EggRow[] {
  const hatched = new Set(pigeons.map((p) => p.egg_id).filter((id): id is string => !!id));
  return eggs.filter((e) => !hatched.has(e.id));
}

// ---------------------------------------------------------------------------------------------
// useEggs
// ---------------------------------------------------------------------------------------------

const eggListeners = new Set<() => void>();

/** Tell every useEggs hook in this tab to fetch again (after an insert of an egg). */
export function notifyEggsChanged(): void {
  eggListeners.forEach((l) => l());
}

const NO_EGGS: EggRow[] = [];

const toEgg = (r: EggRow): EggRow => ({ ...r, milestone: Number(r.milestone), laid_at: Number(r.laid_at), hatch_at: Number(r.hatch_at) });

/** My eggs, oldest hatch first. Fetches again on a Realtime insert and after notifyEggsChanged(). */
export function useEggs(): Live<EggRow[]> {
  const session = useSessionState();
  const owner = session.userId;
  const live = useLive(
    async (client) => {
      const res = await client.from('eggs').select('*').eq('owner_id', owner!).order('hatch_at', { ascending: true });
      return ((unwrap(res, 'load eggs') as EggRow[] | null) ?? []).map(toEgg);
    },
    [owner],
    {
      initial: NO_EGGS,
      enabled: !!owner,
      channel: (client, onChange): RealtimeChannel =>
        client
          .channel(uniqueChannelName('eggs'))
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'eggs', filter: `owner_id=eq.${owner}` }, () =>
            onChange(),
          ),
      refetchOn: (refetch) => {
        eggListeners.add(refetch);
        return () => {
          eggListeners.delete(refetch);
        };
      },
    },
  );
  if (!owner && session.loading) return { ...live, loading: true };
  return live;
}

// ---------------------------------------------------------------------------------------------
// useEggSweeper
// ---------------------------------------------------------------------------------------------

/** Insert one row. 23505 = another tab did it first. Returns true when this call inserted it. */
async function insertRow(table: 'eggs' | 'pigeons', row: object, what: string): Promise<boolean> {
  const res = await requireClient().from(table).insert(row);
  if (!res.error) return true;
  if (isUniqueViolation(res.error)) return false;
  throw toContractError(res.error, what);
}

/**
 * Mount once in the signed-in shell. Lays an egg when a pigeon reaches a new multiple of 5 delivered
 * deliveries, and hatches the chick when an egg is due. Fires on load, on a data change and on a
 * timer for the next hatch or the next landing. `onHatched` runs only when this tab inserted the
 * chick. Errors are logged, never thrown.
 */
export function useEggSweeper(opts?: { onHatched?: (chick: PigeonRow, parent: PigeonRow) => void }): void {
  const session = useSessionState();
  const userId = session.userId;
  const pigeons = usePigeons();
  const flights = useMyFlights();
  const eggs = useEggs();
  const clock = useClock();
  const [tick, setTick] = useState(0);
  const inFlight = useRef(new Set<string>());
  const attemptedAt = useRef(new Map<string, number>());
  const onHatchedRef = useRef(opts?.onHatched);
  useEffect(() => {
    onHatchedRef.current = opts?.onHatched;
  });

  useEffect(() => {
    if (!userId || pigeons.loading || flights.loading || eggs.loading) return;
    if (pigeons.error || flights.error || eggs.error) return;
    const nowMs = now();
    let retryAt: number | null = null;
    // Run `job` once at a time for a key, and not again within SWEEP_RETRY_MS.
    const attempt = (key: string, job: () => Promise<void>) => {
      if (inFlight.current.has(key)) return;
      const last = attemptedAt.current.get(key);
      if (last != null && realNow() - last < SWEEP_RETRY_MS) {
        const at = last + SWEEP_RETRY_MS;
        retryAt = retryAt == null ? at : Math.min(retryAt, at);
        return;
      }
      inFlight.current.add(key);
      attemptedAt.current.set(key, realNow());
      void job()
        .catch((e) => {
          if (!(e instanceof ContractError && e.code === 'offline')) console.error('egg sweeper failed', key, e);
        })
        .finally(() => inFlight.current.delete(key));
    };

    // Lay.
    const mine = pigeons.data.filter((p) => p.owner_id === userId);
    const counts = deliveryCounts(flights.data, mine.map((p) => p.id), nowMs);
    const flightList = flights.data.map((r) => r.flight);
    const toLay = [...eggsToLay(mine, counts, eggs.data), ...marriageEggsToLay(mine, flightList, eggs.data, nowMs)];
    for (const { parent, milestone } of toLay) {
      attempt(`egg:${parent.id}:${milestone}`, async () => {
        await insertRow('eggs', eggInsert(parent, milestone, now()), 'lay egg');
        notifyEggsChanged();
      });
    }

    // Hatch.
    const waiting = unhatchedEggs(eggs.data, pigeons.data);
    let nextAt: number | null = null;
    for (const egg of waiting) {
      if (nowMs < egg.hatch_at) {
        nextAt = nextAt == null ? egg.hatch_at : Math.min(nextAt, egg.hatch_at);
        continue;
      }
      const parent = pigeons.data.find((p) => p.id === egg.parent_pigeon_id);
      if (!parent) continue;
      attempt(`chick:${egg.id}`, async () => {
        const row = chickInsert(egg, parent);
        const inserted = await insertRow('pigeons', row, 'hatch egg');
        notifyPigeonsChanged();
        if (inserted) {
          const chick = { ...row, skin: null, lure_id: null, created_at: new Date(now()).toISOString() } as PigeonRow;
          onHatchedRef.current?.(chick, parent);
        }
      });
    }

    // Next landing of a delivery of mine: the count can reach a multiple of 5.
    const ids = new Set(mine.map((p) => p.id));
    for (const { flight } of flights.data) {
      if (flight.kind !== 'delivery' || !flight.pigeonId || !ids.has(flight.pigeonId)) continue;
      // A delivered landing can reach a multiple of 5; a marriage sends an egg home.
      if ((flight.outcome === 'delivered' || isMarried(flight)) && flight.arrivesAt > nowMs) {
        nextAt = nextAt == null ? flight.arrivesAt : Math.min(nextAt, flight.arrivesAt);
      }
    }

    let delay: number | null = nextAt != null ? realDelayUntil(nextAt, nowMs, clock.mult) : null;
    if (retryAt != null) {
      const r = Math.max(retryAt - realNow(), 0) + 100;
      delay = delay == null ? r : Math.min(delay, r);
    }
    if (delay == null) return;
    const timer = setTimeout(() => setTick((t) => t + 1), delay);
    return () => clearTimeout(timer);
  }, [
    userId,
    pigeons.data,
    pigeons.loading,
    pigeons.error,
    flights.data,
    flights.loading,
    flights.error,
    eggs.data,
    eggs.loading,
    eggs.error,
    clock,
    tick,
  ]);
}
