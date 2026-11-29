// Messages (owner U2). INTERFACE.md §8.1, §8.2, §12.
// - sendMessage: check, insert the message, plan one delivery per other member, ONE createFlights.
//   If the flight step fails, the message row stays and the error has { messageId } in `cause`.
// - useMessages: messages + conversation flights (shared store) + flight_reads + members + clock,
//   fed into buildViewerMessages. A received body is never in the list before its flight lands.

import { useMemo, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import towns from '../../fixtures/towns.json';
import { now, useNow } from '../clock';
import { isMarried, type Flight, type LngLat, type Town } from '../engine';
import {
  ContractError,
  flightFromRow,
  flightRecFromRow,
  MARRIAGE_MIN_PIGEONS,
  newId,
  pigeonSpecFromRow,
  planFlight,
  toVirtualMs,
  type ConversationMemberRow,
  type FlightReadRow,
  type FlightRec,
  type FlightRow,
  type Live,
  type MessageRow,
  type PigeonRow,
  type PlanDeliveryInput,
  type SendMessageInput,
  type SendMessageResult,
  type UserRow,
  type ViewerMessage,
} from './contract';
import { notifyConversationsChanged, useConversation } from './conversations';
import { buildInterceptTeasers, buildViewerMessages, type InterceptTeaser } from './derive';
import { createFlights, onFlightInsert, useConversationFlights } from './flights';
import { consumeForcedEvent, readForcedEvent, writeForceRecord, type ForcedEvent, type ForceReason } from './forceEvent';
import { pigeonJetLagged } from './jetlag';
import { planForcedFlightImpl } from './plan';
import { pigeonUpgrades } from './upgrades';
import { marriageSlots, pigeonStatuses } from './pigeons';
import { storeSwaps, useSwaps } from './swaps';
import { requireClient, requireUserId, toContractError, uniqueChannelName, unwrap, useLive, useSessionState } from './internal';

export const BODY_MAX_CHARS = 280;

// ---------------------------------------------------------------------------------------------
// Errors of a half-sent message
// ---------------------------------------------------------------------------------------------

/** `cause` of the error that sendMessage throws when the message row exists but the flights do not. */
export interface SendFailureCause {
  messageId: string;
  error: unknown;
}

/** The id of the message that a failed sendMessage left without flights, or null. */
export function failedMessageId(e: unknown): string | null {
  if (!(e instanceof ContractError)) return null;
  const c = e.cause as Partial<SendFailureCause> | null | undefined;
  return c && typeof c === 'object' && typeof c.messageId === 'string' ? c.messageId : null;
}

function withMessageId(e: unknown, messageId: string, what: string): ContractError {
  const inner = toContractError(e, what);
  return new ContractError(inner.code, `${inner.message} (message ${messageId} has no flights; retry)`, {
    cause: { messageId, error: e } satisfies SendFailureCause,
  });
}

// ---------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------

/** Characters as Postgres char_length counts them (code points). */
const charLength = (s: string) => [...s].length;

/** 'invalid' unless the body has 1 to 280 characters and is not only spaces. */
export function validateBody(body: string): void {
  const n = charLength(body);
  if (n < 1 || n > BODY_MAX_CHARS || body.trim().length === 0) {
    throw new ContractError('invalid', `a message has 1 to ${BODY_MAX_CHARS} characters`);
  }
}

async function selectMemberIds(client: SupabaseClient, conversationId: string): Promise<string[]> {
  const rows = unwrap(
    await client.from('conversation_members').select('*').eq('conversation_id', conversationId),
    'load members',
  ) as ConversationMemberRow[] | null;
  return (rows ?? []).map((r) => r.user_id);
}

async function selectUsers(client: SupabaseClient, ids: readonly string[]): Promise<Map<string, UserRow>> {
  const rows = unwrap(await client.from('users').select('*').in('id', [...ids]), 'load users') as UserRow[] | null;
  return new Map((rows ?? []).map((u) => [u.id, u]));
}

/**
 * Check that each recipient has a different pigeon of mine with status 'home' (derived from the
 * current flights of those pigeons). Returns the pigeon rows by recipient.
 */
async function checkHomePigeons(
  client: SupabaseClient,
  me: string,
  recipients: readonly string[],
  pigeonByRecipient: Readonly<Record<string, string>>,
): Promise<Map<string, PigeonRow>> {
  const ids = recipients.map((r) => pigeonByRecipient[r]);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    throw new ContractError('not_enough_pigeons', 'pick one different home pigeon for each recipient');
  }
  const [pigeonRes, flightRes] = await Promise.all([
    client.from('pigeons').select('*').in('id', ids),
    client.from('flights').select('*').in('pigeon_id', ids),
  ]);
  const pigeons = ((unwrap(pigeonRes, 'load pigeons') as PigeonRow[] | null) ?? []).filter((p) => p.owner_id === me);
  if (pigeons.length !== ids.length) throw new ContractError('invalid', 'a picked pigeon is not one of my pigeons');
  const flights = ((unwrap(flightRes, 'load pigeon flights') as FlightRow[] | null) ?? []).map(flightFromRow);
  const statuses = pigeonStatuses(pigeons, flights, now());
  const away = statuses.filter((s) => s.status !== 'home');
  if (away.length > 0) {
    throw new ContractError('not_enough_pigeons', `pigeon ${away[0].pigeon.name} is not home (${away[0].status})`);
  }
  const byId = new Map(pigeons.map((p) => [p.id, p]));
  return new Map(recipients.map((r) => [r, byId.get(pigeonByRecipient[r])!]));
}

/**
 * How many deliveries of this send can end in a marriage (see marriageSlots). Never throws: a failed
 * read gives 0, so the send never fails because of it and no pigeon marries.
 */
async function loadMarriageSlots(client: SupabaseClient, me: string): Promise<number> {
  try {
    const pigeonRes = await client.from('pigeons').select('id').eq('owner_id', me);
    const ids = ((unwrap(pigeonRes, 'load my pigeons') as { id: string }[] | null) ?? []).map((p) => p.id);
    if (ids.length === 0) return 0;
    const flightRes = await client.from('flights').select('*').in('pigeon_id', ids);
    const flights = ((unwrap(flightRes, 'load my pigeon flights') as FlightRow[] | null) ?? []).map(flightFromRow);
    return marriageSlots(ids, flights);
  } catch (e) {
    console.warn('marriage check failed; no pigeon can marry on this send', e);
    return 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Deliveries (steps 3 and 4 of §8.1)
// ---------------------------------------------------------------------------------------------

/** What the forced plan of a delivery gave: the flight (null = plan the normal way) and why. */
interface ForcedPlan {
  flight: Flight | null;
  reason: ForceReason;
  tries?: number;
  ms?: number;
}

/** A delivery with a forced event, or no flight (then the normal plan). Never rejects: the send never fails for it. */
async function planForced(input: PlanDeliveryInput, want: ForcedEvent): Promise<ForcedPlan> {
  if (want === 'married' && !input.canMarry) {
    console.warn(`forced event '${want}' skipped: the loft cannot marry (it needs ${MARRIAGE_MIN_PIGEONS} or more pigeons); still armed`);
    return { flight: null, reason: 'no_slot' };
  }
  try {
    const hunt = await planForcedFlightImpl(input, want, newId);
    if (!hunt) {
      console.warn(`forced event '${want}' not found; normal plan, still armed`);
      return { flight: null, reason: 'not_found' };
    }
    if (!hunt.early) console.warn(`forced event '${want}' is late in the flight (${Math.round(hunt.frac * 100)}%, no early one in ${hunt.tries} tries)`);
    return { flight: hunt.flight, reason: hunt.early ? 'done' : 'late', tries: hunt.tries, ms: Math.round(hunt.ms) };
  } catch (e) {
    console.warn(`forced event '${want}' failed; normal plan, still armed`, e);
    return { flight: null, reason: 'error' };
  }
}

async function planAndInsertDeliveries(
  message: MessageRow,
  me: UserRow,
  recipients: readonly string[],
  pigeons: ReadonlyMap<string, PigeonRow>,
  users: ReadonlyMap<string, UserRow>,
  slots: number,
): Promise<FlightRec[]> {
  const departsAt = toVirtualMs(now());
  const chars = charLength(message.body);
  // Demo only: the director armed an event for the first delivery of this send (forceEvent.ts).
  const forced = readForcedEvent();
  let forcedPlan: ForcedPlan | null = null;
  const plan = async (to: string, id: string, canMarry: boolean, force: ForcedEvent | null = null) => {
    const dest = users.get(to);
    if (!dest) throw new ContractError('invalid', `recipient ${to} has no profile`);
    const pigeon = pigeons.get(to)!;
    // Never rejects: a failed jet lag check gives false (TECH 8.10).
    // The upgrades come from pigeon_upgrades (my pigeon); a failed lookup gives [].
    const [jetLagged, upgrades] = await Promise.all([pigeonJetLagged(pigeon.id, departsAt), pigeonUpgrades(pigeon.id)]);
    // The flight id is set before planning: the engine uses it as the default seed.
    const input = {
      id,
      pigeon: pigeonSpecFromRow(pigeon),
      origin: [me.home_lng, me.home_lat] as LngLat,
      dest: [dest.home_lng, dest.home_lat] as LngLat,
      departsAt,
      chars,
      jetLagged,
      upgrades,
      canMarry,
    };
    let flight: Flight | null = null;
    if (force) {
      forcedPlan = await planForced(input, force);
      flight = forcedPlan.flight;
    }
    flight ??= await planFlight(input);
    return {
      flight: { ...flight, kind: 'delivery' as const },
      extra: { conversationId: message.conversation_id, messageId: message.id, fromUser: me.id, toUser: to },
    };
  };
  const items = await Promise.all(recipients.map((to, i) => plan(to, newId(), slots > 0, i === 0 ? forced : null)));
  // A group send can marry more pigeons than the loft can spare: plan the extra ones again without marriage.
  // A forced marriage is item 0 and slots > 0, so it is counted first and is never planned again.
  let married = 0;
  for (let i = 0; i < items.length; i++) {
    if (!isMarried(items[i].flight)) continue;
    married += 1;
    if (married > slots) items[i] = await plan(recipients[i], items[i].flight.id, false);
  }
  let created: FlightRec[];
  try {
    created = await createFlights(items);
  } catch (e) {
    if (forced) writeForceRecord({ event: forced, ok: false, reason: 'insert_failed' });
    throw e;
  }
  // Consumed after the insert, and only when the forced flight is in it: otherwise it stays armed.
  if (forced && forcedPlan) {
    const { reason, tries, ms } = forcedPlan as ForcedPlan;
    const ok = reason === 'done' || reason === 'late';
    if (ok) consumeForcedEvent(forced);
    writeForceRecord({ event: forced, ok, reason, tries, ms });
  }
  // A swap error never fails the send: storeSwaps logs it and returns (TECH 8.9).
  await storeSwaps(created);
  return created;
}

/**
 * Send = check, insert the message (sent_at = round(now()), sender_tz = my tz), plan one delivery
 * for each other member, insert all flights in ONE createFlights call. Returns DB rows.
 */
export async function sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
  validateBody(input.body);
  const client = requireClient();
  const meId = await requireUserId(client);

  const memberIds = await selectMemberIds(client, input.conversationId);
  if (!memberIds.includes(meId)) throw new ContractError('forbidden', 'I am not a member of this conversation');
  const recipients = memberIds.filter((id) => id !== meId);
  if (recipients.length === 0) throw new ContractError('invalid', 'this conversation has no other member');

  const [pigeons, users] = await Promise.all([
    checkHomePigeons(client, meId, recipients, input.pigeonByRecipient),
    selectUsers(client, memberIds),
  ]);
  const me = users.get(meId);
  if (!me) throw new ContractError('not_signed_in', 'finish onboarding first (no profile)');

  const message = unwrap(
    await client
      .from('messages')
      .insert({
        id: newId(),
        conversation_id: input.conversationId,
        sender_id: meId,
        body: input.body,
        reply_to: input.replyTo ?? null,
        sent_at: toVirtualMs(now()),
        sender_tz: me.tz,
        is_system: false,
      })
      .select('*')
      .single(),
    'insert message',
  ) as MessageRow;
  notifyConversationsChanged();

  try {
    const flights = await planAndInsertDeliveries(message, me, recipients, pigeons, users, await loadMarriageSlots(client, meId));
    return { message, flights };
  } catch (e) {
    throw withMessageId(e, message.id, 'send flights');
  }
}

/**
 * Repeat the flight steps for a message of mine. Recipients that already have a delivery are
 * skipped. Returns every delivery of the message (old and new), as read from the DB.
 */
export async function retryDeliveries(
  messageId: string,
  pigeonByRecipient: Record<string, string>,
): Promise<FlightRec[]> {
  const client = requireClient();
  const meId = await requireUserId(client);
  const message = unwrap(
    await client.from('messages').select('*').eq('id', messageId).maybeSingle(),
    'load message',
  ) as MessageRow | null;
  if (!message || message.sender_id !== meId) throw new ContractError('forbidden', 'not my message, or no such message');
  if (message.is_system) throw new ContractError('invalid', 'a system message has no deliveries');

  const [memberIds, existingRows] = await Promise.all([
    selectMemberIds(client, message.conversation_id),
    client.from('flights').select('*').eq('message_id', messageId).eq('kind', 'delivery'),
  ]);
  const existing = ((unwrap(existingRows, 'load deliveries') as FlightRow[] | null) ?? []).map(flightRecFromRow);
  const missing = memberIds.filter((id) => id !== meId && !existing.some((r) => r.meta.toUser === id));
  if (missing.length === 0) return existing;

  const [pigeons, users] = await Promise.all([
    checkHomePigeons(client, meId, missing, pigeonByRecipient),
    selectUsers(client, memberIds),
  ]);
  const me = users.get(meId);
  if (!me) throw new ContractError('not_signed_in', 'finish onboarding first (no profile)');
  const created = await planAndInsertDeliveries(message, me, missing, pigeons, users, await loadMarriageSlots(client, meId));
  return [...existing, ...created];
}

// ---------------------------------------------------------------------------------------------
// useMessages
// ---------------------------------------------------------------------------------------------

/** Merge rows by key; returns `prev` when nothing is new. */
function mergeBy<T>(prev: readonly T[], rows: readonly T[], key: (r: T) => string): T[] {
  const known = new Set(prev.map(key));
  const added = rows.filter((r) => {
    const k = key(r);
    if (known.has(k)) return false;
    known.add(k);
    return true;
  });
  return added.length === 0 ? (prev as T[]) : [...prev, ...added];
}

export async function fetchMessages(client: SupabaseClient, conversationId: string): Promise<MessageRow[]> {
  const rows = unwrap(
    await client
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('sent_at', { ascending: true }),
    'load messages',
  ) as MessageRow[] | null;
  return rows ?? [];
}

/** Every flight_reads row that RLS lets me read (my reads, and reads of flights I am a party of). */
export async function fetchReads(client: SupabaseClient): Promise<FlightReadRow[]> {
  return ((unwrap(await client.from('flight_reads').select('*'), 'load reads') as FlightReadRow[] | null) ?? []);
}

const sameReceipts = (a: ViewerMessage['receipts'], b: ViewerMessage['receipts']) => {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    const x = a[k];
    const y = b[k];
    return !!y && x.state === y.state && x.readAt === y.readAt && x.landedAt === y.landedAt;
  });
};

/** Pure. Two lists show the same thing (insert-only rows: the ids decide). */
export function sameViewerMessages(a: readonly ViewerMessage[], b: readonly ViewerMessage[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return (
        x.message.id === y.message.id &&
        x.direction === y.direction &&
        (x.flight?.flight.id ?? null) === (y.flight?.flight.id ?? null) &&
        x.sortKey === y.sortKey &&
        x.replyPlaceholder === y.replyPlaceholder &&
        x.body === y.body &&
        (x.swap?.at ?? null) === (y.swap?.at ?? null) &&
        sameReceipts(x.receipts, y.receipts)
      );
    })
  );
}

function useStable<T>(next: T, same: (a: T, b: T) => boolean): T {
  const ref = useRef(next);
  if (ref.current !== next && !same(ref.current, next)) ref.current = next;
  return ref.current;
}

const NO_MESSAGES: MessageRow[] = [];
const NO_READS: FlightReadRow[] = [];

/** Messages of one conversation as the signed-in user sees them (INTERFACE §8.2). */
export function useMessages(conversationId: string): Live<ViewerMessage[]> {
  const session = useSessionState();
  const me = session.userId;
  const enabled = !!me && !!conversationId;

  const messages = useLive((client) => fetchMessages(client, conversationId), [conversationId, me], {
    initial: NO_MESSAGES,
    enabled,
    channel: (client, onChange) =>
      client.channel(uniqueChannelName(`messages-${conversationId}`)).on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const row = payload.new as MessageRow | undefined;
          if (row && typeof row.id === 'string' && typeof row.body === 'string') {
            onChange((prev) => mergeBy(prev, [row], (m) => m.id));
          } else onChange();
        },
      ),
    // A recipient gets no event for the message row, only for the flight (INTERFACE §3.3 item 9).
    refetchOn: (refetch) =>
      onFlightInsert((rec) => {
        if (rec.meta.conversationId === conversationId) refetch();
      }),
  });

  const reads = useLive((client) => fetchReads(client), [me], {
    initial: NO_READS,
    enabled: !!me,
    channel: (client, onChange) =>
      client.channel(uniqueChannelName('flight-reads')).on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'flight_reads' },
        (payload) => {
          const row = payload.new as FlightReadRow | undefined;
          if (row && typeof row.flight_id === 'string') {
            onChange((prev) => mergeBy(prev, [row], (r) => r.flight_id));
          } else onChange();
        },
      ),
  });

  const flights = useConversationFlights(conversationId);
  const conversation = useConversation(conversationId);
  const nowMs = useNow(500);

  const flightIds = useMemo(() => flights.data.map((r) => r.flight.id), [flights.data]);
  const swapsLive = useSwaps(flightIds);
  // While the rows of a new flight id list load, keep the last rows: a swapped scroll must not flip.
  const lastSwaps = useRef(swapsLive.data);
  if (!swapsLive.loading) lastSwaps.current = swapsLive.data;
  const swaps = lastSwaps.current;

  const memberIds = useMemo(
    () => (conversation.data?.members ?? []).map((u) => u.id),
    [conversation.data],
  );
  const next = useMemo(
    () =>
      me
        ? buildViewerMessages({
            viewerId: me,
            messages: messages.data,
            flights: flights.data,
            reads: reads.data,
            memberIds,
            nowMs,
            swaps,
          })
        : [],
    [me, messages.data, flights.data, reads.data, memberIds, nowMs, swaps],
  );
  const data = useStable(next, sameViewerMessages);

  const refetchMessages = messages.refetch;
  const refetchReads = reads.refetch;
  const refetchFlights = flights.refetch;
  const refetchConversation = conversation.refetch;
  const refetchSwaps = swapsLive.refetch;
  const refetch = useMemo(
    () => async () => {
      await Promise.all([refetchMessages(), refetchReads(), refetchFlights(), refetchConversation(), refetchSwaps()]);
    },
    [refetchMessages, refetchReads, refetchFlights, refetchConversation, refetchSwaps],
  );

  const flightError = flights.error?.code === 'not_signed_in' ? null : flights.error;
  return {
    data,
    loading: messages.loading || flights.loading || conversation.loading || (!me && session.loading),
    error: messages.error ?? flightError ?? conversation.error ?? reads.error,
    refetch,
  };
}

const sameTeasers = (a: readonly InterceptTeaser[], b: readonly InterceptTeaser[]) =>
  a.length === b.length && a.every((x, i) => x.flightId === b[i].flightId && x.text === b[i].text);

/**
 * Teasers for deliveries to me that an interceptor caught ("A message to you was intercepted near
 * Stevenage."). ViewerMessage cannot carry them, so the chat page merges them by sortKey.
 */
export function useInterceptTeasers(conversationId: string): InterceptTeaser[] {
  const me = useSessionState().userId;
  const flights = useConversationFlights(conversationId);
  const nowMs = useNow(1000);
  const next = useMemo(
    () => (me ? buildInterceptTeasers({ viewerId: me, flights: flights.data, towns: towns as Town[], nowMs }) : []),
    [me, flights.data, nowMs],
  );
  return useStable(next, sameTeasers);
}
