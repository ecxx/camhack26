import { useState } from 'react';
import type { FlightRec, MessageRow, PigeonRow, PigeonStatus, Receipt, ReceiptState, TypingIndicator as Typing } from '../api/contract';
import { buildInterceptTeasers, buildViewerMessages, pickTypingIndicator, trackFirstSeen } from '../api/derive';
import ConversationListItem from '../components/chat/ConversationListItem';
import MessageList from '../components/chat/MessageList';
import ReceiptTicks from '../components/chat/ReceiptTicks';
import TypingIndicator from '../components/chat/TypingIndicator';
import ComposeBox from '../components/compose/ComposeBox';
import PigeonBadge from '../components/pigeons/PigeonBadge';
import PigeonPicker from '../components/pigeons/PigeonPicker';
import type { Flight, Personality } from '../engine';

// Fixed test clock. The page uses no live time, so it renders the same every time.
const H = 3_600_000;
const T0 = Date.UTC(2026, 5, 1, 9, 0, 0);
const NOW = T0 + 8 * H;
const NAMES = { me: 'You', sam: 'Sam', alex: 'Alex' };
const PATH: Flight['path'] = [
  [0.12, 52.2],
  [-0.2, 52.4],
];

const flight = (id: string, o: Partial<Flight>): Flight => ({
  id,
  kind: 'delivery',
  pigeonId: null,
  seed: id,
  path: PATH,
  timeline: [{ durMs: H, kmPerMs: 40 / H, state: 'flying', startKm: 0 }],
  departsAt: T0,
  arrivesAt: T0 + H,
  outcome: 'delivered',
  distanceKm: 40,
  payloadMult: 1,
  rainMm: 0,
  damage: 0,
  ...o,
});
const rec = (f: Flight, from: string, to: string, messageId: string | null): FlightRec => ({
  flight: f,
  meta: { conversationId: 'c', messageId, fromUser: from, toUser: to, createdBy: from, origin: PATH[0], dest: PATH[1] },
});
const msg = (id: string, sender: string, at: number, body: string, o: Partial<MessageRow> = {}): MessageRow => ({
  id,
  conversation_id: 'c',
  sender_id: sender,
  body,
  reply_to: null,
  sent_at: at,
  sender_tz: sender === 'sam' ? 'Australia/Sydney' : 'Europe/London',
  is_system: false,
  ...o,
});

// 1:1. Sam's question is slow (lands at +6h). My reply (sent at +1h) lands first.
const oneToOne = buildViewerMessages({
  viewerId: 'me',
  memberIds: ['me', 'sam'],
  nowMs: NOW,
  reads: [{ flight_id: 'd-a', reader_id: 'sam', read_at: T0 + 2 * H }],
  messages: [msg('q', 'sam', T0, 'Fancy a pint later?'), msg('a', 'me', T0 + H, 'Yes! Where?', { reply_to: 'q' })],
  flights: [
    rec(flight('d-q', { arrivesAt: T0 + 6 * H }), 'sam', 'me', 'q'),
    rec(flight('d-a', { departsAt: T0 + H, arrivesAt: T0 + 2 * H }), 'me', 'sam', 'a'),
    rec(flight('r-a', { kind: 'return', parentFlightId: 'd-a', departsAt: T0 + 2 * H, arrivesAt: T0 + 3 * H }), 'sam', 'me', null),
  ],
});

// Reply placeholder: Alex replies to a message of Sam that has not landed for me.
const group = buildViewerMessages({
  viewerId: 'me',
  memberIds: ['me', 'sam', 'alex'],
  nowMs: NOW,
  reads: [{ flight_id: 'g-me-sam', reader_id: 'sam', read_at: T0 + H }],
  messages: [
    msg('g1', 'me', T0, 'Plan for Saturday?'),
    msg('g2', 'sam', T0 + H, 'Beach!'),
    msg('g3', 'alex', T0 + 2 * H, '@Sam yes please', { reply_to: 'g2' }),
  ],
  flights: [
    rec(flight('g-me-sam', { arrivesAt: T0 + H }), 'me', 'sam', 'g1'),
    rec(flight('g-me-alex', { arrivesAt: T0 + 2 * H }), 'me', 'alex', 'g1'),
    rec(flight('g-ret-sam', { kind: 'return', parentFlightId: 'g-me-sam', departsAt: T0 + H, arrivesAt: T0 + 2 * H }), 'sam', 'me', null),
    rec(flight('g-sam-me', { arrivesAt: T0 + 9 * H }), 'sam', 'me', 'g2'),
    rec(flight('g-alex-me', { arrivesAt: T0 + 3 * H }), 'alex', 'me', 'g3'),
  ],
});

const teasers = buildInterceptTeasers({
  viewerId: 'me',
  nowMs: NOW,
  towns: [{ name: 'Stevenage', lat: 52.2, lng: 0.1 }],
  flights: [
    rec(flight('t-target', { arrivesAt: T0 + 3 * H }), 'sam', 'me', 'x'),
    rec(flight('t-chase', { kind: 'intercept', parentFlightId: 't-target', caughtAt: T0 + 1.5 * H, arrivesAt: T0 + 1.5 * H }), 'sam', 'me', 'sys'),
  ],
});

const STATES: ReceiptState[] = ['in_flight', 'delivered', 'seen', 'lost', 'intercepted'];
const receiptOf = (state: ReceiptState): Receipt => ({ state, readAt: null, landedAt: null });

const pigeon = (id: string, name: string, personality: Personality, fedHoursAgo: number): PigeonRow => ({
  id,
  owner_id: 'me',
  name,
  personality,
  base_speed_kmh: 80,
  fed_at: NOW - fedHoursAgo * H,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '',
});
const STATUSES: PigeonStatus[] = ['home', 'outbound', 'waiting', 'returning', 'incoming'];
const FLOCK = [
  pigeon('p1', 'Gerald', 'lazy', 2),
  pigeon('p2', 'Beyonce', 'showoff', 20),
  pigeon('p3', 'Dave', 'loyal', 40),
  pigeon('p4', 'Chaos', 'chaotic', 60),
  pigeon('p5', 'Wildcard', 'chaotic', 10),
].map((p, i) => ({ pigeon: p, status: STATUSES[i], flightId: null }));
FLOCK.push({ pigeon: pigeon('p6', 'Susan', 'loyal', 1), status: 'home', flightId: null });

const HOMES: Record<string, [number, number]> = { me: [0.12, 52.2], sam: [151.2, -33.9] };
const PINGS = [{ id: 1, userId: 'sam', at: NOW - 30 * H }];

export default function ChatPreview() {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<string | null>(null);
  const typing: Typing | null = pickTypingIndicator(
    PINGS,
    'me',
    HOMES,
    NOW,
    1000,
    { usernames: NAMES, firstSeenRealMs: trackFirstSeen(new Map(), PINGS, 'me', HOMES, NOW, 1000) },
  );
  const selected = FLOCK.find((f) => f.pigeon.id === picked.sam)?.pigeon ?? null;

  return (
    <main className="mx-auto max-w-2xl space-y-8 p-4">
      <h1 className="text-xl font-semibold">Chat preview (test data)</h1>

      <section>
        <h2 className="mb-2 font-semibold">1:1, the reply lands before the question</h2>
        <MessageList items={oneToOne} names={NAMES} isGroup={false} arrivalLabels={{ q: 'landed over Stevenage' }} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Group, desync and reply placeholder</h2>
        <MessageList items={group} teasers={teasers} names={NAMES} isGroup />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Typing</h2>
        <TypingIndicator typing={typing} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Receipt states</h2>
        <ul className="space-y-1">
          {STATES.map((s) => (
            <li key={s}>
              <code className="mr-2 text-xs">{s}</code>
              <ReceiptTicks receipts={{ sam: receiptOf(s) }} names={NAMES} isGroup={false} />
            </li>
          ))}
          <li>
            <code className="mr-2 text-xs">group</code>
            <ReceiptTicks receipts={{ sam: receiptOf('seen'), alex: receiptOf('in_flight') }} names={NAMES} isGroup />
          </li>
        </ul>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Pigeons</h2>
        <ul className="space-y-1">
          {FLOCK.map((f) => (
            <li key={f.pigeon.id}>
              <PigeonBadge pigeon={f.pigeon} status={f.status} nowMs={NOW} />
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Conversation list</h2>
        <ConversationListItem title="Sam" isGroup={false} preview="Fancy a pint later?" lastAt={NOW} unread />
        <ConversationListItem title="Saturday plans" isGroup preview={null} lastAt={null} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Compose (to Sam, 16,990 km)</h2>
        <ComposeBox
          distanceKm={16990}
          selectedPigeon={selected && { baseSpeedKmh: selected.base_speed_kmh, fedAt: selected.fed_at, personality: selected.personality }}
          nowMs={NOW}
          recipientIds={['sam']}
          pigeonByRecipient={picked}
          pigeonPicker={
            <PigeonPicker pigeons={FLOCK} recipients={[{ id: 'sam', name: 'Sam' }]} value={picked} onChange={setPicked} nowMs={NOW} />
          }
          onSend={(body) => setSent(body)}
        />
        {sent && <p className="mt-2 text-sm">Sent: {sent}</p>}
        <h3 className="mb-2 mt-4 text-sm font-semibold">Picker with too few pigeons (3 recipients)</h3>
        <PigeonPicker
          pigeons={FLOCK.slice(0, 2)}
          recipients={['sam', 'alex', 'bo'].map((id) => ({ id, name: id }))}
          value={{}}
          onChange={() => undefined}
          nowMs={NOW}
        />
      </section>
    </main>
  );
}
