// Per-pigeon upgrades (owner U1). HANDOFF-U1 3.5, INTERFACE.md.
// A purchase is one call to the RPC buy_upgrade (migration 0010). Each flight stores the upgrades
// of its pigeon at plan time (flights.upgrades), so no other user must read pigeon_upgrades.

import type { SupabaseClient } from '@supabase/supabase-js';
import { now } from '../clock';
import { normalizeUpgrades, type Flight, type UpgradeKind } from '../engine';
import type { IconName } from '../ui/Icon';
import { toVirtualMs, type Live } from './contract';
import { requireClient, requireUserId, toContractError, unwrap, useLive, useSessionState } from './internal';
import { notifySeedsChanged } from './seeds';

export type { UpgradeKind };

export interface UpgradeInfo {
  kind: UpgradeKind;
  /** Seeds. Keep the same as the case in buy_upgrade (migration 0010). */
  price: number;
  icon: IconName;
  /** true: the shop hides the name, the description and the price until the reveal. */
  secret: boolean;
}

export const UPGRADE_CATALOG: Record<UpgradeKind, UpgradeInfo> = {
  battery_pack: { kind: 'battery_pack', price: 40, icon: 'battery', secret: false },
  gov_drone: { kind: 'gov_drone', price: 500, icon: 'drone', secret: true },
};

/** localStorage key: the reveal animation played on this device. */
export const droneRevealKey = (pigeonId: string) => `cw.droneReveal.${pigeonId}`;

/**
 * Pure. true when a flight of the pigeon with gov_drone has departed (departsAt <= nowMs).
 * There is no "revealed" flag in the database.
 */
export function droneRevealed(pigeonId: string, flights: readonly Flight[], nowMs: number): boolean {
  return flights.some(
    (f) => f.pigeonId === pigeonId && f.departsAt <= nowMs && (f.upgrades?.includes('gov_drone') ?? false),
  );
}

const upgradeListeners = new Set<() => void>();
const notifyUpgradesChanged = () => upgradeListeners.forEach((l) => l());

/**
 * Buy an upgrade for one of my pigeons (RPC buy_upgrade). Errors:
 * 'invalid' (23514, too few seeds), 'conflict' (23505, already bought), 'forbidden' (42501, not my pigeon).
 * Calls notifySeedsChanged() after a purchase.
 */
export async function buyUpgrade(pigeonId: string, kind: UpgradeKind): Promise<void> {
  const client = requireClient();
  await requireUserId(client);
  // p_at: the virtual time of this tab. The server does not know the clock world of the client.
  const res = await client.rpc('buy_upgrade', { p_pigeon: pigeonId, p_kind: kind, p_at: Math.round(toVirtualMs(now())) });
  if (res.error) throw toContractError(res.error, 'buy upgrade');
  notifyUpgradesChanged();
  notifySeedsChanged();
}

async function fetchUpgrades(client: SupabaseClient): Promise<Record<string, UpgradeKind[]>> {
  const rows = unwrap(await client.from('pigeon_upgrades').select('pigeon_id, kind'), 'load upgrades') as
    | { pigeon_id: string; kind: string }[]
    | null;
  const byPigeon: Record<string, string[]> = {};
  for (const r of rows ?? []) (byPigeon[r.pigeon_id] ??= []).push(r.kind);
  return Object.fromEntries(Object.entries(byPigeon).map(([id, kinds]) => [id, normalizeUpgrades(kinds)]));
}

/** The upgrades of my pigeons. Key = pigeon id. Sorted kinds. Fetches again after a purchase. */
export function usePigeonUpgrades(): Live<Record<string, UpgradeKind[]>> {
  const session = useSessionState();
  const userId = session.userId;
  return useLive((client) => fetchUpgrades(client), [userId], {
    initial: {} as Record<string, UpgradeKind[]>,
    enabled: !!userId,
    refetchOn: (refetch) => {
      upgradeListeners.add(refetch);
      return () => {
        upgradeListeners.delete(refetch);
      };
    },
  });
}

/** For the flows: the upgrades of one of my pigeons, sorted. Returns [] if the request fails. */
export async function pigeonUpgrades(pigeonId: string): Promise<UpgradeKind[]> {
  try {
    const client = requireClient();
    const rows = unwrap(await client.from('pigeon_upgrades').select('kind').eq('pigeon_id', pigeonId), 'load upgrades') as
      | { kind: string }[]
      | null;
    return normalizeUpgrades((rows ?? []).map((r) => r.kind));
  } catch {
    return [];
  }
}
