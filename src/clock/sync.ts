import type { SupabaseClient } from '@supabase/supabase-js';
import { applyClockRow, getClock, jumpLocalClock, now, realNow, resetLocalClock, setLocalMult, setSkew, skewFromServerNow, type ClockRow } from './clock';

export const DEFAULT_WORLD = 'main';
const WORLD_RE = /^[a-z0-9_-]{1,32}$/;
const STORAGE_KEY = 'clockWorld';

export function isValidWorld(id: string | null | undefined): id is string {
  return !!id && WORLD_RE.test(id);
}

/**
 * Pure world resolution. `?world=<id>` wins when valid, then the stored id, then 'main'.
 * An invalid id in the URL is ignored (not stored).
 */
export function parseWorld(search: string, stored: string | null): string {
  const fromUrl = new URLSearchParams(search).get('world');
  if (isValidWorld(fromUrl)) return fromUrl;
  return isValidWorld(stored) ? stored : DEFAULT_WORLD;
}

let cachedWorld: string | null = null;

/** The clock world of this tab (TECH 2.3: rehearsals use a throwaway world). Kept in sessionStorage. */
export function clockWorld(): string {
  if (cachedWorld) return cachedWorld;
  let stored: string | null = null;
  let search = '';
  try {
    stored = sessionStorage.getItem(STORAGE_KEY);
  } catch {
    /* storage can be blocked */
  }
  try {
    search = location.search;
  } catch {
    /* no location (tests) */
  }
  const world = parseWorld(search, stored);
  try {
    sessionStorage.setItem(STORAGE_KEY, world);
  } catch {
    /* ignore */
  }
  cachedWorld = world;
  return world;
}

/** Test helper: forget the cached world. */
export function resetClockWorldCache(): void {
  cachedWorld = null;
}

/** Measure skew once with the server_now() RPC. */
export async function syncSkew(sb: SupabaseClient): Promise<void> {
  const sent = Date.now();
  const { data, error } = await sb.rpc('server_now');
  const received = Date.now();
  if (!error && data != null) setSkew(skewFromServerNow(Number(data), sent, received));
}

async function fetchRow(sb: SupabaseClient) {
  const { data } = await sb.from('clock').select('*').eq('world_id', clockWorld()).maybeSingle();
  if (data) applyClockRow(data as ClockRow);
}

/**
 * Start skew sync + clock row subscription. With no client (missing env vars)
 * this is a no-op and the local clock keeps running at 1x.
 * Always refetches on (re)subscribe: events are missed while a tab sleeps.
 */
export function startClockSync(sb: SupabaseClient | null): () => void {
  if (!sb) return () => {};
  void syncSkew(sb).then(() => fetchRow(sb));
  const channel = sb
    .channel('clock')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'clock', filter: `world_id=eq.${clockWorld()}` }, (payload) => {
      if (payload.new && 'anchor_real' in payload.new) applyClockRow(payload.new as ClockRow);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') void fetchRow(sb);
    });
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncSkew(sb).then(() => fetchRow(sb));
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    void sb.removeChannel(channel);
  };
}

/** Director action: change speed. Server-side when connected (set_clock RPC), local otherwise. */
export async function setClockMult(sb: SupabaseClient | null, mult: number): Promise<void> {
  if (!sb) return setLocalMult(mult);
  const { error } = await sb.rpc('set_clock', { p_mult: mult, p_world: clockWorld() });
  if (error) throw error;
}

/** Director action: back to real time. Moves virtual time BACKWARDS, so re-seed afterwards. */
export async function resetClock(sb: SupabaseClient | null): Promise<void> {
  if (!sb) return resetLocalClock();
  const { error } = await sb.rpc('reset_clock', { p_world: clockWorld() });
  if (error) throw error;
}

/** The highest multiplier that set_clock accepts. */
export const MAX_CLOCK_MULT = 100_000;
/** warpClockTo stops this close (virtual ms) to the target: at 1x the clock is there a moment later. */
export const WARP_CLOSE_MS = 1000;
/** Real ms that one pass of warpClockTo aims to take. */
export const WARP_REAL_MS = 4000;

/** set_clock, and the row it returns (applied at once, so this tab does not wait for Realtime). */
async function setClockRow(sb: SupabaseClient, mult: number): Promise<ClockRow> {
  const { data, error } = await sb.rpc('set_clock', { p_mult: mult, p_world: clockWorld() });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as ClockRow | null;
  if (!row || row.anchor_real == null) throw new Error('set_clock returned no clock row');
  applyClockRow(row);
  return row;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface WarpOptions {
  /** Real ms that one pass aims to take. Default WARP_REAL_MS. */
  realMs?: number;
  /** For tests. */
  wait?: (ms: number) => Promise<void>;
}

/**
 * Director action: move virtual time FORWARD to `targetMs`, then 1x. It never moves time back (it is not
 * a Reset). With the server it is a short warp with set_clock: a multiplier so that the warp takes about
 * `realMs`, a stop at 1x when the anchors of the new row say the target is reached, and a slower pass
 * if the stop came early. So every screen of the world sees the pigeons fly home fast. Offline: a local jump.
 */
export async function warpClockTo(sb: SupabaseClient | null, targetMs: number, opts: WarpOptions = {}): Promise<void> {
  if (!sb) return jumpLocalClock(targetMs);
  const realMs = opts.realMs ?? WARP_REAL_MS;
  const wait = opts.wait ?? sleep;
  for (let pass = 0; pass < 4; pass++) {
    const left = targetMs - now();
    // Under a second short: 1x gets there by itself.
    if (left <= WARP_CLOSE_MS) break;
    const mult = Math.min(MAX_CLOCK_MULT, Math.max(2, Math.ceil(left / realMs)));
    const sent = realNow();
    const row = await setClockRow(sb, mult);
    // First pass: stop half a round trip early, the time the stop call takes to reach the server.
    // A correction pass stops late on purpose (250 ms more each time), so the loop ends.
    const lead = pass === 0 ? Math.max(0, (realNow() - sent) / 2) : -250 * pass;
    // Server real ms at which virtual time reaches the target, from the anchors of the new row.
    const reachAt = Number(row.anchor_real) + (targetMs - Number(row.anchor_virtual)) / mult;
    await wait(Math.max(0, reachAt - realNow() - lead));
    const stop = await setClockRow(sb, 1);
    if (Number(stop.anchor_virtual) >= targetMs - WARP_CLOSE_MS) return;
  }
  if (getClock().mult !== 1) await setClockRow(sb, 1);
}

export { getClock };
