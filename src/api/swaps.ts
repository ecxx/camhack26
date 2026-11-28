// Scroll swaps (owner U2 for the DB steps; planning is U1). TECH.md §8.9, INTERFACE.md §15.
// - useSwaps: live flight_swaps rows for a list of flights.
// - storeSwaps: after new flights are inserted, plan a swap for each one and insert the row.
// A swap error never fails a send or an unsend: storeSwaps logs it and returns.

import { useMemo, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { now } from '../clock';
import { effectiveEnd, type Flight } from '../engine';
import {
  flightRecFromRow,
  planSwap,
  type FlightRec,
  type FlightRow,
  type FlightSwapRow,
  type Live,
} from './contract';
import { isUniqueViolation, requireClient, uniqueChannelName, unwrap, useLive, useSessionState } from './internal';

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

/** A flight_swaps row with `at` as a number (bigint columns can arrive as strings). */
export function normalizeSwap(row: FlightSwapRow): FlightSwapRow {
  return { flight_a: row.flight_a, flight_b: row.flight_b, at: Number(row.at), near_label: row.near_label ?? '' };
}

const swapKey = (s: FlightSwapRow) => `${s.flight_a}:${s.flight_b}`;

/** Pure. Rows that `rows` adds to `prev` (by pair). Returns `prev` itself when nothing is new. */
export function mergeSwaps(prev: readonly FlightSwapRow[], rows: readonly FlightSwapRow[]): FlightSwapRow[] {
  const known = new Set(prev.map(swapKey));
  const added: FlightSwapRow[] = [];
  for (const r of rows) {
    const n = normalizeSwap(r);
    if (known.has(swapKey(n))) continue;
    known.add(swapKey(n));
    added.push(n);
  }
  return added.length === 0 ? (prev as FlightSwapRow[]) : [...prev, ...added];
}

/**
 * Pure. The flights that the new flight can swap with (TECH 8.9). Keep a flight of the conversation only if:
 * - its kind is delivery or intercept;
 * - it is in the air at nowMs (it ends at its effective end, which counts an interceptor);
 * - it has no swap row (`swappedIds`);
 * - it is not the new flight;
 * - its message_id is not the message_id of the new flight (siblings of a group, intercepts of one unsend).
 */
export function swapCandidates(
  newRec: FlightRec,
  conversationRecs: readonly FlightRec[],
  swappedIds: ReadonlySet<string>,
  nowMs: number,
): Flight[] {
  const all = conversationRecs.map((r) => r.flight);
  return conversationRecs
    .filter((r) => {
      const f = r.flight;
      return (
        (f.kind === 'delivery' || f.kind === 'intercept') &&
        f.id !== newRec.flight.id &&
        !swappedIds.has(f.id) &&
        r.meta.messageId !== newRec.meta.messageId &&
        f.departsAt <= nowMs &&
        nowMs < effectiveEnd(f, all)
      );
    })
    .map((r) => r.flight);
}

// ---------------------------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------------------------

/** The swap rows of some flights, read with two queries (flight_a, flight_b). */
export async function fetchSwapsFor(client: SupabaseClient, flightIds: readonly string[]): Promise<FlightSwapRow[]> {
  if (flightIds.length === 0) return [];
  const ids = [...flightIds];
  const [a, b] = await Promise.all([
    client.from('flight_swaps').select('*').in('flight_a', ids),
    client.from('flight_swaps').select('*').in('flight_b', ids),
  ]);
  const rowsA = (unwrap(a, 'load swaps') as FlightSwapRow[] | null) ?? [];
  const rowsB = (unwrap(b, 'load swaps') as FlightSwapRow[] | null) ?? [];
  return mergeSwaps([], [...rowsA, ...rowsB]);
}

async function storeSwapsUnsafe(newRecs: readonly FlightRec[]): Promise<void> {
  const client = requireClient();
  const byConversation = new Map<string, FlightRec[]>();
  for (const r of newRecs) {
    const c = r.meta.conversationId;
    if (!c || (r.flight.kind !== 'delivery' && r.flight.kind !== 'intercept')) continue;
    byConversation.set(c, [...(byConversation.get(c) ?? []), r]);
  }
  for (const [conversationId, recs] of byConversation) {
    const rows =
      (unwrap(await client.from('flights').select('*').eq('conversation_id', conversationId), 'load flights') as
        | FlightRow[]
        | null) ?? [];
    const all = rows.map(flightRecFromRow);
    const swapped = new Set<string>();
    for (const s of await fetchSwapsFor(client, all.map((r) => r.flight.id))) {
      swapped.add(s.flight_a);
      swapped.add(s.flight_b);
    }
    const children = all.filter((r) => r.flight.kind === 'intercept').map((r) => r.flight);
    for (const rec of recs) {
      if (swapped.has(rec.flight.id)) continue;
      const others = swapCandidates(rec, all, swapped, now());
      const row = planSwap(rec.flight, others, children);
      if (!row) continue;
      const res = await client.from('flight_swaps').insert(row);
      if (res.error) {
        // 23505: another swap took one of the two flights first. Not an error.
        if (isUniqueViolation(res.error)) continue;
        throw res.error;
      }
      swapped.add(row.flight_a);
      swapped.add(row.flight_b);
    }
  }
}

/**
 * For each new delivery or intercept flight: find a swap with the other flights in the air of the
 * conversation and insert the flight_swaps row. Never throws: an error is logged (no toast).
 */
export async function storeSwaps(newRecs: readonly FlightRec[]): Promise<void> {
  try {
    await storeSwapsUnsafe(newRecs);
  } catch (e) {
    console.error('storeSwaps failed (the send is not affected)', e);
  }
}

// ---------------------------------------------------------------------------------------------
// useSwaps
// ---------------------------------------------------------------------------------------------

const NO_SWAPS: FlightSwapRow[] = [];

/** Live flight_swaps rows where flight_a or flight_b is in `flightIds` (INTERFACE §15). */
export function useSwaps(flightIds: readonly string[]): Live<FlightSwapRow[]> {
  const me = useSessionState().userId;
  const key = useMemo(() => [...new Set(flightIds)].sort().join(','), [flightIds]);
  const idsRef = useRef<ReadonlySet<string>>(new Set());
  idsRef.current = useMemo(() => new Set(key ? key.split(',') : []), [key]);
  return useLive(
    (client) => fetchSwapsFor(client, key ? key.split(',') : []),
    [key, me],
    {
      initial: NO_SWAPS,
      enabled: !!me && key !== '',
      channel: (client, onChange) =>
        client.channel(uniqueChannelName('flight-swaps')).on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'flight_swaps' },
          (payload) => {
            const row = payload.new as FlightSwapRow | undefined;
            if (row && typeof row.flight_a === 'string' && typeof row.flight_b === 'string') {
              if (idsRef.current.has(row.flight_a) || idsRef.current.has(row.flight_b)) {
                onChange((prev) => mergeSwaps(prev, [row]));
              }
            } else onChange();
          },
        ),
    },
  );
}
