// Conversations (owner U2). INTERFACE.md §8 and §15.2.
// - findOrCreateDirect uses the RPC find_or_create_direct (0006). If the RPC is missing on the
//   server, a client-side path looks for an existing 1:1 conversation and creates one if needed.
// - conversations and conversation_members are not in the Realtime publication. The hooks fetch
//   again on each flight insert and after notifyConversationsChanged() (create, send).
// - lastMessageAt is spoiler-free: my own sent_at, and the arrival time of deliveries to me that
//   already landed. A message that is still in the air never moves the inbox.

import { useMemo, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useNow } from '../clock';
import { effectiveEnd, type Flight } from '../engine';
import {
  ContractError,
  MAX_GROUP_MEMBERS,
  newId,
  type ConversationMemberRow,
  type ConversationRow,
  type ConversationSummary,
  type FlightRec,
  type Live,
  type UserRow,
} from './contract';
import { onFlightInsert, useMyFlights } from './flights';
import { requireClient, requireUserId, toContractError, unwrap, useLive, useSessionState } from './internal';

// ---------------------------------------------------------------------------------------------
// Change notification (these tables have no Realtime)
// ---------------------------------------------------------------------------------------------

const changeListeners = new Set<() => void>();

/** Tell every conversation hook in this tab to fetch again (after a create or a send). */
export function notifyConversationsChanged(): void {
  changeListeners.forEach((l) => l());
}

export function onConversationsChanged(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
}

/** Fetch again on a flight insert that has a conversation, and on notifyConversationsChanged(). */
function refetchTriggers(refetch: () => void): () => void {
  const offFlights = onFlightInsert((rec) => {
    if (rec.meta.conversationId) refetch();
  });
  const offChanges = onConversationsChanged(refetch);
  return () => {
    offFlights();
    offChanges();
  };
}

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

/**
 * Pure. For each conversation: the arrival time of the newest message to the viewer that is
 * visible at nowMs (INTERFACE §8.2 rules). Uses flights only, so no unarrived body or time leaks.
 */
export function lastArrivalByConversation(
  flights: readonly FlightRec[],
  viewerId: string,
  nowMs: number,
): Map<string, number> {
  const all: Flight[] = flights.map((r) => r.flight);
  const out = new Map<string, number>();
  for (const { flight: f, meta } of flights) {
    if (!meta.conversationId || meta.toUser !== viewerId || meta.fromUser === viewerId) continue;
    if (nowMs < f.arrivesAt) continue;
    if (f.kind === 'delivery') {
      if (f.outcome !== 'delivered' || effectiveEnd(f, all) < f.arrivesAt) continue;
    } else if (f.kind === 'intercept') {
      // The system message arrives only when the target escaped.
      if (f.caughtAt != null) continue;
    } else continue;
    const prev = out.get(meta.conversationId);
    if (prev == null || f.arrivesAt > prev) out.set(meta.conversationId, f.arrivesAt);
  }
  return out;
}

/** Pure. The members of each conversation are exactly the two users (in any order). */
export function isDirectPair(memberIds: readonly string[], a: string, b: string): boolean {
  return memberIds.length === 2 && memberIds.includes(a) && memberIds.includes(b) && a !== b;
}

/** Pure. Newest first by lastMessageAt; conversations with no message last, newest created first. */
export function sortSummaries(list: readonly ConversationSummary[]): ConversationSummary[] {
  return [...list].sort((x, y) => {
    const a = x.lastMessageAt;
    const b = y.lastMessageAt;
    if (a != null && b != null && a !== b) return b - a;
    if (a != null && b == null) return -1;
    if (a == null && b != null) return 1;
    return y.conversation.created_at.localeCompare(x.conversation.created_at);
  });
}

// ---------------------------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------------------------

/** A summary before the flights are applied: lastSentAt is the newest sent_at of MY messages. */
export interface BaseSummary {
  conversation: ConversationRow;
  members: UserRow[];
  lastSentAt: number | null;
}

/**
 * Conversations (all of mine, or the one id) with members and my last sent_at.
 * Steps: member rows -> conversations -> all member rows -> users -> my messages.
 */
export async function fetchBaseSummaries(
  client: SupabaseClient,
  me: string,
  onlyId?: string,
): Promise<BaseSummary[]> {
  let ids: string[];
  if (onlyId) {
    ids = [onlyId];
  } else {
    const mine = unwrap(
      await client.from('conversation_members').select('conversation_id').eq('user_id', me),
      'load my conversations',
    ) as Pick<ConversationMemberRow, 'conversation_id'>[] | null;
    ids = [...new Set((mine ?? []).map((m) => m.conversation_id))];
  }
  if (ids.length === 0) return [];

  const [convRes, memRes, msgRes] = await Promise.all([
    client.from('conversations').select('*').in('id', ids),
    client.from('conversation_members').select('*').in('conversation_id', ids),
    client
      .from('messages')
      .select('conversation_id, sent_at')
      .eq('sender_id', me)
      .in('conversation_id', ids)
      .order('sent_at', { ascending: false }),
  ]);
  const convs = (unwrap(convRes, 'load conversations') as ConversationRow[] | null) ?? [];
  const members = (unwrap(memRes, 'load members') as ConversationMemberRow[] | null) ?? [];
  const sent = (unwrap(msgRes, 'load my messages') as { conversation_id: string; sent_at: number }[] | null) ?? [];

  const userIds = [...new Set(members.map((m) => m.user_id))];
  const users =
    userIds.length > 0
      ? ((unwrap(await client.from('users').select('*').in('id', userIds), 'load members') as UserRow[] | null) ?? [])
      : [];
  const userById = new Map(users.map((u) => [u.id, u]));

  const lastSent = new Map<string, number>();
  for (const m of sent) {
    const t = Number(m.sent_at);
    const prev = lastSent.get(m.conversation_id);
    if (prev == null || t > prev) lastSent.set(m.conversation_id, t);
  }

  return convs.map((conversation) => ({
    conversation,
    members: members
      .filter((m) => m.conversation_id === conversation.id)
      .map((m) => userById.get(m.user_id))
      .filter((u): u is UserRow => !!u),
    lastSentAt: lastSent.get(conversation.id) ?? null,
  }));
}

/** Pure. Apply the arrival times to the base summaries. */
export function withLastMessageAt(
  base: readonly BaseSummary[],
  arrivals: ReadonlyMap<string, number>,
): ConversationSummary[] {
  return base.map((b) => {
    const arrived = arrivals.get(b.conversation.id) ?? null;
    const lastMessageAt =
      b.lastSentAt == null ? arrived : arrived == null ? b.lastSentAt : Math.max(b.lastSentAt, arrived);
    return { conversation: b.conversation, members: b.members, lastMessageAt };
  });
}

const sameSummaries = (a: readonly ConversationSummary[], b: readonly ConversationSummary[]) =>
  a.length === b.length &&
  a.every(
    (x, i) =>
      x.conversation === b[i].conversation && x.members === b[i].members && x.lastMessageAt === b[i].lastMessageAt,
  );

/** Keep the previous array while the content is the same (the clock ticks every second). */
function useStableSummaries(next: ConversationSummary[]): ConversationSummary[] {
  const ref = useRef(next);
  if (ref.current !== next && !sameSummaries(ref.current, next)) ref.current = next;
  return ref.current;
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

const NO_BASE: BaseSummary[] = [];

/** My conversations with members and the time of the last visible message. Newest first. */
export function useConversations(): Live<ConversationSummary[]> {
  const session = useSessionState();
  const me = session.userId;
  const live = useLive((client) => fetchBaseSummaries(client, me!), [me], {
    initial: NO_BASE,
    enabled: !!me,
    refetchOn: refetchTriggers,
  });
  const flights = useMyFlights();
  const nowMs = useNow(1000);
  const next = useMemo(() => {
    const arrivals = me ? lastArrivalByConversation(flights.data, me, nowMs) : new Map<string, number>();
    return sortSummaries(withLastMessageAt(live.data, arrivals));
  }, [live.data, flights.data, me, nowMs]);
  const data = useStableSummaries(next);
  return { data, loading: live.loading || (!me && session.loading), error: live.error, refetch: live.refetch };
}

/** One conversation with members, or null (unknown id, or not my conversation). */
export function useConversation(conversationId: string): Live<ConversationSummary | null> {
  const session = useSessionState();
  const me = session.userId;
  const live = useLive((client) => fetchBaseSummaries(client, me!, conversationId), [me, conversationId], {
    initial: NO_BASE,
    enabled: !!me && !!conversationId,
    refetchOn: onConversationsChanged,
  });
  const flights = useMyFlights();
  const nowMs = useNow(1000);
  const next = useMemo(() => {
    const arrivals = me ? lastArrivalByConversation(flights.data, me, nowMs) : new Map<string, number>();
    return withLastMessageAt(live.data, arrivals);
  }, [live.data, flights.data, me, nowMs]);
  const list = useStableSummaries(next);
  return {
    data: list[0] ?? null,
    loading: live.loading || (!me && session.loading),
    error: live.error,
    refetch: live.refetch,
  };
}

// ---------------------------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------------------------

/** PostgREST cannot find the function (0006 not applied): PGRST202, HTTP 404, or Postgres 42883. */
export function isMissingRpc(error: unknown, status?: number): boolean {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  return code === 'PGRST202' || code === '42883' || status === 404;
}

/** Client-side path for findOrCreateDirect when the RPC is missing. Not atomic (INTERFACE §15.2). */
export async function findOrCreateDirectClientSide(
  client: SupabaseClient,
  me: string,
  other: string,
): Promise<ConversationRow> {
  const mine = unwrap(
    await client.from('conversation_members').select('conversation_id').eq('user_id', me),
    'load my conversations',
  ) as Pick<ConversationMemberRow, 'conversation_id'>[] | null;
  const ids = [...new Set((mine ?? []).map((m) => m.conversation_id))];
  if (ids.length > 0) {
    const [convRes, memRes] = await Promise.all([
      client.from('conversations').select('*').in('id', ids).eq('is_group', false),
      client.from('conversation_members').select('*').in('conversation_id', ids),
    ]);
    const convs = (unwrap(convRes, 'load conversations') as ConversationRow[] | null) ?? [];
    const members = (unwrap(memRes, 'load members') as ConversationMemberRow[] | null) ?? [];
    const found = convs
      .filter((c) => !c.is_group)
      .filter((c) =>
        isDirectPair(
          members.filter((m) => m.conversation_id === c.id).map((m) => m.user_id),
          me,
          other,
        ),
      )
      // Same order as the RPC: the oldest conversation wins.
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0];
    if (found) return found;
  }

  const user = unwrap(await client.from('users').select('id').eq('id', other).maybeSingle(), 'load user');
  if (!user) throw new ContractError('invalid', 'no such user');

  const conversation = unwrap(
    await client
      .from('conversations')
      .insert({ id: newId(), title: null, is_group: false, created_by: me })
      .select('*')
      .single(),
    'create conversation',
  ) as ConversationRow;
  // No .select(): reading back the member row of the other user needs the 0006 policy.
  const memRes = await client.from('conversation_members').insert([
    { conversation_id: conversation.id, user_id: me },
    { conversation_id: conversation.id, user_id: other },
  ]);
  if (memRes.error) throw toContractError(memRes.error, 'add members');
  return conversation;
}

/** Return the 1:1 conversation with the other user, or create it. 'invalid' for my own id. */
export async function findOrCreateDirect(otherUserId: string): Promise<ConversationRow> {
  const client = requireClient();
  const me = await requireUserId(client);
  if (!otherUserId || otherUserId === me) throw new ContractError('invalid', 'pick another user');

  const res = await client.rpc('find_or_create_direct', { p_other: otherUserId });
  let row: ConversationRow;
  if (!res.error) {
    const data = res.data as ConversationRow | ConversationRow[] | null;
    const r = Array.isArray(data) ? data[0] : data;
    if (!r) throw new ContractError('network', 'find_or_create_direct returned no row');
    row = r;
  } else if ((res.error as { code?: string }).code === '22023') {
    throw new ContractError('invalid', 'no such user, or my own id', { cause: res.error });
  } else if (isMissingRpc(res.error, res.status)) {
    row = await findOrCreateDirectClientSide(client, me, otherUserId);
  } else {
    throw toContractError(res.error, 'find_or_create_direct');
  }
  notifyConversationsChanged();
  return row;
}

/** Create a group. memberIds excludes me: 2 or 3 other users (MAX_GROUP_MEMBERS = 4 including me). */
export async function createGroup(input: { title: string; memberIds: readonly string[] }): Promise<ConversationRow> {
  const client = requireClient();
  const me = await requireUserId(client);
  const others = [...new Set(input.memberIds)];
  if (others.some((id) => !id || id === me)) throw new ContractError('invalid', 'memberIds must not include me');
  if (others.length < 2 || others.length > MAX_GROUP_MEMBERS - 1) {
    throw new ContractError('invalid', `a group has 2 to ${MAX_GROUP_MEMBERS - 1} other members`);
  }
  const title = input.title.trim() || null;

  const conversation = unwrap(
    await client
      .from('conversations')
      .insert({ id: newId(), title, is_group: true, created_by: me })
      .select('*')
      .single(),
    'create group',
  ) as ConversationRow;
  // No .select(): see findOrCreateDirectClientSide. 23514 (member cap trigger) -> 'invalid'.
  const memRes = await client
    .from('conversation_members')
    .insert([me, ...others].map((user_id) => ({ conversation_id: conversation.id, user_id })));
  if (memRes.error) throw toContractError(memRes.error, 'add group members');
  notifyConversationsChanged();
  return conversation;
}
