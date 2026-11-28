// Seeds and feeding (owner U2). INTERFACE.md §11.1, TECH.md §8.6.
// The balance is derived on the server (RPC seed_balance). There is no counter.

import { useEffect, useState } from 'react';
import { now, useClock } from '../clock';
import {
  ContractError,
  FEED_COST_SEEDS,
  toVirtualMs,
  type Live,
  type PigeonRow,
  type SeedSpendKind,
} from './contract';
import { onFlightInsert, useMyFlights } from './flights';
import { notifyPigeonsChanged } from './pigeons';
import { requireClient, requireUserId, toContractError, unwrap, useLive, useSessionState } from './internal';
import { realDelayUntil } from './receipts';
import type { SupabaseClient } from '@supabase/supabase-js';

const seedListeners = new Set<() => void>();
/** Tell the seed balance hooks to fetch again (after a spend or a purchase). */
export const notifySeedsChanged = () => seedListeners.forEach((l) => l());

async function rpcBalance(client: SupabaseClient): Promise<number> {
  const res = await client.rpc('seed_balance');
  const n = Number(unwrap(res, 'seed balance'));
  return Number.isFinite(n) ? n : 0;
}

/** The derived seed balance (RPC seed_balance). */
export async function getSeedBalance(): Promise<number> {
  const client = requireClient();
  await requireUserId(client);
  return rpcBalance(client);
}

/**
 * My seed balance. Fetches again when a flight is inserted, after a spend, and when a return of
 * mine lands (a timer for the next landing of a return with to_user = me).
 */
export function useSeedBalance(): Live<number> {
  const session = useSessionState();
  const userId = session.userId;
  const flights = useMyFlights();
  const clock = useClock();
  const [tick, setTick] = useState(0);

  const live = useLive((client) => rpcBalance(client), [userId], {
    initial: 0,
    enabled: !!userId,
    refetchOn: (refetch) => {
      const offFlights = onFlightInsert(() => refetch());
      seedListeners.add(refetch);
      return () => {
        offFlights();
        seedListeners.delete(refetch);
      };
    },
  });
  const refetch = live.refetch;

  useEffect(() => {
    if (!userId) return;
    const t = now();
    let next: number | null = null;
    for (const r of flights.data) {
      if (r.flight.kind !== 'return' || r.meta.toUser !== userId || r.flight.arrivesAt <= t) continue;
      if (next == null || r.flight.arrivesAt < next) next = r.flight.arrivesAt;
    }
    if (next == null) return;
    const timer = setTimeout(() => {
      void refetch();
      setTick((x) => x + 1);
    }, realDelayUntil(next, t, clock.mult));
    return () => clearTimeout(timer);
  }, [userId, flights.data, clock, tick, refetch]);

  return live;
}

/**
 * Insert a seed_spend row. A balance below the amount gives 'invalid' (the client checks first;
 * the server trigger answers 23514, which maps to 'invalid' too).
 */
export async function spendSeeds(kind: SeedSpendKind, amount: number): Promise<void> {
  if (!Number.isInteger(amount) || amount <= 0) throw new ContractError('invalid', 'amount must be a positive integer');
  const client = requireClient();
  await requireUserId(client);
  const balance = await rpcBalance(client);
  if (balance < amount) throw new ContractError('invalid', `not enough seeds: have ${balance}, need ${amount}`);
  const res = await client.from('seed_spend').insert({ kind, amount, at: toVirtualMs(now()) });
  if (res.error) throw toContractError(res.error, 'spend seeds');
  notifySeedsChanged();
}

/**
 * Feed a pigeon: spend FEED_COST_SEEDS (kind 'feed'), then set fed_at = now().
 * Checks that the pigeon is mine first, so a seed is never spent on a pigeon of someone else.
 */
export async function feedPigeon(pigeonId: string): Promise<PigeonRow> {
  const client = requireClient();
  const userId = await requireUserId(client);
  const own = unwrap(
    await client.from('pigeons').select('*').eq('id', pigeonId).maybeSingle(),
    'load pigeon',
  ) as PigeonRow | null;
  if (!own || own.owner_id !== userId) throw new ContractError('forbidden', 'not my pigeon, or no such pigeon');
  await spendSeeds('feed', FEED_COST_SEEDS);
  const res = await client
    .from('pigeons')
    .update({ fed_at: toVirtualMs(now()) })
    .eq('id', pigeonId)
    .select('*');
  const rows = (unwrap(res, 'feed pigeon') as PigeonRow[] | null) ?? [];
  // RLS hides a pigeon of another owner from the UPDATE: zero rows, no error.
  if (rows.length === 0) throw new ContractError('forbidden', 'the feed was not saved (not my pigeon?)');
  notifyPigeonsChanged();
  return rows[0];
}
