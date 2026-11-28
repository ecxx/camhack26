// Jet lag in the flows (TECH 8.10, task 17). The planners take `jetLagged`; this module finds the value.
// sendMessage, retryDeliveries, unsendMessage and ensureReturnFlight call pigeonJetLagged before they plan.

import { getUsers } from './auth';
import { flightRecFromRow, isPigeonJetLagged, type FlightRec, type FlightRow } from './contract';
import { requireClient, unwrap } from './internal';

/** How many of the latest delivered deliveries of the pigeon to load (an intercepted one does not count). */
const RECENT_DELIVERIES = 3;

/**
 * true when the pigeon is jet lagged at departsAt (virtual ms).
 * `known` is the flights that the caller already has (for a return: the parent delivery). The helper adds
 * the latest delivered `delivery` flights of the pigeon from the database (RLS lets the owner read them),
 * their interceptors, and the `tz` of their sender and recipient.
 * Never rejects: a failed request gives false, because a jet lag error must not stop a send.
 */
export async function pigeonJetLagged(pigeonId: string, departsAt: number, known: readonly FlightRec[] = []): Promise<boolean> {
  try {
    const client = requireClient();
    const res = await client
      .from('flights')
      .select('*')
      .eq('pigeon_id', pigeonId)
      .eq('kind', 'delivery')
      .eq('outcome', 'delivered')
      .lte('arrives_at', departsAt)
      .order('arrives_at', { ascending: false })
      .limit(RECENT_DELIVERIES);
    const rows = (unwrap(res, 'load pigeon deliveries') as FlightRow[] | null) ?? [];

    const byId = new Map<string, FlightRec>();
    for (const r of known) byId.set(r.flight.id, r);
    for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, flightRecFromRow(row));

    // An intercepted delivery does not count (isPigeonJetLagged looks for its interceptor in the list).
    const deliveryIds = [...byId.values()]
      .filter((r) => r.flight.kind === 'delivery' && r.flight.pigeonId === pigeonId)
      .map((r) => r.flight.id);
    if (deliveryIds.length === 0) return false;
    const childRes = await client.from('flights').select('*').eq('kind', 'intercept').in('parent_flight_id', deliveryIds);
    for (const row of (unwrap(childRes, 'load interceptors') as FlightRow[] | null) ?? []) {
      if (!byId.has(row.id)) byId.set(row.id, flightRecFromRow(row));
    }

    const recs = [...byId.values()];
    const userIds = new Set<string>();
    for (const r of recs) {
      if (r.flight.kind !== 'delivery' || r.flight.pigeonId !== pigeonId) continue;
      if (r.meta.fromUser) userIds.add(r.meta.fromUser);
      if (r.meta.toUser) userIds.add(r.meta.toUser);
    }
    const users = await getUsers([...userIds]);
    const tzByUser: Record<string, string> = {};
    for (const u of users) if (u.tz) tzByUser[u.id] = u.tz;
    return isPigeonJetLagged(pigeonId, recs, tzByUser, departsAt);
  } catch (e) {
    console.warn(`jet lag check failed for pigeon ${pigeonId}; flying without jet lag`, e);
    return false;
  }
}
