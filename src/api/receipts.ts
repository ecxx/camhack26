// Receipts (owner U2). INTERFACE.md §7.3 and §8.3, TECH.md §8.1.
//
// How the chat page uses this module, when a received message is shown:
//   1. await markRead(flightId)            // inserts flight_reads (idempotent)
//   2. await ensureReturnFlight(flightId)  // creates the return at once (read_at)
// or call markReadAndReturn(flightId), which does both and never throws.
// useReturnSweeper() (app root) creates the other returns: timeout, lost, caught, chaser.
//
// Flights are insert-only. This module only inserts flight_reads rows and return flights.

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { now, realNow, useClock } from '../clock';
import { isMarried, kmAt, type Flight } from '../engine';
import {
  ContractError,
  flightRecFromRow,
  newId,
  pigeonSpecFromRow,
  planReturnFlight,
  RETURN_WAIT_MS,
  toVirtualMs,
  type FlightReadRow,
  type FlightRec,
  type FlightRow,
  type PigeonRow,
} from './contract';
import { createFlight, useMyFlights } from './flights';
import {
  isUniqueViolation,
  requireClient,
  requireUserId,
  toContractError,
  unwrap,
  useSessionState,
} from './internal';
import { pigeonJetLagged } from './jetlag';

// ---------------------------------------------------------------------------------------------
// Pure decisions (tested without React or a client)
// ---------------------------------------------------------------------------------------------

export type ReturnReason = 'read' | 'timeout' | 'lost' | 'caught' | 'chaser';

export interface ReturnDecision {
  reason: ReturnReason;
  /** Virtual ms from which the return is due. */
  dueAt: number;
  /** Virtual ms, integer: departs_at of the return (INTERFACE §7.3). */
  departsAt: number;
  /** km along the parent path where the return starts. undefined = end of the parent path. */
  fromKm?: number;
  /** Lost or caught pigeon: limps home. */
  limping: boolean;
}

/**
 * When and how the return of a parent flight departs, whatever the time is now. null when the parent
 * has no return (kinds `return` and `wild`).
 * - intercept (chaser): returns when it lands; a lost chaser limps home from the loss point.
 * - delivery caught by `interceptChild` (caughtAt set): returns from the catch point at caughtAt.
 * - delivery married (event 'married', not caught): no return, the pigeon retired.
 * - delivery lost: returns at arrivesAt from the loss point.
 * - delivery landed: departs at min(readAt, arrivesAt + RETURN_WAIT_MS); no read = the timeout.
 */
export function returnTiming(input: {
  parent: Flight;
  readAt: number | null;
  interceptChild: Flight | null;
}): ReturnDecision | null {
  const { parent, readAt, interceptChild } = input;
  if (parent.kind === 'intercept') {
    // A chaser that caught its target flies home from the catch point (TECH 8.3, INTERFACE 7.3).
    // The intercept flight keeps the full path, so do not wait for its arrivesAt.
    if (parent.caughtAt != null) {
      const caughtAt = parent.caughtAt;
      const fromKm = parent.catchKm ?? kmAt(parent, caughtAt, caughtAt).km;
      return { reason: 'chaser', dueAt: caughtAt, departsAt: toVirtualMs(caughtAt), fromKm, limping: false };
    }
    if (parent.outcome === 'lost') {
      const km = kmAt(parent, parent.arrivesAt).km;
      return { reason: 'lost', dueAt: parent.arrivesAt, departsAt: toVirtualMs(parent.arrivesAt), fromKm: km, limping: true };
    }
    return { reason: 'chaser', dueAt: parent.arrivesAt, departsAt: toVirtualMs(parent.arrivesAt), limping: false };
  }
  if (parent.kind !== 'delivery') return null;

  if (interceptChild && interceptChild.kind === 'intercept' && interceptChild.caughtAt != null) {
    const caughtAt = interceptChild.caughtAt;
    const fromKm = interceptChild.catchKm ?? kmAt(parent, caughtAt, caughtAt).km;
    return { reason: 'caught', dueAt: caughtAt, departsAt: toVirtualMs(caughtAt), fromKm, limping: true };
  }
  // A married pigeon retires: it never flies home (TECH 7).
  if (isMarried(parent)) return null;
  if (parent.outcome === 'lost') {
    const km = kmAt(parent, parent.arrivesAt).km;
    return { reason: 'lost', dueAt: parent.arrivesAt, departsAt: toVirtualMs(parent.arrivesAt), fromKm: km, limping: true };
  }
  const timeoutAt = parent.arrivesAt + RETURN_WAIT_MS;
  if (readAt != null && readAt <= timeoutAt) {
    const at = Math.max(readAt, parent.arrivesAt);
    return { reason: 'read', dueAt: at, departsAt: toVirtualMs(at), limping: false };
  }
  return { reason: 'timeout', dueAt: timeoutAt, departsAt: toVirtualMs(timeoutAt), limping: false };
}

/**
 * The return to create now, or null: not due yet, or a return exists already.
 * (The timeout is due from `arrivesAt + RETURN_WAIT_MS`, inclusive.)
 */
export function returnDue(
  parent: Flight,
  readAt: number | null,
  interceptChild: Flight | null,
  existingReturn: Flight | null,
  nowMs: number,
): ReturnDecision | null {
  if (existingReturn) return null;
  const t = returnTiming({ parent, readAt, interceptChild });
  return t && nowMs >= t.dueAt ? t : null;
}

export interface SweepPlan {
  /** Parent flight ids whose return is due now and missing. */
  due: string[];
  /** Virtual ms of the next return that becomes due, or null. */
  nextDueAt: number | null;
}

/**
 * Pure. Which of my flights need a return now, and when the next one becomes due.
 * Only flights where I am the sender or the recipient count (a group shows other flights too).
 */
export function sweepPlan(
  flights: readonly FlightRec[],
  reads: readonly FlightReadRow[],
  userId: string,
  nowMs: number,
): SweepPlan {
  const returns = new Set<string>();
  const chasers = new Map<string, Flight>();
  for (const r of flights) {
    const f = r.flight;
    if (f.kind === 'return' && f.parentFlightId) returns.add(f.parentFlightId);
    if (f.kind === 'intercept' && f.parentFlightId && f.caughtAt != null) chasers.set(f.parentFlightId, f);
  }
  const readAtOf = new Map(reads.map((r) => [r.flight_id, Number(r.read_at)]));
  const due: string[] = [];
  let nextDueAt: number | null = null;
  for (const r of flights) {
    const f = r.flight;
    if (f.kind !== 'delivery' && f.kind !== 'intercept') continue;
    if (r.meta.fromUser !== userId && r.meta.toUser !== userId) continue;
    if (returns.has(f.id)) continue;
    const t = returnTiming({ parent: f, readAt: readAtOf.get(f.id) ?? null, interceptChild: chasers.get(f.id) ?? null });
    if (!t) continue;
    if (nowMs >= t.dueAt) due.push(f.id);
    else if (nextDueAt == null || t.dueAt < nextDueAt) nextDueAt = t.dueAt;
  }
  return { due, nextDueAt };
}

// ---------------------------------------------------------------------------------------------
// markRead
// ---------------------------------------------------------------------------------------------

const readListeners = new Set<() => void>();

/** Return the flight_reads row of this flight, or insert it (read_at = now). On a 23505 race return the existing row. */
export async function markRead(flightId: string): Promise<FlightReadRow> {
  const client = requireClient();
  await requireUserId(client);
  // Select first: a plain insert on an existing row logs a 409 in the browser console.
  const existing = await client.from('flight_reads').select('*').eq('flight_id', flightId).maybeSingle();
  const existingRow = unwrap(existing, 'select read') as FlightReadRow | null;
  if (existingRow) return existingRow;
  const res = await client
    .from('flight_reads')
    .insert({ flight_id: flightId, read_at: toVirtualMs(now()) })
    .select('*')
    .single();
  let row: FlightReadRow | null;
  if (!res.error) {
    row = res.data as FlightReadRow;
  } else if (isUniqueViolation(res.error)) {
    const found = await client.from('flight_reads').select('*').eq('flight_id', flightId).maybeSingle();
    row = unwrap(found, 'select read') as FlightReadRow | null;
    if (!row) throw new ContractError('conflict', 'read exists but is not visible', { cause: res.error });
  } else {
    throw toContractError(res.error, 'mark read');
  }
  readListeners.forEach((l) => l());
  return row;
}

// ---------------------------------------------------------------------------------------------
// ensureReturnFlight
// ---------------------------------------------------------------------------------------------

interface ReturnContext {
  parent: FlightRec;
  readAt: number | null;
  interceptChild: Flight | null;
  existingReturn: FlightRec | null;
}

async function loadContext(client: SupabaseClient, parentId: string): Promise<ReturnContext | null> {
  const [p, kids, read] = await Promise.all([
    client.from('flights').select('*').eq('id', parentId).maybeSingle(),
    client.from('flights').select('*').eq('parent_flight_id', parentId),
    client.from('flight_reads').select('*').eq('flight_id', parentId).maybeSingle(),
  ]);
  const parentRow = unwrap(p, 'load parent flight') as FlightRow | null;
  if (!parentRow) return null;
  const children = ((unwrap(kids, 'load child flights') as FlightRow[] | null) ?? []).map(flightRecFromRow);
  const readRow = unwrap(read, 'load read') as FlightReadRow | null;
  return {
    parent: flightRecFromRow(parentRow),
    readAt: readRow ? Number(readRow.read_at) : null,
    interceptChild: children.find((c) => c.flight.kind === 'intercept' && c.flight.caughtAt != null)?.flight ?? null,
    existingReturn: children.find((c) => c.flight.kind === 'return') ?? null,
  };
}

/**
 * Create the return flight of a parent when it is due (INTERFACE §8.3). Returns the return as the DB
 * holds it (also when it exists already), or null when it is not due or I am not a party of the parent.
 * Either party can create it (RLS); the unique key (parent_flight_id, kind) keeps one.
 */
export function ensureReturnFlight(parentFlightId: string): Promise<FlightRec | null> {
  // Concurrent callers in this tab (chat open and the sweeper) share one run: no duplicate insert.
  const running = returnsInFlight.get(parentFlightId);
  if (running) return running;
  const run = ensureReturnFlightOnce(parentFlightId).finally(() => returnsInFlight.delete(parentFlightId));
  returnsInFlight.set(parentFlightId, run);
  return run;
}

const returnsInFlight = new Map<string, Promise<FlightRec | null>>();

async function ensureReturnFlightOnce(parentFlightId: string): Promise<FlightRec | null> {
  const client = requireClient();
  const userId = await requireUserId(client);
  const ctx = await loadContext(client, parentFlightId);
  if (!ctx) throw new ContractError('forbidden', 'no such flight, or it is not visible to me');
  const { parent } = ctx;
  if (parent.flight.kind !== 'delivery' && parent.flight.kind !== 'intercept') return null;
  if (ctx.existingReturn) return ctx.existingReturn;
  if (parent.meta.fromUser !== userId && parent.meta.toUser !== userId) return null;
  const decision = returnDue(parent.flight, ctx.readAt, ctx.interceptChild, null, now());
  if (!decision) return null;

  const pigeonId = parent.flight.pigeonId;
  if (!pigeonId) return null;
  const pigeonRes = await client.from('pigeons').select('*').eq('id', pigeonId).maybeSingle();
  const pigeonRow = unwrap(pigeonRes, 'load pigeon') as PigeonRow | null;
  if (!pigeonRow) throw new ContractError('forbidden', 'the pigeon of the flight is not visible');

  // The parent delivery is usually the flight that crossed the time zones, so the return is usually
  // jet lagged (TECH 8.10). Never rejects: a failed check gives false.
  const jetLagged = await pigeonJetLagged(pigeonId, decision.departsAt, [parent]);
  const planned = await planReturnFlight({
    id: newId(),
    parent: parent.flight,
    pigeon: pigeonSpecFromRow(pigeonRow),
    departsAt: decision.departsAt,
    fromKm: decision.fromKm,
    limping: decision.limping,
    jetLagged,
    // From the parent flight, never from pigeon_upgrades: the recipient cannot read the upgrades of the sender.
    upgrades: parent.flight.upgrades,
  });
  const flight: Flight = { ...planned, kind: 'return', parentFlightId: parent.flight.id };
  // The other party may have created the return while we planned (a cross-user race). Look again: a
  // plain insert on an existing (parent_flight_id, kind) logs a 409 in the browser console.
  const again = await client.from('flights').select('*').eq('parent_flight_id', parent.flight.id);
  const againRow = ((unwrap(again, 'recheck return') as FlightRow[] | null) ?? []).find((r) => r.kind === 'return');
  if (againRow) return flightRecFromRow(againRow);
  return createFlight(flight, {
    conversationId: parent.meta.conversationId,
    messageId: null,
    // The pigeon flies back from the recipient to the sender (INTERFACE §7.3).
    fromUser: parent.meta.toUser,
    toUser: parent.meta.fromUser,
  });
}

/** Page helper: markRead, then ensureReturnFlight. Errors are logged, never thrown. */
export async function markReadAndReturn(flightId: string): Promise<void> {
  try {
    await markRead(flightId);
    await ensureReturnFlight(flightId);
  } catch (e) {
    console.error('markReadAndReturn failed', e);
  }
}

// ---------------------------------------------------------------------------------------------
// useReturnSweeper
// ---------------------------------------------------------------------------------------------

/** Do not try the same parent again within this many real ms (success with null, or failure). */
export const SWEEP_RETRY_MS = 10_000;
const MAX_TIMER_MS = 60_000;

/** Real ms until virtual time `atMs` at clock multiplier `mult` (with a small margin). */
export const realDelayUntil = (atMs: number, nowMs: number, mult: number): number =>
  Math.min(Math.max((atMs - nowMs) / Math.max(mult, 1e-9), 0) + 100, MAX_TIMER_MS);

/**
 * Mount once at the app root. Creates the missing returns of my deliveries and intercepts when they
 * are due: on load, on each new flight, on a clock change and on a timer for the next due time.
 * Errors are logged, never thrown.
 */
export function useReturnSweeper(): void {
  const session = useSessionState();
  const userId = session.userId;
  const flights = useMyFlights();
  const clock = useClock();
  const [reads, setReads] = useState<FlightReadRow[]>([]);
  const [tick, setTick] = useState(0);
  const inFlight = useRef(new Set<string>());
  const attemptedAt = useRef(new Map<string, number>());
  const flightCount = flights.data.length;

  // Reads: on load, when the flight list grows, and after my own markRead.
  useEffect(() => {
    if (!userId) return;
    let disposed = false;
    const load = async () => {
      try {
        const client = requireClient();
        const res = await client.from('flight_reads').select('*');
        if (disposed) return;
        setReads(((unwrap(res, 'load reads') as FlightReadRow[] | null) ?? []).slice());
      } catch (e) {
        if (!(e instanceof ContractError && e.code === 'offline')) console.error('return sweeper: load reads failed', e);
      }
    };
    void load();
    readListeners.add(load);
    return () => {
      disposed = true;
      readListeners.delete(load);
    };
  }, [userId, flightCount]);

  useEffect(() => {
    if (!userId || flights.loading) return;
    const plan = sweepPlan(flights.data, reads, userId, now());
    let retryAt: number | null = null;
    for (const id of plan.due) {
      if (inFlight.current.has(id)) continue;
      const last = attemptedAt.current.get(id);
      if (last != null && realNow() - last < SWEEP_RETRY_MS) {
        const at = last + SWEEP_RETRY_MS;
        retryAt = retryAt == null ? at : Math.min(retryAt, at);
        continue;
      }
      inFlight.current.add(id);
      attemptedAt.current.set(id, realNow());
      void ensureReturnFlight(id)
        .catch((e) => console.error('return sweeper: ensureReturnFlight failed', id, e))
        .finally(() => inFlight.current.delete(id));
    }
    let delay: number | null = null;
    if (plan.nextDueAt != null) delay = realDelayUntil(plan.nextDueAt, now(), clock.mult);
    if (retryAt != null) {
      const r = Math.max(retryAt - realNow(), 0) + 100;
      delay = delay == null ? r : Math.min(delay, r);
    }
    if (delay == null) return;
    const timer = setTimeout(() => setTick((t) => t + 1), delay);
    return () => clearTimeout(timer);
  }, [userId, flights.data, flights.loading, reads, clock, tick]);
}
