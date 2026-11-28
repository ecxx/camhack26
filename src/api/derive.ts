// Pure derivations for the chat UI (U2). No Supabase, no clock reads: time is a parameter.
// Spec: docs/INTERFACE.md sections 8.2, 8.3 and 10, TECH.md sections 8.1, 8.2, 8.4 and 8.7.

import {
  bearingDeg,
  effectiveEnd,
  greatCirclePath,
  haversineKm,
  hungerSpeedMult,
  isMarried,
  nearestTown,
  payloadMult,
  PERSONALITIES,
  positionAt,
  smudge,
  weatherAt,
  windEffect,
  type Flight,
  type LngLat,
  type Personality,
  type Town,
  type WeatherPoint,
} from '../engine';
import {
  TYPING_PING_SPEED_KMH,
  carriedMessageId,
  type FlightReadRow,
  type FlightRec,
  type FlightSwapRow,
  type MessageRow,
  type RainDamage,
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
 * for the limp home. A married delivery has no return: its state is 'married' from the marriage time.
 * The `intercepted` state needs the intercept children: see buildViewerMessages.
 */
export function deriveReceipt(input: {
  delivery: Flight;
  returnFlight: Flight | null;
  readAt: number | null;
  nowMs: number;
}): Receipt {
  const { delivery, returnFlight, readAt, nowMs } = input;
  // A married pigeon never flies home: the sender learns at the marriage time (TECH 7).
  // A married delivery that an interceptor caught first has a return flight, so it takes the normal path.
  if (!returnFlight && isMarried(delivery)) {
    if (nowMs < delivery.arrivesAt) return { state: 'in_flight', readAt: null, landedAt: null };
    return { state: 'married', readAt: null, landedAt: delivery.arrivesAt };
  }
  if (!returnFlight || returnFlight.arrivesAt > nowMs) {
    return { state: 'in_flight', readAt: null, landedAt: null };
  }
  const landedAt = returnFlight.arrivesAt;
  if (delivery.outcome === 'lost') return { state: 'lost', readAt: null, landedAt };
  if (readAt != null && readAt <= returnFlight.departsAt) return { state: 'seen', readAt, landedAt };
  return { state: 'delivered', readAt, landedAt };
}

// ---------------------------------------------------------------------------------------------
// Rain damage (TECH 8.8, task 15)
// ---------------------------------------------------------------------------------------------

/**
 * The copy of `body` that `flight` delivers. null when the rain did not change the text.
 * Pure: compute it again each time and never store the result.
 */
export function rainDamage(body: string, flight: Flight): RainDamage | null {
  const damaged = smudge(body, flight.damage, flight.seed);
  if (damaged === body) return null;
  const label = flight.timeline.find((s) => s.event === 'rain' && s.label)?.label ?? null;
  const dropped = flight.timeline.some((s) => s.event === 'dropped');
  return { body: damaged, damage: flight.damage, label, dropped };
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
  /** flight_swaps rows of these flights (TECH 8.9). Default: none. */
  swaps?: readonly FlightSwapRow[];
}

export function buildViewerMessages(input: BuildViewerMessagesInput): ViewerMessage[] {
  const { viewerId, messages, flights, reads, memberIds, nowMs } = input;
  const swaps = input.swaps ?? [];
  const messageById = new Map(messages.map((m) => [m.id, m]));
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
          if (caught && receipt.state === 'married') {
            // Caught before the marriage: it did not happen. Wait for the limp home.
            receipts[member] = { state: 'in_flight', readAt: null, landedAt: null };
          } else if (caught && receipt.state !== 'in_flight') {
            receipts[member] = { state: 'intercepted', readAt: null, landedAt: receipt.landedAt };
          } else if (receipt.state === 'seen' || receipt.state === 'delivered') {
            // The sender learns about the rain only when the return pigeon lands (TECH 8.8).
            receipts[member] = { ...receipt, rain: rainDamage(message.body, d) };
          } else {
            receipts[member] = receipt;
          }
        }
      }
      out.push({
        message,
        direction: 'sent',
        flight: null,
        sortKey: message.sent_at,
        replyPlaceholder: false,
        receipts,
        body: message.body,
        rain: null,
      });
      continue;
    }

    // Received: my own flight only. Never show it before it lands.
    if (message.is_system) {
      const rec = flights.find(
        (r) => r.flight.kind === 'intercept' && r.meta.messageId === message.id && r.meta.toUser === viewerId,
      );
      // The system message shows only if the target escaped and the chaser landed.
      if (!rec || rec.flight.caughtAt != null || nowMs < rec.flight.arrivesAt) continue;
      out.push({
        message,
        direction: 'received',
        flight: rec,
        sortKey: rec.flight.arrivesAt,
        replyPlaceholder: false,
        receipts: {},
        body: message.body,
        rain: null,
      });
      continue;
    }
    // A received scroll is built from my delivery flight below (it can carry another message).
  }

  // Received scrolls: one for each delivery flight to me. A swap can make the flight carry another
  // message (TECH 8.9), so the loop is over flights, not over messages. In a 1:1 crossing the carried
  // message can be one that I sent: it shows once as sent and once as received (no dedupe by message id).
  const swapOf = (flightId: string) => swaps.find((s) => s.flight_a === flightId || s.flight_b === flightId) ?? null;
  for (const rec of flights) {
    const f = rec.flight;
    if (f.kind !== 'delivery' || rec.meta.toUser !== viewerId || !rec.meta.messageId) continue;
    const own = messageById.get(rec.meta.messageId);
    if (!own || own.is_system) continue;
    if (f.outcome !== 'delivered' || nowMs < f.arrivesAt) continue;
    if (effectiveEnd(f, allFlights) < f.arrivesAt) continue;
    const swap = swapOf(f.id);
    const otherId = swap ? (swap.flight_a === f.id ? swap.flight_b : swap.flight_a) : null;
    const otherRec = otherId ? flights.find((r) => r.flight.id === otherId) : undefined;
    let message = own;
    let swapInfo: ViewerMessage['swap'] = null;
    if (swap && otherRec) {
      const carriedId = carriedMessageId(
        { message_id: rec.meta.messageId, arrives_at: f.arrivesAt },
        swap,
        { message_id: otherRec.meta.messageId ?? null },
      );
      const carried = carriedId ? messageById.get(carriedId) : undefined;
      if (carried && carriedId !== rec.meta.messageId) {
        message = carried;
        swapInfo = { at: swap.at, own: carried.sender_id === viewerId };
      }
    }
    // The carried body gets the damage of the flight that delivers it (TECH 8.8, 8.9).
    const rain = rainDamage(message.body, f);
    out.push({
      message,
      direction: 'received',
      flight: rec,
      sortKey: f.arrivesAt,
      replyPlaceholder: false,
      receipts: {},
      body: rain ? rain.body : message.body,
      rain,
      swap: swapInfo,
    });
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
 * it with the result on each tick. Pings that have not arrived, or arrived more than `maxAgeVirtualMs`
 * ago, have no entry. Set `maxAgeVirtualMs` to the virtual span of the 8 real s window at the clock speed.
 */
export function trackFirstSeen(
  prev: ReadonlyMap<number, number>,
  pings: readonly PingLike[],
  viewerId: string,
  homesByUser: Readonly<Record<string, LngLat>>,
  nowVirtualMs: number,
  nowRealMs: number,
  maxAgeVirtualMs: number = TYPING_MIN_VIRTUAL_MS,
): Map<number, number> {
  const next = new Map(prev);
  const viewerHome = homesByUser[viewerId];
  if (!viewerHome) return next;
  for (const p of pings) {
    const home = homesByUser[p.userId];
    if (p.userId === viewerId || !home || next.has(p.id)) continue;
    const visibleAt = typingVisibleAt(p, home, viewerHome);
    // A ping that arrived long ago is stale: do not show it again on a page load.
    if (visibleAt <= nowVirtualMs && nowVirtualMs - visibleAt < maxAgeVirtualMs) next.set(p.id, nowRealMs);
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

/** Sample points along the route for the compose wind: one Open-Meteo call (TECH 8.7, task 10). */
export function routeSamplePoints(origin: LngLat, dest: LngLat, n = 5): LngLat[] {
  if (haversineKm(origin, dest) < 1) return [origin, dest];
  return greatCirclePath(origin, dest, n);
}

/**
 * Mean tailwind (km/h, negative = headwind) along the straight route, from weather fetched once.
 * Each leg between two samples uses the wind of the nearest weather point at `realMs`. Pure:
 * call it on each keystroke without a new fetch. No weather: 0.
 */
export function routeTailKmh(origin: LngLat, dest: LngLat, weather: readonly WeatherPoint[], realMs: number, n = 5): number {
  if (weather.length === 0) return 0;
  const pts = routeSamplePoints(origin, dest, n);
  let sumKm = 0;
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const km = haversineKm(a, b);
    if (km <= 0) continue;
    const mid: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const wx = weatherAt(weather, mid, realMs);
    // The tail component does not depend on the air speed.
    sum += windEffect(1, wx.windKmh, wx.windDirFrom, bearingDeg(a, b)).tailKmh * km;
    sumKm += km;
  }
  return sumKm > 0 ? sum / sumKm : 0;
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
