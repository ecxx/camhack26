import type { SupabaseClient } from '@supabase/supabase-js';
import { applyClockRow, getClock, resetLocalClock, setLocalMult, setSkew, skewFromServerNow, type ClockRow } from './clock';

const WORLD = 'main';

/** Measure skew once with the server_now() RPC. */
export async function syncSkew(sb: SupabaseClient): Promise<void> {
  const sent = Date.now();
  const { data, error } = await sb.rpc('server_now');
  const received = Date.now();
  if (!error && data != null) setSkew(skewFromServerNow(Number(data), sent, received));
}

async function fetchRow(sb: SupabaseClient) {
  const { data } = await sb.from('clock').select('*').eq('world_id', WORLD).maybeSingle();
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
    .on('postgres_changes', { event: '*', schema: 'public', table: 'clock', filter: `world_id=eq.${WORLD}` }, (payload) => {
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
  const { error } = await sb.rpc('set_clock', { p_mult: mult, p_world: WORLD });
  if (error) throw error;
}

/** Director action: back to real time. Moves virtual time BACKWARDS, so re-seed afterwards. */
export async function resetClock(sb: SupabaseClient | null): Promise<void> {
  if (!sb) return resetLocalClock();
  const { error } = await sb.rpc('reset_clock', { p_world: WORLD });
  if (error) throw error;
}

export { getClock };
