// Pure derivations for the chat UI (U2). No Supabase, no clock reads: time is a parameter.
// Spec: docs/INTERFACE.md sections 8.2, 8.3 and 10, TECH.md sections 8.1, 8.2, 8.4 and 8.7.

import {
  effectiveEnd,
  haversineKm,
  hungerSpeedMult,
  nearestTown,
  payloadMult,
  PERSONALITIES,
  positionAt,
  type Flight,
  type LngLat,
  type Personality,
  type Town,
} from '../engine';
import {
  TYPING_PING_SPEED_KMH,
  type FlightReadRow,
  type FlightRec,
  type MessageRow,
  type Receipt,
  type TypingIndicator,
  type ViewerMessage,
} from './contract';

// ---------------------------------------------------------------------------------------------
// Receipts (INTERFACE 8.3)
// ---------------------------------------------------------------------------------------------

/**
 * Receipt of one delivery. The sender learns nothing until the return flight lands, so every
 * state other than in_flight needs `returnFlight.arrivesAt <= nowMs`. A lost delivery also waits
 * for the limp home. The `intercepted` state needs the intercept children: see buildViewerMessages.
 */
export function deriveReceipt(input: {
  delivery: Flight;
  returnFlight: Flight | null;
  readAt: number | null;
  nowMs: number;
}): Receipt {
  const { delivery, returnFlight, readAt, nowMs } = input;
  if (!returnFlight || returnFlight.arrivesAt > nowMs) {
    return { state: 'in_flight', readAt: null, landedAt: null };
  }
  const landedAt = returnFlight.arrivesAt;
  if (delivery.outcome === 'lost') return { state: 'lost', readAt: null, landedAt };
  if (readAt != null && readAt <= returnFlight.departsAt) return { state: 'seen', readAt, landedAt };
  return { state: 'delivered', readAt, landedAt };
}

// ---------------------------------------------------------------------------------------------
// Viewer messages (INTERFACE 8.2)
// ---------------------------------------------------------------------------------------------

export interface BuildViewerMessagesInput {
  viewerId: string;
  messages: readonly MessageRow[];
  /** All flights of the conversation that RLS lets the viewer read. */
  flights: readonly FlightRec[];
  reads: readonly FlightReadRow[];
  memberIds: readonly string[];
  nowMs: number;
}

export function buildViewerMessages(input: BuildViewerMessagesInput): ViewerMessage[] {
  const { viewerId, messages, flights, reads, memberIds, nowMs } = input;
  const allFlights = flights.map((r) => r.flight);
  const others = memberIds.filter((id) => id !== viewerId);

  const deliveryFor = (messageId: string, toUser: string) =>
    flights.find((r) => r.flight.kind === 'delivery' && r.meta.messageId === messageId && r.meta.toUser === toUser);
  const returnOf = (deliveryId: string) =>
    flights.find((r) => r.flight.kind === 'return' && r.flight.parentFlightId === deliveryId)?.flight ?? null;
  const readAtOf = (deliveryId: string, readerId: string) =>
    reads.find((r) => r.flight_id === deliveryId && r.reader_id === readerId)?.read_at ?? null;

  const out: ViewerMessage[] = [];
  for (const message of messages) {
    if (message.sender_id === viewerId) {
      const receipts: Record<string, Receipt> = {};
      if (!message.is_system) {
        for (const member of others) {
          const rec = deliveryFor(message.id, member);
          if (!rec) {
            receipts[member] = { state: 'in_flight', readAt: null, landedAt: null };
            continue;
          }
          const d = rec.flight;
          const ret = returnOf(d.id);
          const receipt = deriveReceipt({ delivery: d, returnFlight: ret, readAt: readAtOf(d.id, member), nowMs });
          const caught = effectiveEnd(d, allFlights) < d.arrivesAt;
          receipts[member] =
            caught && receipt.state !== 'in_flight' ? { state: 'intercepted', readAt: null, landedAt: receipt.landedAt } : receipt;
        }
      }
      out.push({ message, direction: 'sent', flight: null, sortKey: message.sent_at, replyPlaceholder: false, receipts });
      continue;
    }

    // Received: my own flight only. Never show it before it lands.
    if (message.is_system) {
      const rec = flights.find(
        (r) => r.flight.kind === 'intercept' && r.meta.messageId === message.id && r.meta.toUser === viewerId,
      );
      // The system message shows only if the target escaped and the chaser landed.
      if (!rec || rec.flight.caughtAt != null || nowMs < rec.flight.arrivesAt) continue;
      out.push({ message, direction: 'received', flight: rec, sortKey: rec.flight.arrivesAt, replyPlaceholder: false, receipts: {} });
      continue;
    }
    const rec = deliveryFor(message.id, viewerId);
    if (!rec) continue;
    const f = rec.flight;
    if (f.outcome !== 'delivered' || nowMs < f.arrivesAt) continue;
    if (effectiveEnd(f, allFlights) < f.arrivesAt) continue;
    out.push({ message, direction: 'received', flight: rec, sortKey: f.arrivesAt, replyPlaceholder: false, receipts: {} });
  }

  const visible = new Set(out.map((v) => v.message.id));
  for (const v of out) {
    v.replyPlaceholder = v.message.reply_to != null && !visible.has(v.message.reply_to);
  }
  // Stable sort: sent by sent_at, received by arrivesAt.
  return out.sort((a, b) => a.sortKey - b.sortKey);
}

export interface InterceptTeaser {
  /** The caught delivery flight. */
  flightId: string;
  /** caughtAt. The teaser shows from this time. */
  sortKey: number;
  /** Example: "A message to you was intercepted near Stevenage." */
  text: string;
}

/**
 * ViewerMessage cannot hold a teaser (contract gap). This returns the teasers separately.
 * The chat page can merge them into the list by sortKey. The body is never exposed.
 */
export function buildInterceptTeasers(input: {
  viewerId: string;
  flights: readonly FlightRec[];
  towns: readonly Town[];
  nowMs: number;
}): InterceptTeaser[] {
  const { viewerId, flights, towns, nowMs } = input;
  const out: InterceptTeaser[] = [];
  for (const chase of flights) {
    const c = chase.flight;
    if (c.kind !== 'intercept' || c.caughtAt == null || chase.meta.toUser !== viewerId) continue;
    if (nowMs < c.caughtAt) continue;
    const target = flights.find((r) => r.flight.id === c.parentFlightId);
    if (!target) continue;
    const pos = positionAt(target.flight, c.caughtAt, c.caughtAt);
    const near = nearestTown(towns, [pos.lng, pos.lat]);
    out.push({
      flightId: target.flight.id,
      sortKey: c.caughtAt,
      text: `A message to you was intercepted near ${near ? near.town.name : 'the coast'}.`,
    });
  }
  return out.sort((a, b) => a.sortKey - b.sortKey);
}

// ---------------------------------------------------------------------------------------------
// Typing (INTERFACE 10, TECH 8.2)
// ---------------------------------------------------------------------------------------------

export const TYPING_MIN_VIRTUAL_MS = 5 * 60_000;
export const TYPING_MIN_REAL_MS = 8_000;

export interface PingLike {
  id: number;
  userId: string;
  /** Virtual ms. */
  at: number;
}

/** Virtual ms at which a ping reaches the viewer: at + straight-line km / 80 km/h. */
export function typingVisibleAt(ping: { at: number }, senderHome: LngLat, viewerHome: LngLat): number {
  return ping.at + (haversineKm(senderHome, viewerHome) / TYPING_PING_SPEED_KMH) * 3_600_000;
}

/**
 * Real ms at which each arrived ping was first seen. The hook keeps this map in a ref and replaces
 * it with the result on each tick. Pings that have not arrived have no entry.
 */
export function trackFirstSeen(
  prev: ReadonlyMap<number, number>,
  pings: readonly PingLike[],
  viewerId: string,
  homesByUser: Readonly<Record<string, LngLat>>,
  nowVirtualMs: number,
  nowRealMs: number,
): Map<number, number> {
  const next = new Map(prev);
  const viewerHome = homesByUser[viewerId];
  if (!viewerHome) return next;
  for (const p of pings) {
    const home = homesByUser[p.userId];
    if (p.userId === viewerId || !home || next.has(p.id)) continue;
    if (typingVisibleAt(p, home, viewerHome) <= nowVirtualMs) next.set(p.id, nowRealMs);
  }
  return next;
}

/**
 * The newest arrived ping of another member, or null. It stays visible while
 * `nowVirtual - visibleAt < 5 virtual min` or `nowReal - firstSeenReal < 8 real s` (the longer wins).
 * A ping without a firstSeenRealMs entry uses the virtual rule only.
 */
export function pickTypingIndicator(
  pings: readonly PingLike[],
  viewerId: string,
  homesByUser: Readonly<Record<string, LngLat>>,
  nowVirtualMs: number,
  nowRealMs: number,
  opts: { usernames?: Readonly<Record<string, string>>; firstSeenRealMs?: ReadonlyMap<number, number> } = {},
): TypingIndicator | null {
  const viewerHome = homesByUser[viewerId];
  if (!viewerHome) return null;
  let best: { ping: PingLike; visibleAt: number } | null = null;
  for (const p of pings) {
    const home = homesByUser[p.userId];
    if (p.userId === viewerId || !home) continue;
    const visibleAt = typingVisibleAt(p, home, viewerHome);
    if (visibleAt > nowVirtualMs) continue;
    if (!best || visibleAt > best.visibleAt || (visibleAt === best.visibleAt && p.at > best.ping.at)) best = { ping: p, visibleAt };
  }
  if (!best) return null;
  const seen = opts.firstSeenRealMs?.get(best.ping.id);
  const virtualAlive = nowVirtualMs - best.visibleAt < TYPING_MIN_VIRTUAL_MS;
  const realAlive = seen != null && nowRealMs - seen < TYPING_MIN_REAL_MS;
  if (!virtualAlive && !realAlive) return null;
  return {
    userId: best.ping.userId,
    username: opts.usernames?.[best.ping.userId] ?? 'Someone',
    pingAt: best.ping.at,
    visibleAt: best.visibleAt,
    agoMs: nowVirtualMs - best.ping.at,
  };
}

// ---------------------------------------------------------------------------------------------
// Compose estimate (TECH 8.7, task 10)
// ---------------------------------------------------------------------------------------------

export interface EtaInput {
  distanceKm: number;
  chars: number;
  baseSpeedKmh: number;
  fedAt: number;
  nowMs: number;
  /** Tailwind in km/h (negative = headwind). Default 0. */
  tailKmh?: number;
  /** Optional: applies the personality speed multiplier. */
  personality?: Personality;
}

export interface EtaEstimate {
  speedKmh: number;
  etaMs: number;
}

/** Naive estimate: distance / (base x payload x hunger x personality + tail). No events. */
export function estimateEta(input: EtaInput): EtaEstimate {
  const air =
    input.baseSpeedKmh *
    payloadMult(input.chars) *
    hungerSpeedMult(input.nowMs, input.fedAt) *
    (input.personality ? PERSONALITIES[input.personality].speed : 1);
  const speedKmh = Math.max(air + (input.tailKmh ?? 0), 1);
  return { speedKmh, etaMs: (input.distanceKm / speedKmh) * 3_600_000 };
}

export function weightLabel(chars: number): string {
  if (chars <= 40) return '🪶 light';
  if (chars <= 120) return '✉️ normal';
  if (chars <= 200) return '🎒 weighty';
  return '📦 heavy';
}

/** "2h 05m", "45m", "3d 4h". */
export function formatDuration(ms: number): string {
  const min = Math.max(Math.round(ms / 60_000), 0);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ${String(min % 60).padStart(2, '0')}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
