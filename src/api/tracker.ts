// Public parcel tracker RPC (TECH 8.5). contract.ts delegates getTracker to this file.
// No sign-in is needed: get_tracker is granted to anon. No message body is ever in the payload.

import type { Personality } from '../engine';
import { ContractError, flightFromRow, type ClockRow, type FlightCoreRow, type TrackerPayload } from './contract';
import { getClient, toContractError } from './internal';

/** JSON shape of public.get_tracker(p_flight_id) (see 0002_rls.sql). */
export interface TrackerRpcResult {
  flight: FlightCoreRow;
  children: FlightCoreRow[] | null;
  swap: { at: number | string; near_label: string } | null;
  from_label: string | null;
  to_label: string | null;
  pigeon: { name: string; personality: Personality } | null;
  clock: ClockRow | null;
  server_now: number | string;
}

/** Pure mapping of the RPC JSON to the contract payload. */
export function trackerFromRpc(raw: TrackerRpcResult): TrackerPayload {
  return {
    flight: flightFromRow(raw.flight),
    children: (raw.children ?? []).map(flightFromRow),
    swap: raw.swap ? { at: Number(raw.swap.at), nearLabel: raw.swap.near_label } : null,
    fromLabel: raw.from_label ?? null,
    toLabel: raw.to_label ?? null,
    pigeon: raw.pigeon ?? null,
    clock: raw.clock ?? null,
    serverNow: Number(raw.server_now),
  };
}

export async function getTrackerImpl(flightId: string): Promise<TrackerPayload | null> {
  const client = getClient();
  if (!client) throw new ContractError('offline', 'no Supabase client (missing env vars)');
  let data: unknown;
  try {
    const res = await client.rpc('get_tracker', { p_flight_id: flightId });
    if (res.error) throw res.error;
    data = res.data;
  } catch (e) {
    throw toContractError(e, 'get_tracker');
  }
  if (data == null || typeof data !== 'object' || !('flight' in data) || !(data as TrackerRpcResult).flight) return null;
  return trackerFromRpc(data as TrackerRpcResult);
}
