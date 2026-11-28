// Typing pings (owner U2). INTERFACE.md §10, TECH.md §8.2.
// A ping travels at TYPING_PING_SPEED_KMH between the two homes. The decision rules are in derive.ts.

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getClock, now, realNow, subscribeClock } from '../clock';
import type { LngLat } from '../engine';
import {
  TYPING_PING_THROTTLE_MS,
  toVirtualMs,
  type ConversationMemberRow,
  type Live,
  type TypingIndicator,
  type TypingPingRow,
  type UserRow,
} from './contract';
import { getUsers } from './auth';
import { pickTypingIndicator, trackFirstSeen, TYPING_MIN_REAL_MS, TYPING_MIN_VIRTUAL_MS, type PingLike } from './derive';
import { requireClient, requireUserId, toContractError, uniqueChannelName, unwrap, useLive, useSessionState } from './internal';

// ---------------------------------------------------------------------------------------------
// Send
// ---------------------------------------------------------------------------------------------

/** Real ms of the last ping that was sent, for each conversation. */
const lastSentReal = new Map<string, number>();

/** Tests only. */
export function resetTypingThrottleForTests(): void {
  lastSentReal.clear();
}

/**
 * Insert a typing_pings row (at = round(now())). Sends at most one ping in TYPING_PING_THROTTLE_MS
 * real ms for each conversation. A throttled call resolves and sends nothing.
 */
export async function sendTypingPing(conversationId: string): Promise<void> {
  const t = realNow();
  const last = lastSentReal.get(conversationId);
  if (last != null && t - last < TYPING_PING_THROTTLE_MS) return;
  const client = requireClient();
  await requireUserId(client);
  // Set before the request: key presses during the request must not send a second ping.
  lastSentReal.set(conversationId, t);
  const res = await client.from('typing_pings').insert({ conversation_id: conversationId, at: toVirtualMs(now()) });
  if (res.error) {
    lastSentReal.delete(conversationId); // a failed ping does not use the throttle slot
    throw toContractError(res.error, 'send typing ping');
  }
}

// ---------------------------------------------------------------------------------------------
// Receive
// ---------------------------------------------------------------------------------------------

const PING_WINDOW_MS = 24 * 3_600_000;
const PING_LIMIT = 50;
const TICK_MS = 500;

interface TypingData {
  pings: PingLike[];
  homes: Record<string, LngLat>;
  names: Record<string, string>;
}

const EMPTY: TypingData = { pings: [], homes: {}, names: {} };

const toPing = (r: TypingPingRow): PingLike => ({ id: Number(r.id), userId: r.user_id, at: Number(r.at) });

/** Pure. Union by id, newest 50. Returns `prev` when nothing is new. */
export function mergePings(prev: readonly PingLike[], incoming: readonly PingLike[]): PingLike[] {
  const ids = new Set(prev.map((p) => p.id));
  const added = incoming.filter((p) => !ids.has(p.id) && ids.add(p.id));
  if (added.length === 0) return prev as PingLike[];
  return [...prev, ...added].sort((a, b) => b.id - a.id).slice(0, PING_LIMIT);
}

async function fetchTyping(client: SupabaseClient, conversationId: string): Promise<TypingData> {
  const [pingsRes, membersRes] = await Promise.all([
    client
      .from('typing_pings')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('at', { ascending: false })
      .limit(PING_LIMIT),
    client.from('conversation_members').select('*').eq('conversation_id', conversationId),
  ]);
  const since = now() - PING_WINDOW_MS;
  const pings = ((unwrap(pingsRes, 'load typing pings') as TypingPingRow[] | null) ?? [])
    .map(toPing)
    .filter((p) => p.at >= since);
  const memberIds = ((unwrap(membersRes, 'load members') as ConversationMemberRow[] | null) ?? []).map((m) => m.user_id);
  const users: UserRow[] = await getUsers(memberIds);
  const homes: Record<string, LngLat> = {};
  const names: Record<string, string> = {};
  for (const u of users) {
    homes[u.id] = [u.home_lng, u.home_lat];
    names[u.id] = u.username;
  }
  return { pings, homes, names };
}

const sameIndicator = (a: TypingIndicator | null, b: TypingIndicator | null): boolean =>
  a === b ||
  (a != null &&
    b != null &&
    a.userId === b.userId &&
    a.pingAt === b.pingAt &&
    a.username === b.username &&
    Math.floor(a.agoMs / 60_000) === Math.floor(b.agoMs / 60_000));

/**
 * The newest ping of another member that has arrived, or null. Fetches the recent pings and
 * subscribes to typing_pings INSERT for the conversation. A ping shows from `at + distance / 80 km/h`.
 */
export function useTypingIndicator(conversationId: string): Live<TypingIndicator | null> {
  const session = useSessionState();
  const userId = session.userId;
  const live = useLive((client) => fetchTyping(client, conversationId), [conversationId, userId], {
    initial: EMPTY,
    enabled: !!conversationId && !!userId,
    channel: (client, onChange) =>
      client.channel(uniqueChannelName(`typing-${conversationId}`)).on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'typing_pings', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const row = payload.new as Partial<TypingPingRow> | null;
          if (!row || row.id == null || typeof row.user_id !== 'string' || row.at == null) return;
          const ping = toPing(row as TypingPingRow);
          onChange((prev) => {
            const pings = mergePings(prev.pings, [ping]);
            return pings === prev.pings ? prev : { ...prev, pings };
          });
        },
      ),
  });

  const [indicator, setIndicator] = useState<TypingIndicator | null>(null);
  const firstSeen = useRef<Map<number, number>>(new Map());
  const data = live.data;

  useEffect(() => {
    firstSeen.current = new Map();
  }, [conversationId, userId]);

  useEffect(() => {
    if (!userId) {
      const t = setTimeout(() => setIndicator(null), 0);
      return () => clearTimeout(t);
    }
    const tick = () => {
      const nv = now();
      const nr = realNow();
      firstSeen.current = trackFirstSeen(
        firstSeen.current,
        data.pings,
        userId,
        data.homes,
        nv,
        nr,
        Math.max(TYPING_MIN_VIRTUAL_MS, TYPING_MIN_REAL_MS * getClock().mult),
      );
      const next = pickTypingIndicator(data.pings, userId, data.homes, nv, nr, {
        usernames: data.names,
        firstSeenRealMs: firstSeen.current,
      });
      setIndicator((prev) => (sameIndicator(prev, next) ? prev : next));
    };
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, TICK_MS);
    const off = subscribeClock(tick);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      off();
    };
  }, [data, userId]);

  return { data: indicator, loading: live.loading, error: live.error, refetch: live.refetch };
}
