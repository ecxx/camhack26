// Breadcrumbs and wild pigeons (owner U2). INTERFACE.md, TECH.md §8.6.
// A lure is a wild flight to my loft. When the flight is delivered, a wild pigeon joins my loft.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { now, realNow, useClock } from '../clock';
import { wildPersonality, type Flight } from '../engine';
import {
  BREADCRUMB_COST_SEEDS,
  ContractError,
  newId,
  planWildFlight,
  toVirtualMs,
  type FlightRec,
  type Live,
  type LureRow,
  type PigeonRow,
} from './contract';
import { createFlight, onFlightInsert, useMyFlights } from './flights';
import {
  getSessionState,
  isUniqueViolation,
  requireClient,
  requireUserId,
  toContractError,
  unwrap,
  useLive,
  useSessionState,
} from './internal';
import { STARTER_SPEED_KMH, notifyPigeonsChanged, usePigeons } from './pigeons';
import { realDelayUntil, SWEEP_RETRY_MS } from './receipts';
import { spendSeeds } from './seeds';

/** Names of wild pigeons. At most 24 characters each (DB check). */
export const WILD_NAMES: readonly string[] = [
  'Brenda',
  'Colin',
  'Doris',
  'Ferris',
  'Gizmo',
  'Hector',
  'Mavis',
  'Norman',
  'Pip',
  'Roland',
  'Sybil',
  'Trevor',
  'Wilf',
  'Old Bill',
  'Crumb Thief',
  'Sir Loin',
];

// ---------------------------------------------------------------------------------------------
// Change notification (the lure list is fetched again after a scatter)
// ---------------------------------------------------------------------------------------------

const lureListeners = new Set<() => void>();
const notifyLuresChanged = () => lureListeners.forEach((l) => l());

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

/** Pure. A stable 32-bit hash of a string (FNV-1a). */
function hashOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Pure. The name of the wild pigeon of a lure. The same lure id gives the same name in each tab. */
export function wildPigeonName(lureId: string): string {
  return WILD_NAMES[hashOf(lureId) % WILD_NAMES.length];
}

export type LureState = 'out' | 'arrived' | 'lost';

/** Pure. 'out' until the flight lands (or when the flight is unknown), then 'arrived' or 'lost'. */
export function lureState(flight: Flight | null, nowMs: number): LureState {
  if (!flight || nowMs < flight.arrivesAt) return 'out';
  return flight.outcome === 'lost' ? 'lost' : 'arrived';
}

/** Pure. The pigeons insert row of the wild pigeon of a lure. */
export function wildPigeonInsert(lure: LureRow, flight: Flight, ownerId: string) {
  return {
    id: newId(),
    owner_id: ownerId,
    name: wildPigeonName(lure.id),
    personality: wildPersonality(lure.id),
    base_speed_kmh: STARTER_SPEED_KMH,
    fed_at: toVirtualMs(flight.arrivesAt),
    source: 'wild' as const,
    lure_id: lure.id,
  };
}

// ---------------------------------------------------------------------------------------------
// Scatter
// ---------------------------------------------------------------------------------------------

/**
 * Scatter breadcrumbs. Steps, in this order: spend the seeds ('invalid' when the balance is too low,
 * then nothing else is inserted), plan the wild flight, insert the flight, insert the lure.
 */
export async function scatterBreadcrumbs(): Promise<{ lure: LureRow; flight: FlightRec }> {
  const client = requireClient();
  const me = await requireUserId(client);
  const profile = getSessionState().profile;
  if (!profile) throw new ContractError('not_signed_in', 'no profile: finish the sign-up first');

  const id = newId(); // flight id = lure id
  await spendSeeds('breadcrumbs', BREADCRUMB_COST_SEEDS);

  const departsAt = toVirtualMs(now());
  const wild = await planWildFlight({ id, ownerHome: [profile.home_lng, profile.home_lat], departsAt });
  const flight = await createFlight(wild, { toUser: me, fromUser: null, conversationId: null });

  // The lure needs the flight row first (RLS).
  const row: LureRow = { id, user_id: me, placed_at: departsAt, flight_id: id };
  const res = await client.from('lures').insert(row);
  if (res.error && !isUniqueViolation(res.error)) throw toContractError(res.error, 'insert lure');
  notifyLuresChanged();
  return { lure: row, flight };
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

export interface LureView {
  lure: LureRow;
  flight: FlightRec | null;
}

const NO_LURES: LureRow[] = [];

async function selectLures(client: SupabaseClient, userId: string): Promise<LureRow[]> {
  const res = await client.from('lures').select('*').eq('user_id', userId).order('placed_at', { ascending: false });
  return (unwrap(res, 'load lures') as LureRow[] | null) ?? [];
}

/** Pure. Join lures with their flights. Newest lure first. */
export function joinLures(lures: readonly LureRow[], flights: readonly FlightRec[]): LureView[] {
  const byId = new Map(flights.map((f) => [f.flight.id, f]));
  return [...lures]
    .sort((a, b) => b.placed_at - a.placed_at)
    .map((lure) => ({ lure, flight: byId.get(lure.flight_id) ?? null }));
}

/** My lures with their flights, newest first. Fetches again after my own scatter. */
export function useLures(): Live<LureView[]> {
  const session = useSessionState();
  const userId = session.userId;
  const flights = useMyFlights();
  const lures = useLive((client) => selectLures(client, userId!), [userId], {
    initial: NO_LURES,
    enabled: !!userId,
    refetchOn: (refetch) => {
      lureListeners.add(refetch);
      // A scatter in another tab: its wild flight arrives by Realtime before the lure is visible here.
      const offFlights = onFlightInsert((rec) => {
        if (rec.flight.kind === 'wild') void refetch();
      });
      return () => {
        lureListeners.delete(refetch);
        offFlights();
      };
    },
  });
  const data = useMemo(() => joinLures(lures.data, flights.data), [lures.data, flights.data]);
  const refetchLures = lures.refetch;
  const refetchFlights = flights.refetch;
  const refetch = useMemo(
    () => async () => {
      await Promise.all([refetchLures(), refetchFlights()]);
    },
    [refetchLures, refetchFlights],
  );
  return {
    data,
    loading: lures.loading || flights.loading,
    error: lures.error ?? (flights.error?.code === 'not_signed_in' ? null : flights.error),
    refetch,
  };
}

/** Insert the wild pigeon of a lure. Returns the row, or null when another tab did it first (23505). */
async function insertWildPigeon(lure: LureRow, flight: Flight, ownerId: string): Promise<PigeonRow | null> {
  const client = requireClient();
  const row = wildPigeonInsert(lure, flight, ownerId);
  const res = await client.from('pigeons').insert(row).select('*');
  if (res.error) {
    if (isUniqueViolation(res.error)) return null;
    throw toContractError(res.error, 'insert wild pigeon');
  }
  notifyPigeonsChanged();
  return ((res.data as PigeonRow[] | null) ?? [])[0] ?? (row as unknown as PigeonRow);
}

export interface LureSweeperOptions {
  /** Called when THIS tab inserted the wild pigeon. */
  onArrived?: (pigeon: PigeonRow) => void;
  /** Called once per lost lure when the loss shows while the app is open. */
  onLost?: (lure: LureRow) => void;
}

/**
 * Mount once in the shell. Inserts the wild pigeon of each lure that landed 'delivered', on load, on
 * a list change and on a timer for the next landing. Lost lures give no pigeon and no refund.
 * Errors are logged, never thrown.
 */
export function useLureSweeper(opts: LureSweeperOptions = {}): void {
  const session = useSessionState();
  const userId = session.userId;
  const lures = useLures();
  const pigeons = usePigeons();
  const clock = useClock();
  const [tick, setTick] = useState(0);
  const inFlight = useRef(new Set<string>());
  const attemptedAt = useRef(new Map<string, number>());
  const seen = useRef(new Set<string>()); // lost lures that are known
  const firstDone = useRef(false);
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(() => {
    if (!userId || lures.loading || pigeons.loading) return;
    const t = now();
    const have = new Set(pigeons.data.map((p) => p.lure_id).filter((x): x is string => !!x));
    let next: number | null = null;
    let retryAt: number | null = null;

    for (const { lure, flight: rec } of lures.data) {
      const flight = rec?.flight ?? null;
      if (!flight) continue;
      const state = lureState(flight, t);
      if (state === 'out') {
        if (next == null || flight.arrivesAt < next) next = flight.arrivesAt;
        continue;
      }
      if (state === 'lost') {
        if (!seen.current.has(lure.id)) {
          seen.current.add(lure.id);
          if (firstDone.current) optsRef.current.onLost?.(lure);
        }
        continue;
      }
      if (have.has(lure.id) || inFlight.current.has(lure.id)) continue;
      const last = attemptedAt.current.get(lure.id);
      if (last != null && realNow() - last < SWEEP_RETRY_MS) {
        const at = last + SWEEP_RETRY_MS;
        retryAt = retryAt == null ? at : Math.min(retryAt, at);
        continue;
      }
      inFlight.current.add(lure.id);
      attemptedAt.current.set(lure.id, realNow());
      void insertWildPigeon(lure, flight, userId)
        .then((p) => {
          if (p) optsRef.current.onArrived?.(p);
        })
        .catch((e) => console.error('lure sweeper: insert wild pigeon failed', lure.id, e))
        .finally(() => inFlight.current.delete(lure.id));
    }
    firstDone.current = true;

    let delay: number | null = null;
    if (next != null) delay = realDelayUntil(next, t, clock.mult);
    if (retryAt != null) {
      const r = Math.max(retryAt - realNow(), 0) + 100;
      delay = delay == null ? r : Math.min(delay, r);
    }
    if (delay == null) return;
    const timer = setTimeout(() => setTick((x) => x + 1), delay);
    return () => clearTimeout(timer);
  }, [userId, lures.data, lures.loading, pigeons.data, pigeons.loading, clock, tick]);
}
