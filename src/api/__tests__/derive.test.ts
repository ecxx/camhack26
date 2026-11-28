import { describe, expect, it } from 'vitest';
import type { Flight, LngLat, Town } from '../../engine';
import type { FlightRec, MessageRow } from '../contract';
import {
  buildInterceptTeasers,
  buildViewerMessages,
  deriveReceipt,
  estimateEta,
  pickTypingIndicator,
  trackFirstSeen,
  typingVisibleAt,
  weightLabel,
} from '../derive';

const H = 3_600_000;
const flight = (o: Partial<Flight> & { id: string }): Flight => ({
  kind: 'delivery',
  pigeonId: null,
  seed: 's',
  path: [
    [0, 52],
    [0, 53],
  ],
  timeline: [{ durMs: H, kmPerMs: 111 / H, state: 'flying', startKm: 0 }],
  departsAt: 0,
  arrivesAt: H,
  outcome: 'delivered',
  distanceKm: 111,
  payloadMult: 1,
  rainMm: 0,
  damage: 0,
  ...o,
});
const rec = (f: Flight, from: string, to: string, messageId: string | null): FlightRec => ({
  flight: f,
  meta: {
    conversationId: 'c',
    messageId,
    fromUser: from,
    toUser: to,
    createdBy: from,
    origin: f.path[0],
    dest: f.path[f.path.length - 1],
  },
});
const msg = (id: string, sender: string, sent_at: number, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  conversation_id: 'c',
  sender_id: sender,
  body: id,
  reply_to: null,
  sent_at,
  sender_tz: 'Europe/London',
  is_system: false,
  ...extra,
});

describe('deriveReceipt', () => {
  const d = flight({ id: 'd' });
  const ret = flight({ id: 'r', kind: 'return', departsAt: 2 * H, arrivesAt: 3 * H });
  it('hides everything until the return lands', () => {
    expect(deriveReceipt({ delivery: d, returnFlight: null, readAt: 1, nowMs: 10 * H }).state).toBe('in_flight');
    const r = deriveReceipt({ delivery: d, returnFlight: ret, readAt: 1, nowMs: 3 * H - 1 });
    expect(r).toEqual({ state: 'in_flight', readAt: null, landedAt: null });
  });
  it('seen when read before the return departed', () => {
    expect(deriveReceipt({ delivery: d, returnFlight: ret, readAt: 2 * H, nowMs: 3 * H }).state).toBe('seen');
  });
  it('delivered when unread or read late', () => {
    expect(deriveReceipt({ delivery: d, returnFlight: ret, readAt: null, nowMs: 3 * H }).state).toBe('delivered');
    expect(deriveReceipt({ delivery: d, returnFlight: ret, readAt: 2 * H + 1, nowMs: 3 * H }).state).toBe('delivered');
  });
  it('lost after the limp home', () => {
    const lost = flight({ id: 'l', outcome: 'lost' });
    expect(deriveReceipt({ delivery: lost, returnFlight: ret, readAt: null, nowMs: 3 * H }).state).toBe('lost');
    expect(deriveReceipt({ delivery: lost, returnFlight: null, readAt: null, nowMs: 3 * H }).state).toBe('in_flight');
  });
});

describe('buildViewerMessages', () => {
  const me = 'me';
  const sam = 'sam';
  const base = { viewerId: me, reads: [], memberIds: [me, sam] };

  it('reply lands before the question: sorted by sortKey, placeholder when the parent is missing', () => {
    // Sam's question is slow (arrives at 5h), my reply was sent at 1h.
    const q = msg('q', sam, 0);
    const a = msg('a', me, H, { reply_to: 'q' });
    const flights = [rec(flight({ id: 'dq', departsAt: 0, arrivesAt: 5 * H }), sam, me, 'q')];
    const early = buildViewerMessages({ ...base, messages: [q, a], flights, nowMs: 2 * H });
    expect(early.map((m) => m.message.id)).toEqual(['a']);
    expect(early[0].replyPlaceholder).toBe(true);
    const late = buildViewerMessages({ ...base, messages: [q, a], flights, nowMs: 6 * H });
    expect(late.map((m) => m.message.id)).toEqual(['a', 'q']);
    expect(late[0].replyPlaceholder).toBe(false);
    expect(late[1].sortKey).toBe(5 * H);
  });

  it('hides received messages before arrival, when lost or caught', () => {
    const m1 = msg('m1', sam, 0);
    const m2 = msg('m2', sam, 0);
    const m3 = msg('m3', sam, 0);
    const d1 = flight({ id: 'd1', arrivesAt: 2 * H });
    const d2 = flight({ id: 'd2', arrivesAt: H, outcome: 'lost' });
    const d3 = flight({ id: 'd3', arrivesAt: 2 * H });
    const chase = flight({ id: 'c3', kind: 'intercept', parentFlightId: 'd3', caughtAt: H, arrivesAt: H });
    const flights = [rec(d1, sam, me, 'm1'), rec(d2, sam, me, 'm2'), rec(d3, sam, me, 'm3'), rec(chase, sam, me, 'x')];
    expect(buildViewerMessages({ ...base, messages: [m1, m2, m3], flights, nowMs: 2 * H - 1 })).toEqual([]);
    expect(buildViewerMessages({ ...base, messages: [m1, m2, m3], flights, nowMs: 9 * H }).map((m) => m.message.id)).toEqual(['m1']);
  });

  it('sent messages carry receipts per member', () => {
    const m = msg('m', me, 0);
    const d = flight({ id: 'd', arrivesAt: H });
    const r = flight({ id: 'r', kind: 'return', parentFlightId: 'd', departsAt: H, arrivesAt: 2 * H });
    const flights = [rec(d, me, sam, 'm'), rec(r, sam, me, null)];
    const reads = [{ flight_id: 'd', reader_id: sam, read_at: H }];
    const at = (nowMs: number) => buildViewerMessages({ ...base, reads, messages: [m], flights, nowMs })[0].receipts[sam];
    expect(at(H + 5).state).toBe('in_flight');
    expect(at(2 * H).state).toBe('seen');
  });

  it('shows intercepted on the sender receipt only after the return lands', () => {
    const m = msg('m', me, 0);
    const d = flight({ id: 'd', arrivesAt: 3 * H });
    const chase = flight({ id: 'c', kind: 'intercept', parentFlightId: 'd', caughtAt: H, arrivesAt: H });
    const r = flight({ id: 'r', kind: 'return', parentFlightId: 'd', departsAt: H, arrivesAt: 2 * H });
    const flights = [rec(d, me, sam, 'm'), rec(chase, me, sam, 'sys'), rec(r, sam, me, null)];
    const at = (nowMs: number) => buildViewerMessages({ ...base, messages: [m], flights, nowMs })[0].receipts[sam].state;
    expect(at(H + 1)).toBe('in_flight');
    expect(at(2 * H)).toBe('intercepted');
  });

  it('system message shows only when the target escaped', () => {
    const sys = msg('sys', sam, H, { is_system: true, reply_to: 'm' });
    const escaped = flight({ id: 'c', kind: 'intercept', caughtAt: null, arrivesAt: 2 * H });
    const f = [rec(escaped, sam, me, 'sys')];
    expect(buildViewerMessages({ ...base, messages: [sys], flights: f, nowMs: 3 * H })).toHaveLength(1);
    expect(buildViewerMessages({ ...base, messages: [sys], flights: f, nowMs: H })).toHaveLength(0);
    const caught = [rec(flight({ id: 'c', kind: 'intercept', caughtAt: H, arrivesAt: H }), sam, me, 'sys')];
    expect(buildViewerMessages({ ...base, messages: [sys], flights: caught, nowMs: 3 * H })).toHaveLength(0);
  });

  it('builds the teaser for a caught delivery', () => {
    const d = flight({ id: 'd', arrivesAt: 3 * H });
    const chase = flight({ id: 'c', kind: 'intercept', parentFlightId: 'd', caughtAt: H, arrivesAt: H });
    const towns: Town[] = [{ name: 'Stevenage', lat: 52.4, lng: 0 }];
    const flights = [rec(d, sam, me, 'm'), rec(chase, sam, me, 'sys')];
    expect(buildInterceptTeasers({ viewerId: me, flights, towns, nowMs: H - 1 })).toEqual([]);
    const t = buildInterceptTeasers({ viewerId: me, flights, towns, nowMs: H });
    expect(t[0].text).toBe('A message to you was intercepted near Stevenage.');
  });
});

describe('typing', () => {
  const homes: Record<string, LngLat> = { me: [0, 52], sam: [0, 53] }; // about 111 km
  it('visibleAt adds distance / 80 km/h', () => {
    const v = typingVisibleAt({ at: 1000 }, homes.sam, homes.me);
    expect(v - 1000).toBeCloseTo((111.19 / 80) * H, -4);
  });
  const pings = [{ id: 1, userId: 'sam', at: 0 }];
  const vis = typingVisibleAt(pings[0], homes.sam, homes.me);
  it('is null before arrival and for own pings', () => {
    expect(pickTypingIndicator(pings, 'me', homes, vis - 1, 0)).toBeNull();
    expect(pickTypingIndicator([{ id: 2, userId: 'me', at: 0 }], 'me', homes, vis + 1, 0)).toBeNull();
  });
  it('stays 5 virtual minutes or 8 real seconds, whichever is longer', () => {
    const seen = new Map([[1, 1000]]);
    const opts = { firstSeenRealMs: seen };
    expect(pickTypingIndicator(pings, 'me', homes, vis + 60_000, 99_999, opts)?.username).toBe('Someone');
    expect(pickTypingIndicator(pings, 'me', homes, vis + 10 * 60_000, 5000, opts)).not.toBeNull();
    expect(pickTypingIndicator(pings, 'me', homes, vis + 10 * 60_000, 9001, opts)).toBeNull();
  });
  it('picks the newest arrived ping', () => {
    const two = [...pings, { id: 3, userId: 'sam', at: 60_000 }];
    const r = pickTypingIndicator(two, 'me', homes, vis + 120_000, 0, { usernames: { sam: 'Sam' } });
    expect(r?.pingAt).toBe(60_000);
    expect(r?.username).toBe('Sam');
    expect(r?.agoMs).toBe(vis + 60_000);
  });
  it('trackFirstSeen records arrival once', () => {
    const a = trackFirstSeen(new Map(), pings, 'me', homes, vis + 1, 500);
    expect(a.get(1)).toBe(500);
    expect(trackFirstSeen(a, pings, 'me', homes, vis + 2, 900).get(1)).toBe(500);
    expect(trackFirstSeen(new Map(), pings, 'me', homes, vis - 1, 500).size).toBe(0);
  });
});

describe('estimateEta', () => {
  it('uses payload and hunger multipliers', () => {
    const fed = estimateEta({ distanceKm: 80, chars: 0, baseSpeedKmh: 80, fedAt: 0, nowMs: 0 });
    expect(fed.etaMs).toBeCloseTo(H);
    const heavy = estimateEta({ distanceKm: 80, chars: 280, baseSpeedKmh: 80, fedAt: 0, nowMs: 0 });
    expect(heavy.speedKmh).toBeCloseTo(52);
    const starving = estimateEta({ distanceKm: 80, chars: 0, baseSpeedKmh: 80, fedAt: 0, nowMs: 100 * H });
    expect(starving.speedKmh).toBeCloseTo(60);
    expect(estimateEta({ distanceKm: 80, chars: 0, baseSpeedKmh: 80, fedAt: 0, nowMs: 0, tailKmh: 20 }).speedKmh).toBe(100);
  });
  it('labels weight', () => {
    expect(weightLabel(5)).toContain('light');
    expect(weightLabel(280)).toContain('heavy');
  });
});
