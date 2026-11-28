/** All mock data for the design playground. Nothing here touches Supabase. */
import { PLACES, kmBetween, type LngLat, type PlaceId } from './geo';
import type { IconName } from '../ui/Icon';
import {
  carryingText, eventText, payloadMultOf, jetlagReturnCard, ledgerLine, lostCard, noNewsNote, pigeonNote, seenNote, swapCard, windLine,
  type EventInput,
} from '../copy/templates';

export type Personality = 'lazy' | 'showoff' | 'loyal' | 'chaotic';
export type Skin = 'classic' | 'sunset' | 'mint' | 'lavender' | 'golden' | 'night';
export type PigeonStatus = 'home' | 'outbound' | 'waiting' | 'returning' | 'incoming' | 'limping';
export type Tone = 'sun' | 'sky' | 'coral' | 'mint' | 'lilac' | 'bubblegum' | 'paper' | 'ink';

export const PERSONALITY: Record<Personality, { icon: IconName; label: string; blurb: string; tone: Tone }> = {
  lazy: { icon: 'moon', label: 'Lazy', blurb: 'Naps a lot. Cannot walk past a chippy.', tone: 'lilac' },
  showoff: { icon: 'sunglasses', label: 'Show-off', blurb: 'Takes the scenic route so people see. Never says no to a race.', tone: 'sun' },
  loyal: { icon: 'heart', label: 'Loyal', blurb: 'Hardly ever stops. Flies home 15% faster.', tone: 'mint' },
  chaotic: { icon: 'spiral', label: 'Chaotic', blurb: 'Things happen around this bird. Mostly bad ones.', tone: 'bubblegum' },
};

export const STATUS: Record<PigeonStatus, { label: string; icon: IconName; tone: Tone }> = {
  home: { label: 'Home', icon: 'home', tone: 'mint' },
  outbound: { label: 'On the way', icon: 'bird', tone: 'sky' },
  waiting: { label: 'At a window', icon: 'window', tone: 'sun' },
  returning: { label: 'Heading home', icon: 'return', tone: 'lilac' },
  incoming: { label: 'Breadcrumbs out', icon: 'bread', tone: 'bubblegum' },
  limping: { label: 'Limping back', icon: 'bandage', tone: 'coral' },
};

export interface User {
  id: string;
  name: string;
  home: PlaceId | 'newyork';
  homeLabel: string;
  tone: Tone;
}

export const ME = 'me';
export const USERS: Record<string, User> = {
  me: { id: 'me', name: 'Cam', home: 'cambridge', homeLabel: 'Cambridge', tone: 'sun' },
  sam: { id: 'sam', name: 'Sam', home: 'edinburgh', homeLabel: 'Edinburgh', tone: 'sky' },
  alex: { id: 'alex', name: 'Alex', home: 'bristol', homeLabel: 'Bristol', tone: 'mint' },
  mum: { id: 'mum', name: 'Mum', home: 'plymouth', homeLabel: 'Plymouth', tone: 'bubblegum' },
  jo: { id: 'jo', name: 'Jo', home: 'newyork', homeLabel: 'New York', tone: 'lilac' },
};

export const NEW_YORK: LngLat = [-74.006, 40.7128];
export const homeOf = (u: User): LngLat => (u.home === 'newyork' ? NEW_YORK : PLACES[u.home].at);
export const kmTo = (id: string) => Math.round(kmBetween(homeOf(USERS.me), homeOf(USERS[id])));

export interface Pigeon {
  id: string;
  name: string;
  personality: Personality;
  skin: Skin;
  status: PigeonStatus;
  speedKmh: number;
  /** 0 = well fed, 1 = starving. */
  hunger: number;
  deliveries: number;
  source: 'starter' | 'wild' | 'egg';
  note?: string;
  jetlag?: boolean;
  flightId?: string;
  /** Who the current flight is to / from (derived from the flight's conversation member). */
  person?: string;
  /** Nearest town where the last delivery was lost (derived from the lost flight). */
  lostOver?: string;
}

export const PIGEONS: Pigeon[] = [
  { id: 'p1', name: 'Gerald', personality: 'lazy', skin: 'classic', status: 'home', speedKmh: 72, hunger: 0.1, deliveries: 14, source: 'starter' },
  { id: 'p2', name: 'Beyoncé', personality: 'showoff', skin: 'golden', status: 'outbound', speedKmh: 84, hunger: 0.3, deliveries: 9, source: 'starter', flightId: 'f1', person: 'Sam' },
  { id: 'p3', name: 'Dave', personality: 'loyal', skin: 'mint', status: 'limping', speedKmh: 46, hunger: 0.6, deliveries: 21, source: 'egg', flightId: 'f3b', lostOver: 'Swindon' },
  { id: 'p4', name: 'Kevin', personality: 'chaotic', skin: 'lavender', status: 'returning', speedKmh: 88, hunger: 0.0, deliveries: 4, source: 'wild', flightId: 'f2', person: 'Alex' },
  { id: 'p5', name: 'Pudding', personality: 'lazy', skin: 'sunset', status: 'returning', speedKmh: 56, hunger: 0.85, deliveries: 2, source: 'egg', jetlag: true, flightId: 'f8', person: 'Jo' },
].map((p) => ({ ...p, note: noteFor(p as Pigeon) })) as Pigeon[];

/** The loft note, built only from fields the real pigeon row and its flights have. */
export function noteFor(p: Pigeon): string {
  return p.status === 'incoming' ? '' : pigeonNote({ name: p.name, personality: p.personality, status: p.status, person: p.person, lostOver: p.lostOver, jetlag: p.jetlag });
}

export const SEEDS = 34;
export const FEED_COST = 2;
export const BREADCRUMB_COST = 10;

// ---------------------------------------------------------------- flights

export type FlightKind = 'delivery' | 'return' | 'intercept' | 'wild';

export interface Seg {
  /** Duration in virtual minutes. */
  min: number;
  /** Fraction of the route reached at the end of this segment. */
  to: number;
  state: 'flying' | 'stalled' | 'lost';
  label?: string;
  icon?: IconName;
  /** Short text for the map bubble. */
  bubble?: string;
  /** Ground speed in km/h, for the wind line. */
  kmh?: number;
  wind?: string;
  /** The engine's event input. The label, icon and bubble above come from eventText(event). */
  event?: EventInput;
}

/** A timeline segment. Text comes from the shared templates, as the real engine would produce it. */
const seg = (min: number, to: number, state: Seg['state'], event?: EventInput, extra: Partial<Seg> = {}): Seg => ({
  min,
  to,
  state,
  ...(event ? { event, ...eventText(event) } : {}),
  ...extra,
});

export interface MockFlight {
  id: string;
  kind: FlightKind;
  pigeonName: string;
  skin: Skin;
  personality: Personality;
  from: LngLat;
  to: LngLat;
  fromLabel: string;
  toLabel: string;
  bend: number;
  departsMin: number;
  segs: Seg[];
  outcome: 'delivered' | 'lost';
  /** Mine = I can see the payload. */
  mine: boolean;
  carries?: string;
  conversationId?: string;
  passing?: { at: number; town: string }[];
  distanceKm: number;
  /** For the New York flight: draw an arrow at the map edge instead of a route. */
  offMap?: boolean;
  /** TECH §8.7 payload multiplier, stored on the flight. */
  payloadMult?: number;
  /** The pigeon is hurt (a limping return). */
  hurt?: boolean;
  /** Set when an interceptor catches this flight (minutes since T0). */
  caughtMin?: number;
}

const km = (a: LngLat, b: LngLat) => Math.round(kmBetween(a, b));
const C = PLACES.cambridge.at;

const f1: MockFlight = {
  id: 'f1', kind: 'delivery', pigeonName: 'Beyoncé', skin: 'golden', personality: 'showoff',
  from: C, to: PLACES.edinburgh.at, fromLabel: 'Cambridge', toLabel: 'Edinburgh', bend: 0.12,
  departsMin: -110, outcome: 'delivered', mine: true, conversationId: 'sam',
  carries: carryingText({ kind: 'delivery', pigeon: 'Beyoncé', body: 'Ok so the cake was technically a pie but hear me out…' }), distanceKm: 560,
  payloadMult: payloadMultOf(190),
  segs: [
    seg(60, 0.17, 'flying', { kind: 'departed_loft', town: 'Cambridge' }, { kmh: 84, wind: windLine('tail', 9, 11) }),
    seg(80, 0.36, 'flying', { kind: 'passing', town: 'Peterborough' }, { kmh: 76, wind: windLine('cross', 14, -4) }),
    seg(45, 0.36, 'stalled', { kind: 'distraction', town: 'Peterborough', variant: 0 }, { kmh: 0 }),
    seg(120, 0.62, 'flying', { kind: 'headwind', town: 'the Pennines' }, { kmh: 61, wind: windLine('head', 22, -27) }),
    seg(25, 0.62, 'stalled', { kind: 'rivals', town: 'York' }, { kmh: 0 }),
    seg(150, 1, 'flying', { kind: 'nearly_there' }, { kmh: 80, wind: windLine('calm', 0, 0) }),
  ],
  passing: [
    { at: 0.1, town: 'Huntingdon' }, { at: 0.3, town: 'Peterborough' }, { at: 0.48, town: 'Doncaster' },
    { at: 0.6, town: 'York' }, { at: 0.78, town: 'Newcastle' }, { at: 0.9, town: 'Berwick' },
  ],
};

const f2: MockFlight = {
  id: 'f2', kind: 'return', pigeonName: 'Kevin', skin: 'lavender', personality: 'chaotic',
  from: PLACES.bristol.at, to: C, fromLabel: 'Bristol', toLabel: 'Cambridge', bend: -0.08,
  departsMin: -40, outcome: 'delivered', mine: true, conversationId: 'alex',
  carries: carryingText({ kind: 'return', pigeon: 'Kevin', person: 'Alex' }),
  distanceKm: km(PLACES.bristol.at, C),
  segs: [
    seg(40, 0.3, 'flying', { kind: 'departed_window', who: 'Alex' }, { kmh: 88 }),
    seg(20, 0.3, 'stalled', { kind: 'toddler', town: 'Oxford', variant: 0 }, { kmh: 0 }),
    seg(70, 1, 'flying', { kind: 'nearly_home' }, { kmh: 90, wind: windLine('tail', 12, 14) }),
  ],
  passing: [{ at: 0.35, town: 'Oxford' }, { at: 0.7, town: 'Milton Keynes' }],
};

const f3: MockFlight = {
  id: 'f3', kind: 'delivery', pigeonName: 'Dave', skin: 'mint', personality: 'loyal',
  from: C, to: PLACES.plymouth.at, fromLabel: 'Cambridge', toLabel: 'Plymouth', bend: 0.04,
  departsMin: -260, outcome: 'lost', mine: true, conversationId: 'mum',
  carries: carryingText({ kind: 'delivery', pigeon: 'Dave', body: 'Happy birthday Mum!! 🎂' }), distanceKm: km(C, PLACES.plymouth.at),
  segs: [
    seg(150, 0.44, 'flying', { kind: 'departed_loft', town: 'Cambridge' }, { kmh: 78 }),
    seg(1, 0.44, 'lost', { kind: 'hawk', town: 'Swindon' }, { kmh: 0 }),
  ],
};

const f3b: MockFlight = {
  id: 'f3b', kind: 'return', pigeonName: 'Dave', skin: 'mint', personality: 'loyal',
  from: PLACES.swindon.at, to: C, fromLabel: 'Swindon', toLabel: 'Cambridge', bend: 0.05,
  departsMin: -100, outcome: 'delivered', mine: true, conversationId: 'mum', hurt: true,
  carries: carryingText({ kind: 'limping', pigeon: 'Dave', lostOver: 'Swindon' }),
  distanceKm: km(PLACES.swindon.at, C),
  segs: [seg(330, 1, 'flying', { kind: 'limping' }, { kmh: 29 })],
};

const f4: MockFlight = {
  id: 'f4', kind: 'delivery', pigeonName: 'Hamish', skin: 'night', personality: 'showoff',
  from: PLACES.edinburgh.at, to: C, fromLabel: 'Edinburgh', toLabel: 'Cambridge', bend: -0.22,
  departsMin: -300, outcome: 'delivered', mine: false, conversationId: 'sam', distanceKm: 610,
  segs: [
    seg(240, 0.55, 'flying', { kind: 'scenic', town: 'the Lake District' }, { kmh: 74 }),
    seg(30, 0.55, 'stalled', { kind: 'turbine', town: 'Manchester' }, { kmh: 0 }),
    seg(160, 1, 'flying', { kind: 'nearly_there' }, { kmh: 82 }),
  ],
  passing: [{ at: 0.3, town: 'Carlisle' }, { at: 0.55, town: 'Manchester' }, { at: 0.8, town: 'Peterborough' }],
};

const f5: MockFlight = {
  id: 'f5', kind: 'wild', pigeonName: 'A wild pigeon', skin: 'sunset', personality: 'chaotic',
  from: [-0.9, 52.75], to: C, fromLabel: 'Oakham', toLabel: 'Cambridge', bend: 0.3,
  departsMin: 20, outcome: 'delivered', mine: false, distanceKm: 78,
  segs: [
    seg(35, 0.5, 'flying', { kind: 'passing', town: 'Oakham' }, { kmh: 70 }),
    seg(25, 0.5, 'stalled', { kind: 'distraction', town: 'Stamford', variant: 1 }, { kmh: 0 }),
    seg(40, 1, 'flying', { kind: 'nearly_home' }, { kmh: 70 }),
  ],
};

const f6: MockFlight = {
  id: 'f6', kind: 'delivery', pigeonName: 'Biscuit', skin: 'classic', personality: 'lazy',
  from: NEW_YORK, to: C, fromLabel: 'New York', toLabel: 'Cambridge', bend: 0, departsMin: -2400,
  outcome: 'delivered', mine: false, conversationId: 'jo', distanceKm: 5340, offMap: true,
  segs: [
    seg(2200, 0.55, 'flying', { kind: 'ocean' }, { kmh: 78 }),
    seg(90, 0.55, 'stalled', { kind: 'nap', variant: 1 }, { kmh: 0 }),
    seg(1800, 1, 'flying', { kind: 'ocean' }, { kmh: 80 }),
  ],
};

/** Pudding flies home from Jo, jet-lagged (×0.7 speed, more naps). */
const f8: MockFlight = {
  id: 'f8', kind: 'return', pigeonName: 'Pudding', skin: 'sunset', personality: 'lazy',
  from: NEW_YORK, to: C, fromLabel: 'New York', toLabel: 'Cambridge', bend: 0, departsMin: -1500,
  outcome: 'delivered', mine: true, conversationId: 'jo', distanceKm: 5340, offMap: true,
  carries: carryingText({ kind: 'return', pigeon: 'Pudding', person: 'Jo' }),
  segs: [
    seg(1400, 0.3, 'flying', { kind: 'jetlag', who: 'Jo' }, { kmh: 56 }),
    seg(120, 0.3, 'stalled', { kind: 'nap', variant: 1 }, { kmh: 0 }),
    seg(4300, 1, 'flying', { kind: 'ocean' }, { kmh: 52 }),
  ],
};

/** Interceptor for f1. It catches Beyoncé while she is stopped. Shown in "race" mode only. */
export const CHASER: MockFlight = {
  id: 'f7', kind: 'intercept', pigeonName: 'Gerald', skin: 'classic', personality: 'lazy',
  from: C, to: PLACES.edinburgh.at, fromLabel: 'Cambridge', toLabel: 'Beyoncé', bend: 0.12,
  departsMin: 5, outcome: 'delivered', mine: true, conversationId: 'sam',
  carries: carryingText({ kind: 'intercept', pigeon: 'Gerald', target: 'Beyoncé' }),
  distanceKm: 560,
  segs: [
    seg(62, 0.36, 'flying', { kind: 'chase' }, { kmh: 95 }),
    seg(1, 0.36, 'stalled', { kind: 'caught', who: 'Beyoncé' }, { kmh: 0 }),
  ],
};
export const CATCH_MIN = CHASER.departsMin + 62;

/** Every flight in the world. Only the director view uses this. */
export const FLIGHTS: MockFlight[] = [f1, f2, f3, f3b, f4, f5, f6, f8];
/** The flights that the player can see: their own pigeons only. Wild pigeons are not theirs until they land. */
export const MY_FLIGHTS: MockFlight[] = FLIGHTS.filter((f) => f.mine);
/** Look up one of the player's own flights (never another person's). */
export const flightById = (id: string) => [...MY_FLIGHTS, CHASER].find((f) => f.id === id);

export const arrivesMin = (f: MockFlight) => f.departsMin + f.segs.reduce((s, x) => s + x.min, 0);

export interface FlightPos {
  frac: number;
  state: 'waiting' | 'flying' | 'stalled' | 'lost' | 'arrived' | 'intercepted' | 'caught';
  seg: Seg | null;
  /** Minutes since departure. */
  elapsed: number;
  /** Timeline entries that already started. Never the future ones. */
  past: { min: number; seg: Seg }[];
}

export function positionAt(f: MockFlight, nowMin: number): FlightPos {
  const end = f.caughtMin ?? Infinity;
  let t = Math.min(nowMin, end) - f.departsMin;
  const elapsed = t;
  if (t < 0) return { frac: 0, state: 'waiting', seg: null, elapsed, past: [] };
  let frac = 0;
  let acc = 0;
  const past: FlightPos['past'] = [];
  for (const s of f.segs) {
    past.push({ min: f.departsMin + acc, seg: s });
    if (t <= s.min) {
      frac = frac + (s.to - frac) * (s.min ? t / s.min : 1);
      if (nowMin >= end) return { frac, state: f.kind === 'intercept' ? 'caught' : 'intercepted', seg: s, elapsed, past };
      return { frac, state: s.state, seg: s, elapsed, past };
    }
    t -= s.min;
    acc += s.min;
    frac = s.to;
  }
  const last = f.segs[f.segs.length - 1];
  if (f.kind === 'intercept') return { frac, state: 'caught', seg: last, elapsed, past };
  return { frac, state: f.outcome === 'lost' ? 'lost' : 'arrived', seg: last, elapsed, past };
}

/** Naive ETA: remaining km / current ground speed. Never the stored arrival. */
export function naiveEtaMin(f: MockFlight, p: FlightPos): number | null {
  if (p.state !== 'flying' && p.state !== 'stalled') return null;
  const speed = p.seg?.kmh || 70;
  return ((1 - p.frac) * f.distanceKm * 60) / speed;
}

// ---------------------------------------------------------------- chats

export interface Conversation {
  id: string;
  title: string;
  members: string[];
  isGroup: boolean;
  preview: string;
  lastAt: string;
  unread: number;
  /** My own pigeons that are busy with this chat. Other people's pigeons stay hidden. */
  myPigeonsOut: number;
  typing?: string;
  /** Small icon before the preview text. */
  previewIcon?: IconName;
  tone: Tone;
}

export const CONVERSATIONS: Conversation[] = [
  { id: 'sam', title: 'Sam', members: ['me', 'sam'], isGroup: false, preview: 'YES. 7pm?', lastAt: '14:40', unread: 2, myPigeonsOut: 1, typing: '3 hours ago', tone: 'sky' },
  { id: 'saturday', title: 'Saturday plans', members: ['me', 'sam', 'alex'], isGroup: true, preview: 'Alex: Brighton ███████', lastAt: '13:58', unread: 1, myPigeonsOut: 1, tone: 'sun' },
  { id: 'mum', title: 'Mum', members: ['me', 'mum'], isGroup: false, preview: 'Lost over Swindon', previewIcon: 'hawk', lastAt: '12:20', unread: 0, myPigeonsOut: 1, tone: 'bubblegum' },
  { id: 'jo', title: 'Jo', members: ['me', 'jo'], isGroup: false, preview: 'gm from NYC ☀️', lastAt: 'Fri', unread: 0, myPigeonsOut: 1, tone: 'lilac' },
  { id: 'alex', title: 'Alex', members: ['me', 'alex'], isGroup: false, preview: 'Your own message came back', previewIcon: 'swap', lastAt: 'Wed', unread: 0, myPigeonsOut: 1, tone: 'mint' },
];

export type ReceiptState = 'in_flight' | 'no_news' | 'delivered' | 'seen' | 'lost' | 'intercepted';

export type ChatItem =
  | { t: 'day'; label: string }
  | {
      t: 'msg';
      id: string;
      from: string;
      body: string;
      sent: string;
      /** Show the pigeon body clock marker. */
      bodyClock?: { real: string };
      landed?: string;
      reply?: { placeholder: true } | { quote: string; who: string };
      /** Rain damaged the copy. Where it rained is not shown to the reader. */
      smudged?: boolean;
      /** This pigeon swapped scrolls in the air (a spec'd label for the reader). */
      swapped?: boolean;
      receipt?: ReceiptState;
      receiptNote?: string;
      groupReceipts?: { who: string; state: ReceiptState }[];
      inFlight?: { flightId: string; pigeon: string; town: string | null; pct: number; eta: string };
    }
  | { t: 'system'; icon: IconName; text: string; tone: Tone; sub?: string; action?: { label: string; to: string } }
  | { t: 'typing'; who: string; ago: string };

/** A system card in a chat, from a shared template. */
const card = (c: ReturnType<typeof lostCard>, tone: Tone, to?: string): ChatItem => ({
  t: 'system', icon: c.icon, text: c.text, tone, sub: c.sub, ...(c.action && to ? { action: { label: c.action, to } } : {}),
});

export const CHATS: Record<string, ChatItem[]> = {
  sam: [
    { t: 'day', label: 'Today' },
    { t: 'msg', id: 's0', from: 'me', body: 'Did the cake arrive?? 🍰', sent: '08:02', receipt: 'seen', receiptNote: seenNote('Sam', '11:02', '13:40') },
    {
      t: 'msg', id: 's2', from: 'sam', body: 'YES. 7pm? 🍺', sent: '12:05', landed: '13:10',
      reply: { placeholder: true },
    },
    { t: 'msg', id: 's3', from: 'me', body: '…yes to what', sent: '13:12', receipt: 'no_news', receiptNote: noNewsNote('Beyoncé') },
    {
      t: 'msg', id: 's1', from: 'sam', body: 'Fancy a pint later?', sent: '09:30', landed: '14:40',
    },
    {
      t: 'msg', id: 's4', from: 'me', body: 'Ok so the cake was technically a pie but hear me out…', sent: '12:10',
      receipt: 'in_flight', inFlight: { flightId: 'f1', pigeon: 'Beyoncé', town: 'Peterborough', pct: 36, eta: '~4h 50m' },
    },
    { t: 'typing', who: 'Sam', ago: '3 hours ago' },
  ],
  saturday: [
    { t: 'day', label: 'Today' },
    { t: 'msg', id: 'g1', from: 'me', body: 'Beach on Saturday? 🏖️', sent: '09:00', groupReceipts: [{ who: 'Sam', state: 'seen' }, { who: 'Alex', state: 'in_flight' }] },
    { t: 'msg', id: 'g4', from: 'me', body: 'Chips guaranteed', sent: '10:05', groupReceipts: [{ who: 'Sam', state: 'no_news' }, { who: 'Alex', state: 'delivered' }] },
    { t: 'msg', id: 'g3', from: 'alex', body: 'I’m in!!', sent: '09:45', landed: '11:30' },
    {
      t: 'msg', id: 'g6', from: 'alex', body: 'Brighton ███████', sent: '10:40', landed: '13:00',
      reply: { placeholder: true }, smudged: true,
    },
    { t: 'msg', id: 'g2', from: 'sam', body: 'Only if there’s chips', sent: '09:20', landed: '13:40' },
  ],
  mum: [
    { t: 'day', label: 'Yesterday' },
    { t: 'msg', id: 'm0', from: 'mum', body: 'Are you eating properly? x', sent: '18:30', landed: '22:55' },
    { t: 'day', label: 'Today' },
    { t: 'msg', id: 'm1', from: 'me', body: 'Happy birthday Mum!! 🎂', sent: '09:40', receipt: 'lost' },
    card(lostCard('Mum', 'Swindon', 'Dave'), 'coral', '/sky?flight=f3b'),
    { t: 'msg', id: 'm2', from: 'mum', body: 'Did you forget my birthday?', sent: '11:00', landed: '12:20' },
  ],
  jo: [
    { t: 'day', label: 'Wednesday' },
    { t: 'msg', id: 'j0', from: 'me', body: 'how is new york', sent: '09:00', receipt: 'no_news', receiptNote: noNewsNote('Pudding') },
    { t: 'day', label: 'Friday' },
    {
      t: 'msg', id: 'j1', from: 'jo', body: 'gm from NYC ☀️ the bagels here are illegal', sent: '09:14', bodyClock: { real: 'Tue 14:14 your time' },
      landed: '08:14',
    },
    card(jetlagReturnCard('Pudding', 'New York', 'Jo', 5), 'sky', '/sky?flight=f8'),
  ],
  alex: [
    { t: 'day', label: 'Wednesday' },
    { t: 'msg', id: 'a1', from: 'me', body: 'Are you free Sunday?', sent: '10:00', receipt: 'seen', },
    { t: 'msg', id: 'a2', from: 'me', body: 'Are you free Sunday?', sent: '10:00', landed: '12:45', swapped: true },
    card(swapCard(), 'lilac'),
  ],
};

// ---------------------------------------------------------------- loft extras

export const EGG = { parent: 'Dave', milestone: 4, hatchIn: '2h 10m', progress: 0.55 };
export const LEDGER = [
  { what: ledgerLine.homeFrom('Kevin', 'Bristol'), amount: +16 },
  { what: ledgerLine.fed('Gerald'), amount: -2 },
  { what: ledgerLine.breadcrumbs(), amount: -10 },
  { what: ledgerLine.delivered('Beyoncé', 'Sam'), amount: +56 },
]

export const DEMO_BEATS = [
  { t: '0:00', beat: 'Hook', line: '“Every messaging app is racing to be instant. We went the other way.”' },
  { t: '0:15', beat: 'Send live', line: 'Type a message. The ETA grows. Show the QR code for the tracker.' },
  { t: '0:35', beat: 'Time warp', line: '600× → headwind over the Pennines → Greggs event.' },
  { t: '1:05', beat: 'Unsend!', line: 'Launch the interceptor. Two pigeons race. Caught mid-Greggs.' },
  { t: '1:35', beat: 'Group desync', line: 'Open the group chat on two screens. Each person reads a different order. Stale typing.' },
  { t: '2:15', beat: 'Receipts', line: 'A pigeon lands with ✓✓ Seen. “She read it at lunchtime.”' },
  { t: '2:30', beat: 'Close', line: 'The pre-sent message lands live on stage.' },
];
