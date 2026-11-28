import type { SupabaseClient } from '@supabase/supabase-js';
import { applyClockRow, getClock, resetLocalClock, setLocalMult, setSkew, skewFromServerNow, type ClockRow } from './clock';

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

export { getClock };
