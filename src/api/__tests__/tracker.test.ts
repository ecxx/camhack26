import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ContractError, getTracker } from '../contract';
import { setClientForTests } from '../internal';
import { trackerFromRpc, type TrackerRpcResult } from '../tracker';

const row = {
  id: '11111111-1111-1111-1111-111111111111',
  kind: 'delivery' as const,
  pigeon_id: 'p1',
  from_user: 'u1',
  to_user: 'u2',
  seed: 's',
  path: [[0, 52], [-3, 55]] as [number, number][],
  timeline: [],
  departs_at: 1000,
  arrives_at: 5000,
  outcome: 'delivered' as const,
  distance_km: 400,
  payload_mult: 1,
  rain_mm: 0,
  damage: 0,
  origin_lat: 52,
  origin_lng: 0,
  dest_lat: 55,
  dest_lng: -3,
  caught_at: null,
  catch_km: null,
  parent_flight_id: null,
  created_at: '2026-01-01T00:00:00Z',
};
const raw: TrackerRpcResult = {
  flight: row as unknown as TrackerRpcResult['flight'],
  children: [{ ...row, id: 'c1', kind: 'intercept', parent_flight_id: row.id, caught_at: 3000, catch_km: 100 }] as unknown as TrackerRpcResult['children'],
  swap: { at: 2000, near_label: 'York' },
  from_label: 'Cambridge',
  to_label: 'Edinburgh',
  pigeon: { name: 'Gary', personality: 'chaotic' },
  clock: { world_id: 'main', anchor_real: '10', anchor_virtual: '20', mult: 60 },
  server_now: '1700000000000',
};

const fake = (res: { data: unknown; error: unknown } | Error) => {
  const rpc = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  });
  setClientForTests({ rpc } as unknown as SupabaseClient);
  return rpc;
};

afterEach(() => setClientForTests(undefined));

describe('trackerFromRpc', () => {
  it('maps the RPC JSON', () => {
    const p = trackerFromRpc(raw);
    expect(p.flight.departsAt).toBe(1000);
    expect(p.children[0].parentFlightId).toBe(row.id);
    expect(p.children[0].caughtAt).toBe(3000);
    expect(p.swap).toEqual({ at: 2000, nearLabel: 'York' });
    expect(p.fromLabel).toBe('Cambridge');
    expect(p.pigeon?.name).toBe('Gary');
    expect(p.clock?.mult).toBe(60);
    expect(p.serverNow).toBe(1_700_000_000_000);
  });
  it('handles null swap, pigeon, clock and children', () => {
    const p = trackerFromRpc({ ...raw, children: null, swap: null, pigeon: null, clock: null, from_label: null });
    expect(p).toMatchObject({ children: [], swap: null, pigeon: null, clock: null, fromLabel: null });
  });
});

describe('getTracker', () => {
  it('calls get_tracker with p_flight_id', async () => {
    const rpc = fake({ data: raw, error: null });
    const p = await getTracker(row.id);
    expect(rpc).toHaveBeenCalledWith('get_tracker', { p_flight_id: row.id });
    expect(p?.flight.id).toBe(row.id);
  });
  it('returns null for an unknown id', async () => {
    fake({ data: null, error: null });
    expect(await getTracker('x')).toBeNull();
  });
  it('is offline without a client', async () => {
    setClientForTests(null);
    await expect(getTracker('x')).rejects.toMatchObject({ code: 'offline' });
  });
  it('maps errors to network', async () => {
    fake({ data: null, error: { message: 'boom' } });
    const err = await getTracker('x').catch((e) => e);
    expect(err).toBeInstanceOf(ContractError);
    expect(err.code).toBe('network');
  });
});
