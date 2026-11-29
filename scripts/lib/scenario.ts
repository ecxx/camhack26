// The demo scenario (TECH.md section 10): pure function, no database, no network.
// Builds every row with the real engine and the recorded fixtures, relative to a virtual "now".
//
// Every row is a state that the app can reach with normal user actions:
//   - Each user signed up at a time in the past and got 2 starter pigeons with different personalities.
//   - Every other pigeon hatched from an egg (one egg for each 5 delivered deliveries of its parent) or
//     came from a breadcrumb lure (10 seeds). Names are free: the owner can rename a pigeon.
//   - Every feed and every lure is a seed_spend row. The seeds come from landed return flights only.
//   - Every flight leaves with hunger 0 (a feed in the 12 h before it), the jet lag and the marriage
//     flag that the app would compute. checkFeasible() rebuilds each flight with these values.
//   - Nothing is created after "now", and nothing that the app creates automatically before "now"
//     (a return after the wait timeout, an egg, a chick) is missing.
//
// Rules of the layout:
//   - Every pigeon flies one flight at a time. The builder checks this and throws if two flights overlap.
//   - Flight length does not depend on the departure time (pigeons are fed, weather is re-based to the
//     departure), so the scripted flights are placed BACKWARD from the moment that must be exact.
//   - The history is placed FORWARD in time order, after the scripted flights reserved their pigeons.
//   - Ids are derived from the label only, so every world and every re-run gets the same ids and the same timeline.
//
// To change the history, run `SEED_DEBUG=1 npm run seed -- --dry-run`. It lists every send that cannot be
// placed (instead of the first one), and the landed deliveries of each pigeon (eggs come at 5, 10, ...).
import {
  cyrb128,
  detectSwap,
  effectiveEnd,
  hatchPersonality,
  hungry,
  isMarried,
  jetlagUntil,
  offsetHoursBetween,
  solveCatch,
  wildPersonality,
  type Flight,
  type Personality,
} from '../../src/engine';
import {
  BREADCRUMB_COST_SEEDS,
  EGG_HATCH_MS,
  EGG_MILESTONE_DELIVERIES,
  FEED_COST_SEEDS,
  MARRIAGE_MIN_PIGEONS,
  RETURN_WAIT_MS,
  flightToInsert,
  toVirtualMs,
  type ConversationMemberRow,
  type ConversationRow,
  type FlightInsert,
  type FlightInsertExtra,
  type FlightReadRow,
  type FlightSwapRow,
  type MessageRow,
  type PigeonRow,
} from '../../src/api/contract';
import { buildWildFlight, derivePigeonStatusImpl } from '../../src/api/plan';
import { chickName } from '../../src/api/eggs';
import { wildPigeonName } from '../../src/api/lures';
import { STARTER_SPEED_KMH } from '../../src/api/pigeons';
import { DEMO_USERS, TOWNS, demoUser, fixtureFor, homeOf } from './demo';
import {
  HOUR,
  MIN,
  buildChaser,
  buildDelivery,
  buildReturn,
  durationMs,
  type DeliverySpec,
  type ReturnSpec,
} from './flights';
import { BODIES, type RiggedSeeds } from './script';

export const round = toVirtualMs;

/** A uuid that is a pure function of its input (so a re-run makes the same ids). */
export function detId(key: string): string {
  const [a, b, c, d] = cyrb128(key);
  const hex = [a, b, c, d].map((x) => x.toString(16).padStart(8, '0')).join('');
  const v = '4' + hex.slice(13, 16);
  const variant = ((parseInt(hex.slice(16, 17), 16) & 0x3) | 0x8).toString(16) + hex.slice(17, 20);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${v}-${variant}-${hex.slice(20, 32)}`;
}

/** A pigeons row. created_at is set (the hatch or arrival time) so the loft keeps the right order. */
export type PigeonSeed = PigeonRow;
type Conv = Omit<ConversationRow, 'created_at'>;
type Msg = MessageRow;

export interface LureSeed {
  id: string;
  user_id: string;
  placed_at: number;
  flight_id: string;
}

export interface EggSeed {
  id: string;
  owner_id: string;
  parent_pigeon_id: string;
  milestone: number;
  laid_at: number;
  hatch_at: number;
}

export interface SpendSeed {
  user_id: string;
  kind: 'feed' | 'breadcrumbs';
  amount: number;
  at: number;
}

export interface SeedFlight {
  label: string;
  flight: Flight;
  extra: FlightInsertExtra;
  row: FlightInsert;
  /** How the flight was built, so checkFeasible() can build it again with the flags of the app. */
  spec?: { kind: 'delivery'; spec: DeliverySpec } | { kind: 'return'; spec: ReturnSpec };
}

export interface UserSeed {
  key: string;
  id: string;
  /** Virtual ms of the sign-up. users.created_at is set from it. */
  signupAt: number;
}

export interface Scenario {
  world: string;
  now: number;
  userIds: Record<string, string>;
  users: UserSeed[];
  pigeons: PigeonSeed[];
  conversations: Conv[];
  members: ConversationMemberRow[];
  messages: Msg[];
  flights: SeedFlight[];
  reads: FlightReadRow[];
  lures: LureSeed[];
  eggs: EggSeed[];
  swaps: FlightSwapRow[];
  spends: SpendSeed[];
  /** Which pigeon each feed was for (a seed_spend row does not name its pigeon). Not inserted. */
  feedLog: { pigeon_id: string; at: number }[];
  /** Short facts for the summary (what was checked). */
  facts: string[];
  /** What the seed does not contain. */
  skipped: string[];
}

export interface ScenarioInput {
  world: string;
  now: number;
  /** Demo user key -> auth user id. */
  userIds: Record<string, string>;
  rigged: RiggedSeeds;
  /** The interception target departs this many virtual minutes after `now`. */
  targetDepartsInMin?: number;
  /**
   * Added to the labels (and so to the ids) of the swap pair, for example ':now1797001435000'.
   * With a tag, the pair gets new ids, so `seed --swap-now` can insert it next to an earlier full seed.
   */
  swapTag?: string;
}

// ================================================================ users and pigeons

/** Sign-up of each demo user, in hours before now. Each user sends a first message soon after. */
const SIGNUP_H: Record<string, number> = {
  cam: 200,
  edi: 199.8,
  bri: 198,
  nyc: 197,
  lon: 197.5,
  oxf: 186,
  man: 176,
  yrk: 170,
  car: 160,
  bto: 150,
  dub: 132,
  ams: 110,
};

type Origin =
  | { kind: 'starter' }
  /** The chick of the `nth` egg of `parent` (egg n = milestone n). */
  | { kind: 'egg'; parent: string; nth: number }
  /** A wild pigeon from breadcrumbs scattered `lureAtH` hours before now. */
  | { kind: 'wild'; lureAtH: number };

interface PigeonDef {
  key: string;
  owner: string;
  /** null: the default name of the app (wildPigeonName, chickName). Otherwise the owner renamed it. */
  name: string | null;
  /** For a chick or a wild pigeon, the egg id or lure id is chosen so that the app gives this personality. */
  personality: Personality | null;
  origin: Origin;
}

const starter = (key: string, name: string, personality: Personality): PigeonDef => ({
  key,
  owner: key.split('-')[0],
  name,
  personality,
  origin: { kind: 'starter' },
});
const chick = (key: string, name: string | null, personality: Personality | null, parent: string, nth: number): PigeonDef => ({
  key,
  owner: key.split('-')[0],
  name,
  personality,
  origin: { kind: 'egg', parent, nth },
});
const wild = (key: string, name: string | null, lureAtH: number): PigeonDef => ({
  key,
  owner: key.split('-')[0],
  name,
  personality: null,
  origin: { kind: 'wild', lureAtH },
});

/**
 * Pigeon keys are `<owner key>-<name>`. The stage pigeons keep the names and personalities of the
 * rigged seeds (scripts/rigged-seeds.json). Starter names that are in STARTER_NAMES were not renamed.
 */
const PIGEONS: PigeonDef[] = [
  // harriet (cam): Gordon is the interception target, Dot is the chaser.
  starter('cam-gordon', 'Gordon', 'lazy'),
  starter('cam-dot', 'Dot', 'loyal'),
  chick('cam-brenda', 'Brenda', 'loyal', 'cam-dot', 1),
  chick('cam-biscuit', 'Biscuit', 'chaotic', 'cam-gordon', 1),
  chick('cam-pavarotti', 'Pavarotti', 'showoff', 'cam-dot', 2),
  // callum (edi)
  starter('edi-nessie', 'Nessie', 'showoff'),
  starter('edi-haggis', 'Haggis', 'loyal'),
  chick('edi-irn', 'Irn', 'showoff', 'edi-nessie', 1),
  // jess (bri)
  starter('bri-clifton', 'Clifton', 'lazy'),
  starter('bri-wallace', 'Wallace', 'loyal'),
  chick('bri-banksy', 'Banksy', 'showoff', 'bri-clifton', 1),
  chick('bri-brunel', 'Brunel', 'chaotic', 'bri-wallace', 1),
  // marcus (nyc)
  starter('nyc-liberty', 'Liberty', 'loyal'),
  starter('nyc-empire', 'Empire', 'showoff'),
  // background users
  starter('lon-mango', 'Mango', 'fussy'),
  starter('lon-flaps', 'Sir Flaps', 'showoff'),
  // Mango laid 2 eggs. priya renamed the second chick (both were "Mango Jr.").
  chick('lon-kiwi', 'Kiwi', null, 'lon-mango', 2),
  starter('oxf-trev', 'Big Trev', 'lazy'),
  starter('oxf-beryl', 'Beryl', 'loyal'),
  starter('man-pidge', 'Pidge', 'chaotic'),
  starter('man-coolee', 'Coo Lee', 'disorganised'),
  wild('man-wild', null, 70),
  starter('yrk-feathers', 'Feathers McGraw', 'fussy'),
  starter('yrk-nigel', 'Nigel', 'loyal'),
  starter('car-dai', 'Dai', 'showoff'),
  starter('car-bara', 'Bara Brith', 'lazy'),
  starter('bto-squab', 'Squab Marley', 'chaotic'),
  starter('bto-dave', 'Dave', 'showoff'),
  starter('dub-crumbs', 'Crumbs', 'loyal'),
  starter('dub-wingco', 'Wing Commander', 'disorganised'),
  starter('ams-stroop', 'Stroopwafel', 'fussy'),
  starter('ams-greg', 'Gregory Peck', 'lazy'),
];

/**
 * The egg of Gordon (milestone 2) hatches soon after now: his 10th delivery lands about 4 h before now
 * (history send p15). The app lays it at the normal time, so it must hatch in (now, now + SOON_EGG.withinMs].
 */
const SOON_EGG = { parent: 'cam-gordon', nth: 2, withinMs: 30 * MIN };
/** The app lays an egg when the owner opens it after the milestone. The seed uses 5 minutes after the landing. */
const LAY_DELAY_MS = 5 * MIN;
/** A pigeon flies with hunger 0 when it was fed in the last 12 h (hungry() in personality.ts). */
const FULL_MS = 12 * HOUR;

/** Labels of the two flights of the swap pair (section 8 of buildScenario). */
export const SWAP_LABELS = ['swap A (bri>edi)', 'swap B (edi>bri)'] as const;

/** The rows of the swap pair only: its conversation and members, the 2 messages, the 2 flights and the swap row. */
export function swapPairOnly(sc: Scenario): Pick<Scenario, 'conversations' | 'members' | 'messages' | 'flights' | 'swaps'> {
  const flights = sc.flights.filter((f) => (SWAP_LABELS as readonly string[]).includes(f.label));
  if (flights.length !== 2) throw new Error(`The scenario has ${flights.length} swap flights, not 2`);
  const convId = flights[0].row.conversation_id;
  const messageIds = new Set(flights.map((f) => f.row.message_id));
  const flightIds = new Set(flights.map((f) => f.row.id));
  return {
    conversations: sc.conversations.filter((c) => c.id === convId),
    members: sc.members.filter((m) => m.conversation_id === convId),
    messages: sc.messages.filter((m) => messageIds.has(m.id)),
    flights,
    swaps: sc.swaps.filter((s) => flightIds.has(s.flight_a) && flightIds.has(s.flight_b)),
  };
}

// ================================================================ history (data)

interface HistorySend {
  label: string;
  conv: string;
  from: string;
  body: string;
  /** Hours before now. */
  atH: number;
  /** readMin null: nobody reads it, so the pigeon flies home after RETURN_WAIT_MS. */
  to: { user: string; readMin: number | null; fixture?: string }[];
  replyTo?: string;
  /** Pigeons to try first, in order. Then the other pigeons of the sender in roster order. */
  via?: string[];
  /** The flights can still be in the air at now. Default: the pigeon must be home before now. */
  inAir?: boolean;
}

interface ConvDef {
  label: string;
  creator: string;
  members: string[];
  title: string | null;
}

/** Conversations of the history. The scripted conversations are made in buildScenario. */
const HISTORY_CONVS: ConvDef[] = [
  { label: 'cam-lon', creator: 'cam', members: ['cam', 'lon'], title: null },
  { label: 'cam-oxf', creator: 'oxf', members: ['oxf', 'cam'], title: null },
  { label: 'formal', creator: 'lon', members: ['lon', 'cam', 'oxf'], title: 'Formal hall reunion' },
  { label: 'lon-oxf', creator: 'lon', members: ['lon', 'oxf'], title: null },
  { label: 'quiz', creator: 'oxf', members: ['oxf', 'lon', 'bto'], title: 'Pub quiz legends' },
  { label: 'man-yrk', creator: 'man', members: ['man', 'yrk'], title: null },
  { label: 'bri-car', creator: 'car', members: ['car', 'bri'], title: null },
  { label: 'edi-dub', creator: 'dub', members: ['dub', 'edi'], title: null },
  { label: 'lon-ams', creator: 'ams', members: ['ams', 'lon'], title: null },
  { label: 'car-bto', creator: 'car', members: ['car', 'bto'], title: null },
  { label: 'man-dub', creator: 'man', members: ['man', 'dub'], title: null },
];

const one = (user: string, readMin: number | null = 20) => [{ user, readMin }];

/** The history. Times are hours before now. The builder places it in time order. */
const HISTORY: HistorySend[] = [
  // ---- harriet (cam) and callum (edi): the first messages after the sign-up.
  { label: 'c0', conv: 'cam-edi', from: 'cam', body: 'Hello from the Fens! Is this thing on?', atH: 199.5, to: one('edi', 25), via: ['cam-dot'] },
  { label: 'c1', conv: 'cam-edi', from: 'edi', body: 'Loud and clear. Nessie found you without a map.', atH: 190, to: one('cam', 40) },

  // ---- harriet and priya (London): short hops, so the pigeons of harriet fly a lot.
  { label: 'p1', conv: 'cam-lon', from: 'cam', body: 'Priya! Look, a pigeon. An actual pigeon.', atH: 197, to: one('lon', 10), via: ['cam-gordon'] },
  { label: 'p2', conv: 'cam-lon', from: 'lon', body: 'I screamed. Mango is outraged that yours is faster.', atH: 194, to: one('cam', 15) },
  { label: 'p3', conv: 'cam-lon', from: 'cam', body: 'Gordon is not fast. Gordon is determined.', atH: 183, to: one('lon', 30), via: ['cam-dot'] },
  { label: 'p4', conv: 'cam-lon', from: 'cam', body: 'Coffee on Thursday? I am in London for a meeting.', atH: 172, to: one('lon', 45), via: ['cam-dot'] },
  { label: 'p5', conv: 'cam-lon', from: 'lon', body: 'Yes! The place near the station, at ten.', atH: 168, to: one('cam', 20) },
  { label: 'p6', conv: 'cam-lon', from: 'cam', body: 'Perfect. I will be the one with feathers on her coat.', atH: 160, to: one('lon', 25), via: ['cam-gordon'] },
  { label: 'p7', conv: 'cam-lon', from: 'cam', body: 'Running ten minutes late, sorry!', atH: 150, to: one('lon', 5), via: ['cam-dot'] },
  { label: 'p8', conv: 'cam-lon', from: 'lon', body: 'You were forty minutes late. I had two croissants.', atH: 140, to: one('cam', 30) },
  { label: 'p9', conv: 'cam-lon', from: 'cam', body: 'Worth it. Next one is on me.', atH: 97, to: one('lon', 60), via: ['cam-dot'] },
  { label: 'p10', conv: 'cam-lon', from: 'cam', body: 'Did you see the moon last night? Huge.', atH: 70, to: one('lon', 90), via: ['cam-pavarotti'] },
  { label: 'p11', conv: 'cam-lon', from: 'lon', body: 'I saw it! Mango sat on the windowsill and stared at it.', atH: 64, to: one('cam', 25) },
  { label: 'p12', conv: 'cam-lon', from: 'cam', body: 'Gordon is sulking. He wants a turn at the long routes.', atH: 34, to: one('lon', 20), via: ['cam-biscuit'] },
  { label: 'p13', conv: 'cam-lon', from: 'cam', body: 'Tell Mango that Dot says hello.', atH: 22, to: one('lon', 30), via: ['cam-pavarotti'] },
  // Gordon's 10th delivery: it lands about 3.9 h before now, so his egg (milestone 2) hatches just after now.
  { label: 'p15', conv: 'cam-lon', from: 'cam', body: 'Gordon says the bow tie is non-negotiable.', atH: 5.21, to: one('lon', 10), via: ['cam-gordon'] },

  // ---- harriet and tom (Oxford)
  { label: 't1', conv: 'cam-oxf', from: 'oxf', body: 'Harriet, is that you? Tom from the boat club.', atH: 185.5, to: one('cam', 35) },
  { label: 't2', conv: 'cam-oxf', from: 'cam', body: 'Tom! It has been years. How is the other place?', atH: 179, to: one('oxf', 20), via: ['cam-dot'] },
  { label: 't3', conv: 'cam-oxf', from: 'oxf', body: 'Still better than yours. Big Trev agrees.', atH: 176, to: one('cam', 50) },
  { label: 't4', conv: 'cam-oxf', from: 'cam', body: 'Big Trev has never rowed a stroke in his life.', atH: 165, to: one('oxf', 15), via: ['cam-gordon'] },
  { label: 't5', conv: 'cam-oxf', from: 'cam', body: 'Are you coming to the reunion in March?', atH: 120, to: one('oxf', 40), via: ['cam-dot'] },
  { label: 't6', conv: 'cam-oxf', from: 'cam', body: 'Book the train early. It sold out last year.', atH: 46, to: one('oxf', 70), via: ['cam-gordon'] },
  { label: 't7', conv: 'cam-oxf', from: 'oxf', body: 'Booked. Beryl is coming as my plus one.', atH: 40, to: one('cam', 30) },
  { label: 't8', conv: 'cam-oxf', from: 'cam', body: 'Beryl is the only sensible one in your house.', atH: 18, to: one('oxf', 20), via: ['cam-pavarotti'] },

  // ---- Formal hall reunion (priya, harriet, tom)
  { label: 'f1', conv: 'formal', from: 'lon', body: 'Formal hall reunion! March 14th. Who is in?', atH: 155, to: [{ user: 'cam', readMin: 30 }, { user: 'oxf', readMin: 55 }] },
  { label: 'f2', conv: 'formal', from: 'cam', body: 'In! I will bring the photos from second year.', atH: 146, to: [{ user: 'lon', readMin: 20 }, { user: 'oxf', readMin: 35 }], via: ['cam-gordon', 'cam-dot'] },
  { label: 'f3', conv: 'formal', from: 'oxf', body: 'Please do not bring the photos from second year.', atH: 141.5, to: [{ user: 'lon', readMin: 10 }, { user: 'cam', readMin: 25 }] },
  { label: 'f4', conv: 'formal', from: 'cam', body: 'Too late. They are already in the scrapbook.', atH: 96, to: [{ user: 'lon', readMin: 45 }, { user: 'oxf', readMin: 15 }], via: ['cam-gordon', 'cam-dot'] },
  { label: 'f5', conv: 'formal', from: 'lon', body: 'Dress code is black tie. Pigeons optional.', atH: 30, to: [{ user: 'cam', readMin: 40 }, { user: 'oxf', readMin: 25 }] },
  { label: 'f6', conv: 'formal', from: 'cam', body: 'Gordon has a tiny bow tie. He is coming.', atH: 26, to: [{ user: 'lon', readMin: 10 }, { user: 'oxf', readMin: 20 }], via: ['cam-gordon', 'cam-dot'] },

  // ---- jess (bri) and harriet: the chat of the lost flight.
  { label: 'j1', conv: 'bri-cam', from: 'bri', body: 'Harriet! Callum says you are on here too.', atH: 196, to: one('cam', 30) },
  { label: 'j2', conv: 'bri-cam', from: 'cam', body: 'Jess! Yes, and it is gloriously slow.', atH: 192, to: one('bri', 20), via: ['cam-gordon'] },

  // ---- jess and owen (Cardiff): short hops across the Severn.
  { label: 'o1', conv: 'bri-car', from: 'car', body: 'Jess, I can see Bristol from my window. Is that weird?', atH: 159, to: one('bri', 15) },
  { label: 'o2', conv: 'bri-car', from: 'bri', body: 'Only on a clear day. So, twice a year.', atH: 157, to: one('car', 10), via: ['bri-clifton'] },
  { label: 'o3', conv: 'bri-car', from: 'bri', body: 'Rugby on Saturday? I will get the first round.', atH: 150, to: one('car', 20), via: ['bri-wallace'] },
  { label: 'o4', conv: 'bri-car', from: 'car', body: 'You always say that and then you lose your wallet.', atH: 148, to: one('bri', 30) },
  { label: 'o5', conv: 'bri-car', from: 'bri', body: 'One time. It was ONE time.', atH: 147, to: one('car', 5), via: ['bri-clifton'] },
  { label: 'o6', conv: 'bri-car', from: 'bri', body: 'Fine, I will bring two wallets.', atH: 140, to: one('car', 25), via: ['bri-wallace'] },
  { label: 'o7', conv: 'bri-car', from: 'bri', body: 'What a match. My voice is gone.', atH: 78, to: one('car', 45), via: ['bri-clifton'] },
  { label: 'o8', conv: 'bri-car', from: 'car', body: 'Dai says you sang all the way home.', atH: 74, to: one('bri', 20) },
  { label: 'o9', conv: 'bri-car', from: 'bri', body: 'Dai is a liar and a pigeon.', atH: 70, to: one('car', 15), via: ['bri-wallace'] },
  { label: 'o10', conv: 'bri-car', from: 'bri', body: 'Same time next month?', atH: 64, to: one('car', 30), via: ['bri-clifton'] },
  { label: 'o11', conv: 'bri-car', from: 'bri', body: 'I found my wallet. It was in the fridge.', atH: 58, to: one('car', 20), via: ['bri-wallace'] },
  { label: 'o12', conv: 'bri-car', from: 'car', body: 'Of course it was.', atH: 54, to: one('bri', 25) },
  { label: 'o13', conv: 'bri-car', from: 'bri', body: 'Bring the big umbrella on Saturday.', atH: 30, to: one('car', 15), via: ['bri-clifton'] },
  { label: 'o14', conv: 'bri-car', from: 'bri', body: 'And the flask. The good flask.', atH: 20, to: one('car', 10), via: ['bri-wallace'] },
  { label: 'o15', conv: 'bri-car', from: 'bri', body: 'Actually bring both flasks.', atH: 12, to: one('car', 30), via: ['bri-wallace'] },

  // ---- callum and niamh (Dublin)
  { label: 'n1', conv: 'edi-dub', from: 'dub', body: 'Callum, hello from Dublin! Crumbs flew over the Irish Sea for you.', atH: 131, to: one('edi', 40) },
  { label: 'n2', conv: 'edi-dub', from: 'edi', body: 'Respect to Crumbs. That is a long way for a small bird.', atH: 74, to: one('dub', 30), via: ['edi-nessie'] },
  { label: 'n3', conv: 'edi-dub', from: 'dub', body: 'Are you still coming over for the festival?', atH: 68, to: one('edi', 60) },
  { label: 'n4', conv: 'edi-dub', from: 'edi', body: 'Wouldn\'t miss it. Booking the ferry now.', atH: 62, to: one('dub', 25), via: ['edi-nessie'] },
  { label: 'n5', conv: 'edi-dub', from: 'edi', body: 'Ferry booked. I will bring shortbread.', atH: 52, to: one('dub', 50), via: ['edi-nessie'] },
  { label: 'n6', conv: 'edi-dub', from: 'edi', body: 'Is it true that it never stops raining there?', atH: 40, to: one('dub', 35), via: ['edi-haggis'] },
  { label: 'n7', conv: 'edi-dub', from: 'dub', body: 'Says the man from Edinburgh.', atH: 34, to: one('edi', 20) },

  // ---- priya and tom
  { label: 'lo1', conv: 'lon-oxf', from: 'oxf', body: 'Did Harriet really bring the second year photos?', atH: 135, to: one('lon', 15) },
  { label: 'lo2', conv: 'lon-oxf', from: 'lon', body: 'She has a whole scrapbook. You are on page four.', atH: 141, to: one('oxf', 10) },
  { label: 'lo3', conv: 'lon-oxf', from: 'oxf', body: 'I need to see page four before anyone else does.', atH: 131, to: one('lon', 25) },
  { label: 'lo4', conv: 'lon-oxf', from: 'lon', body: 'Lunch on Sunday? Sir Flaps needs a day out.', atH: 74, to: one('oxf', 40) },
  { label: 'lo5', conv: 'lon-oxf', from: 'oxf', body: 'Only if we go to the place with the good chips.', atH: 72, to: one('lon', 15) },

  // ---- Pub quiz legends (tom, priya, freddie)
  { label: 'q1', conv: 'quiz', from: 'oxf', body: 'Quiz team name ideas? Mine is Quiz Akabusi.', atH: 149, to: [{ user: 'lon', readMin: 20 }, { user: 'bto', readMin: 45 }] },
  { label: 'q2', conv: 'quiz', from: 'bto', body: 'Let\'s Get Quizzical. Final answer.', atH: 136, to: [{ user: 'oxf', readMin: 15 }, { user: 'lon', readMin: 30 }] },
  { label: 'q3', conv: 'quiz', from: 'lon', body: 'We came third! Freddie knew every flag.', atH: 88, to: [{ user: 'oxf', readMin: 25 }, { user: 'bto', readMin: 10 }] },
  { label: 'q4', conv: 'quiz', from: 'bto', body: 'Next week we win. I am revising capitals.', atH: 52, to: [{ user: 'oxf', readMin: 35 }, { user: 'lon', readMin: 40 }] },

  // ---- aisha (Manchester) and zara (York)
  { label: 'my1', conv: 'man-yrk', from: 'man', body: 'Zara, is the York Christmas market open yet?', atH: 169, to: one('yrk', 30) },
  { label: 'my2', conv: 'man-yrk', from: 'yrk', body: 'Opens on Friday. Mulled wine is on me.', atH: 165, to: one('man', 20) },
  { label: 'my3', conv: 'man-yrk', from: 'man', body: 'Deal. I will get the early train over the Pennines.', atH: 150, to: one('yrk', 45) },
  { label: 'my4', conv: 'man-yrk', from: 'yrk', body: 'Feathers McGraw refuses to fly in the rain. Diva.', atH: 120, to: one('man', 30) },
  { label: 'my5', conv: 'man-yrk', from: 'man', body: 'Pidge flew through a hailstorm yesterday. No fear.', atH: 100, to: one('yrk', 15) },
  { label: 'my6', conv: 'man-yrk', from: 'yrk', body: 'Pidge has no fear because Pidge has no brain.', atH: 96, to: one('man', 25) },
  { label: 'my7', conv: 'man-yrk', from: 'man', body: 'I have a new pigeon! It followed my breadcrumbs home.', atH: 62, to: one('yrk', 20) },
  { label: 'my8', conv: 'man-yrk', from: 'yrk', body: 'Name it after me. Please. I am begging.', atH: 58, to: one('man', 30) },

  // ---- aisha and niamh
  { label: 'md1', conv: 'man-dub', from: 'dub', body: 'Aisha! Callum gave me your name. Hello from across the water.', atH: 124, to: one('man', 50) },
  { label: 'md2', conv: 'man-dub', from: 'man', body: 'Hello! Any friend of Callum is a friend of Pidge.', atH: 108, to: one('dub', 35) },

  // ---- lena (Amsterdam) and priya
  { label: 'la1', conv: 'lon-ams', from: 'ams', body: 'Priya, hoi! Stroopwafel crossed the North Sea for this.', atH: 109, to: one('lon', 30) },
  { label: 'la2', conv: 'lon-ams', from: 'lon', body: 'Lena! Tell Stroopwafel she is a hero.', atH: 100, to: one('ams', 40) },
  { label: 'la3', conv: 'lon-ams', from: 'ams', body: 'She knows. She has been insufferable all day.', atH: 80, to: one('lon', 20) },
  { label: 'la4', conv: 'lon-ams', from: 'lon', body: 'Are you still coming to London in December?', atH: 50, to: one('ams', 60) },

  // ---- owen and freddie
  { label: 'cb1', conv: 'car-bto', from: 'bto', body: 'Owen, surfing in Cornwall next summer? Yes or yes.', atH: 149, to: one('car', 40) },
  { label: 'cb2', conv: 'car-bto', from: 'car', body: 'Yes. Obviously yes.', atH: 145, to: one('bto', 15) },
  { label: 'cb3', conv: 'car-bto', from: 'bto', body: 'I bought a wetsuit. It is very orange.', atH: 75, to: one('car', 25) },

  // ---- in the air at now: background flights, so the map is busy during the demo.
  { label: 'air1', conv: 'lon-ams', from: 'ams', body: 'Yes! Landing on the 12th. Save me a croissant.', atH: 2.5, to: one('lon', null), inAir: true },
  { label: 'air2', conv: 'man-yrk', from: 'yrk', body: 'The market is packed. Where are you?', atH: 0.6, to: one('man', null), inAir: true },
  { label: 'air3', conv: 'car-bto', from: 'car', body: 'The wetsuit photo is now my phone background.', atH: 1.5, to: one('bto', null), inAir: true },
  { label: 'air4', conv: 'quiz', from: 'oxf', body: 'Quiz tonight. Freddie, bring the flag book.', atH: 1.2, to: [{ user: 'lon', readMin: 15 }, { user: 'bto', readMin: null }], inAir: true },
  { label: 'air5', conv: 'man-dub', from: 'man', body: 'Callum says the festival is sold out. Is that true?', atH: 3, to: one('dub', null), inAir: true },
  { label: 'air6', conv: 'lon-oxf', from: 'lon', body: 'Chips were excellent. Same again next week?', atH: 4, to: one('oxf', 25), inAir: true },
  { label: 'air7', conv: 'edi-dub', from: 'dub', body: 'Shortbread received. All of it is gone.', atH: 5, to: one('edi', null), inAir: true },
];

// ================================================================ builder

export function buildScenario(input: ScenarioInput): Scenario {
  const { world, now: N, rigged } = input;
  // Ids do not depend on the world. A return flight's seed is its parent's id (app rule), so world-specific ids
  // would give each world a different timeline. The reset deletes all demo rows first, so the ids never collide.
  const id = (label: string) => detId(`demo:${label}`);
  const uid = (u: string) => {
    const v = input.userIds[u];
    if (!v) throw new Error(`No user id for demo user ${u}`);
    return v;
  };
  const tzOf = (u: string) => demoUser(u).tz;
  const signupAt = (u: string) => round(N - SIGNUP_H[u] * HOUR);

  const out: Scenario = {
    world,
    now: N,
    userIds: input.userIds,
    users: DEMO_USERS.map((u) => ({ key: u.key, id: uid(u.key), signupAt: signupAt(u.key) })),
    pigeons: [],
    conversations: [],
    members: [],
    messages: [],
    flights: [],
    reads: [],
    lures: [],
    eggs: [],
    swaps: [],
    spends: [],
    feedLog: [],
    facts: [],
    skipped: ['typing pings', 'pigeon upgrades (with --rich, seed_grants rows are an admin grant, not a user action)'],
  };

  // ---------------------------------------------------------------- pigeons
  const defs = new Map(PIGEONS.map((p) => [p.key, p]));
  const pigeonId = (key: string) => id(`pigeon:${key}`);
  const keyById = new Map(PIGEONS.map((p) => [pigeonId(p.key), p.key]));
  const personalityOf = (key: string): Personality => {
    const d = defs.get(key);
    if (!d) throw new Error(`Unknown pigeon ${key}`);
    if (d.personality) return d.personality;
    if (d.origin.kind === 'wild') return wildPersonality(wildLure.get(key)!.id);
    // A named chick with no wanted personality: the personality that its (default) egg id gives.
    const o = d.origin;
    if (o.kind !== 'egg') throw new Error(`Pigeon ${key} needs a personality`);
    return hatchPersonality(eggIdFor(o.parent, o.nth, null), personalityOf(o.parent));
  };

  // Wild pigeons of the past: a lure that landed 'delivered'. The lure id is the flight id (same as the app).
  const wildLure = new Map<string, { id: string; flight: Flight }>();
  for (const d of PIGEONS) {
    if (d.origin.kind !== 'wild') continue;
    let found: { id: string; flight: Flight } | null = null;
    for (let k = 0; k < 60 && !found; k++) {
      const lid = id(`lure:${d.key}~${k}`);
      const f = buildWildFlight({ id: lid, ownerHome: homeOf(d.owner), departsAt: round(N - d.origin.lureAtH * HOUR) });
      if (f.outcome === 'delivered' && f.arrivesAt < N && (!d.personality || wildPersonality(lid) === d.personality)) found = { id: lid, flight: f };
    }
    if (!found) throw new Error(`No wild flight seed for ${d.key}`);
    wildLure.set(d.key, found);
  }

  // ---------------------------------------------------------------- the busy check
  const busy = new Map<string, { start: number; end: number; label: string }[]>();
  const isFree = (key: string, start: number, end: number) => !(busy.get(key) ?? []).some((b) => start < b.end && b.start < end);
  const claim = (key: string, start: number, end: number, label: string) => {
    if (!isFree(key, start, end)) {
      const clash = busy.get(key)!.find((b) => start < b.end && b.start < end)!;
      throw new Error(`Pigeon ${key} is busy: "${label}" overlaps "${clash.label}"`);
    }
    (busy.get(key) ?? busy.set(key, []).get(key)!).push({ start, end, label });
  };

  // ---------------------------------------------------------------- eggs (derived from the flights)
  interface DerivedEgg {
    egg: EggSeed;
    parent: string;
    nth: number;
    /** The roster key of the chick, or `<parent>#<nth>` for a chick that the roster does not name. */
    chickKey: string;
    personality: Personality;
  }
  const eggIdCache = new Map<string, string>();
  /** The egg id of (parent, nth). For a named chick the id is chosen so that hatchPersonality gives its personality. */
  const eggIdFor = (parent: string, nth: number, want: Personality | null): string => {
    const k = `${parent}:${nth}`;
    const hit = eggIdCache.get(k);
    if (hit) return hit;
    const pp = personalityOf(parent);
    for (let i = 0; i < 400; i++) {
      const eid = id(i === 0 ? `egg:${k}` : `egg:${k}~${i}`);
      if (!want || hatchPersonality(eid, pp) === want) {
        eggIdCache.set(k, eid);
        return eid;
      }
    }
    throw new Error(`No egg id gives a ${want} chick for ${parent}`);
  };
  const namedChick = new Map(
    PIGEONS.filter((p) => p.origin.kind === 'egg').map((p) => {
      const o = p.origin as { parent: string; nth: number };
      return [`${o.parent}:${o.nth}`, p];
    }),
  );
  /** Delivered deliveries of each pigeon that landed by `atMs` (none of the history is intercepted). */
  const landedDeliveries = (pkey: string, atMs: number): number[] =>
    out.flights
      .filter((f) => f.row.kind === 'delivery' && f.row.pigeon_id === pigeonId(pkey) && f.flight.outcome === 'delivered' && f.flight.arrivesAt <= atMs)
      .map((f) => f.flight.arrivesAt)
      .sort((a, b) => a - b);
  /** All eggs laid by now, from the flights placed so far. Parents first, so a chick can be a parent too. */
  const deriveEggs = (): DerivedEgg[] => {
    const eggs: DerivedEgg[] = [];
    const parents: string[] = PIGEONS.map((p) => p.key);
    for (let i = 0; i < parents.length; i++) {
      const parent = parents[i];
      const arr = landedDeliveries(parent, N);
      const owner = parent.split(/[-#]/)[0];
      for (let nth = 1; nth * EGG_MILESTONE_DELIVERIES <= arr.length; nth++) {
        const landing = arr[nth * EGG_MILESTONE_DELIVERIES - 1];
        const laidAt = round(landing + LAY_DELAY_MS);
        if (laidAt > N) continue;
        const named = namedChick.get(`${parent}:${nth}`);
        const eid = eggIdFor(parent, nth, named?.personality ?? null);
        const chickKey = named?.key ?? `${parent}#${nth}`;
        eggs.push({
          egg: { id: eid, owner_id: uid(owner), parent_pigeon_id: pigeonId(parent), milestone: nth, laid_at: laidAt, hatch_at: laidAt + EGG_HATCH_MS },
          parent,
          nth,
          chickKey,
          personality: hatchPersonality(eid, personalityOf(parent)),
        });
        if (!named && !parents.includes(chickKey)) parents.push(chickKey);
      }
    }
    return eggs;
  };
  // The personality of an unnamed chick comes from its egg.
  const autoChickPersonality = new Map<string, Personality>();
  const origPersonalityOf = personalityOf;
  const personalityOfAny = (key: string): Personality => autoChickPersonality.get(key) ?? origPersonalityOf(key);

  /** When the pigeon exists (virtual ms). Infinity when its egg is not laid or not hatched by now. */
  const createdAt = (key: string): number => {
    const d = defs.get(key);
    if (d?.origin.kind === 'starter') return signupAt(d.owner);
    if (d?.origin.kind === 'wild') return round(wildLure.get(key)!.flight.arrivesAt);
    const e = deriveEggs().find((x) => x.chickKey === key);
    return e && e.egg.hatch_at <= N ? e.egg.hatch_at : Infinity;
  };
  /** Pigeons of an owner that exist at `atMs` (roster pigeons and unnamed chicks). */
  const loftAt = (owner: string, atMs: number): string[] => {
    const roster = PIGEONS.filter((p) => p.owner === owner && p.origin.kind !== 'egg' && createdAt(p.key) <= atMs).map((p) => p.key);
    const chicks = deriveEggs()
      .filter((e) => e.parent.split(/[-#]/)[0] === owner && e.egg.hatch_at <= Math.min(atMs, N))
      .map((e) => e.chickKey);
    return [...roster, ...chicks];
  };

  /** Same rule as isPigeonJetLaggedImpl: the latest delivered delivery of the pigeon, landed by `departsAt`. */
  const jetLagged = (pkey: string, departsAt: number): boolean => {
    let last: SeedFlight | null = null;
    for (const f of out.flights) {
      if (f.row.kind !== 'delivery' || f.row.pigeon_id !== pigeonId(pkey) || f.flight.outcome !== 'delivered') continue;
      if (f.flight.arrivesAt > departsAt) continue;
      if (!last || f.flight.arrivesAt > last.flight.arrivesAt) last = f;
    }
    if (!last || !last.row.from_user || !last.row.to_user) return false;
    const keyOf = (userId: string) => DEMO_USERS.find((u) => uid(u.key) === userId)!.key;
    const at = last.flight.arrivesAt;
    return departsAt < jetlagUntil(at, offsetHoursBetween(tzOf(keyOf(last.row.from_user)), tzOf(keyOf(last.row.to_user)), at));
  };

  // ---------------------------------------------------------------- row helpers
  const addConv = (label: string, creator: string, members: string[], title: string | null) => {
    const cid = id(`conv:${label}`);
    out.conversations.push({ id: cid, title, is_group: members.length > 2, created_by: uid(creator) });
    for (const m of members) out.members.push({ conversation_id: cid, user_id: uid(m) });
    return cid;
  };
  const addMsg = (label: string, conv: string, sender: string, body: string, sentAt: number, replyTo: string | null = null) => {
    if (body.length < 1 || body.length > 280) throw new Error(`Message "${label}" has ${body.length} characters`);
    const m: Msg = {
      id: id(`msg:${label}`),
      conversation_id: conv,
      sender_id: uid(sender),
      body,
      reply_to: replyTo,
      sent_at: round(sentAt),
      sender_tz: tzOf(sender),
      is_system: false,
    };
    out.messages.push(m);
    return m;
  };
  const addFlight = (label: string, flight: Flight, extra: FlightInsertExtra, spec?: SeedFlight['spec']) => {
    const row = flightToInsert(flight, extra);
    out.flights.push({ label, flight, extra, row, spec });
  };
  const delivery = (spec: DeliverySpec) => ({ f: buildDelivery(spec), spec: { kind: 'delivery' as const, spec } });
  const ret = (spec: ReturnSpec) => ({ f: buildReturn(spec), spec: { kind: 'return' as const, spec } });

  // ================================================================ scripted flights (placed first)
  const cConv = addConv('cam-edi', 'cam', ['cam', 'edi'], null);
  const gConv = addConv('group', 'cam', ['cam', 'edi', 'bri'], 'Lake District weekend');
  const nConv = addConv('cam-nyc', 'cam', ['cam', 'nyc'], null);
  const lConv = addConv('bri-cam', 'bri', ['bri', 'cam'], null);
  const sConv = addConv('bri-edi', 'bri', ['bri', 'edi'], null);
  const convIds: Record<string, string> = { 'cam-edi': cConv, group: gConv, 'cam-nyc': nConv, 'bri-cam': lConv, 'bri-edi': sConv };
  for (const c of HISTORY_CONVS) convIds[c.label] = addConv(c.label, c.creator, c.members, c.title);

  // --- (1) Reply overtakes the long message: edi -> cam, both in the air, the short one lands first.
  {
    const rr = rigged.replyOvertakes;
    const sArrive = N + 30 * MIN;
    const probe = buildDelivery({ id: 'p', seed: rr.short.seed, personality: rr.short.personality, from: 'edi', to: 'cam', chars: BODIES.short.length, departsAt: 0 });
    const sDeparts = round(sArrive - durationMs(probe));
    const lDeparts = sDeparts - rr.sentGapMin * MIN;
    const mL = addMsg('long', cConv, 'edi', BODIES.long, lDeparts);
    const mS = addMsg('short', cConv, 'edi', BODIES.short, sDeparts, mL.id);
    const mk = (m: Msg, key: string, seed: string, p: Personality, dep: number, name: string) => {
      const { f, spec } = delivery({ id: id(`flight:${name}`), seed, personality: p, pigeonId: pigeonId(key), from: 'edi', to: 'cam', chars: m.body.length, departsAt: dep });
      claim(key, f.departsAt, Infinity, name);
      addFlight(name, f, { conversationId: cConv, messageId: m.id, fromUser: uid('edi'), toUser: uid('cam'), createdBy: uid('edi') }, spec);
      return f;
    };
    const fL = mk(mL, 'edi-nessie', rr.long.seed, rr.long.personality, lDeparts, 'long (edi>cam)');
    const fS = mk(mS, 'edi-haggis', rr.short.seed, rr.short.personality, sDeparts, 'short reply (edi>cam)');
    out.facts.push(`reply overtakes: short lands ${((fL.arrivesAt - fS.arrivesAt) / MIN).toFixed(0)} min before the long message (rigged ${rr.shortLandsBeforeLongMin})`);
    if (fS.arrivesAt >= fL.arrivesAt) throw new Error('The short reply does not land first');
  }

  // --- (2) Interception target: cam -> edi, rigged Greggs, departs at now (+ offset).
  {
    const ic = rigged.intercept;
    const dep = round(N + (input.targetDepartsInMin ?? 0) * MIN);
    const m = addMsg('target', cConv, 'cam', BODIES.target, dep);
    const { f, spec } = delivery({ id: id('flight:target'), seed: ic.targetSeed, personality: ic.targetPersonality, pigeonId: pigeonId('cam-gordon'), from: 'cam', to: 'edi', chars: m.body.length, departsAt: dep });
    claim('cam-gordon', f.departsAt, Infinity, 'target');
    addFlight('target (cam>edi)', f, { conversationId: cConv, messageId: m.id, fromUser: uid('cam'), toUser: uid('edi'), createdBy: uid('cam') }, spec);
    // Rehearse the stage beat with the same code path as the rig: a chaser from Dot in the middle of the window.
    const mid = Math.round((ic.launchWindowMin[0] + ic.launchWindowMin[1]) / 2);
    const chaser = buildChaser(f, { id: 'preview', personality: 'loyal', departsAt: dep + mid * MIN, fixture: fixtureFor('cam', 'edi') });
    const hit = solveCatch(f, chaser);
    const g = f.timeline.findIndex((s) => s.event === 'greggs' && s.state === 'stalled');
    const gStart = dep + f.timeline.slice(0, g).reduce((s, x) => s + x.durMs, 0);
    out.facts.push(
      `interception target: Greggs ${((gStart - dep) / MIN).toFixed(0)}-${((gStart - dep + f.timeline[g].durMs) / MIN).toFixed(0)} min after departure; ` +
        `launch window ${ic.launchWindowMin[0]}-${ic.launchWindowMin[1]} min; preview chaser at ${mid} min ` +
        (hit ? `catches at +${((hit.t - dep) / MIN).toFixed(0)} min, km ${hit.km.toFixed(0)}` : 'MISSES (this one preview seed)') +
        `; rig hit rate ${(ic.hitRate.average * 100).toFixed(0)}% over ${ic.hitRate.chaserSeeds} chaser seeds`,
    );
    if (f.timeline[g] == null) throw new Error('The target has no Greggs stall');
  }

  // --- (3) Group message that stands at a Greggs mid-route (bri -> edi), copy to cam too. In the air at now.
  {
    const gm = rigged.greggsMid;
    const dep = round(N - gm.nowIntoFlightMin * MIN);
    const m = addMsg('g7', gConv, 'bri', BODIES.greggsMid, dep); // reply_to g6 is set below
    const e = delivery({ id: id('flight:g7>edi'), seed: gm.seed, personality: gm.personality, pigeonId: pigeonId('bri-clifton'), from: 'bri', to: 'edi', chars: m.body.length, departsAt: dep });
    claim('bri-clifton', e.f.departsAt, Infinity, 'g7>edi');
    addFlight('g7 greggs (bri>edi)', e.f, { conversationId: gConv, messageId: m.id, fromUser: uid('bri'), toUser: uid('edi'), createdBy: uid('bri') }, e.spec);
    let c: ReturnType<typeof delivery> | null = null;
    for (let k = 0; k < 40 && !c; k++) {
      const x = delivery({ id: id('flight:g7>cam'), seed: k === 0 ? 'demo:g7>cam' : `demo:g7>cam~${k}`, personality: 'showoff', pigeonId: pigeonId('bri-banksy'), from: 'bri', to: 'cam', chars: m.body.length, departsAt: dep });
      if (x.f.outcome === 'delivered') c = x;
    }
    if (!c) throw new Error('No delivered seed for g7>cam');
    claim('bri-banksy', c.f.departsAt, Infinity, 'g7>cam');
    addFlight('g7 (bri>cam)', c.f, { conversationId: gConv, messageId: m.id, fromUser: uid('bri'), toUser: uid('cam'), createdBy: uid('bri') }, c.spec);
    const st = e.f.timeline.findIndex((s) => s.event === 'greggs' && s.state === 'stalled' && s.durMs > 40 * MIN);
    out.facts.push(`mid-route Greggs: bri>edi is ${gm.nowIntoFlightMin} min into the flight, inside the stall (${gm.stall.startMin}-${(gm.stall.startMin + gm.stall.durationMin).toFixed(0)} min); stall segment ${st}`);
  }

  // --- (4) One lost flight (hawk): bri -> cam, the hawk takes it 45 virtual minutes after now.
  {
    const ls = rigged.lost;
    const dep = round(N + 45 * MIN - ls.lostAtMin * MIN);
    const m = addMsg('lost', lConv, 'bri', BODIES.lost, dep);
    const { f, spec } = delivery({ id: id('flight:lost'), seed: ls.seed, personality: ls.personality, pigeonId: pigeonId('bri-brunel'), from: 'bri', to: 'cam', chars: m.body.length, departsAt: dep });
    if (f.outcome !== 'lost') throw new Error('The rigged lost seed does not lose the flight');
    claim('bri-brunel', f.departsAt, Infinity, 'lost');
    addFlight('lost (bri>cam)', f, { conversationId: lConv, messageId: m.id, fromUser: uid('bri'), toUser: uid('cam'), createdBy: uid('bri') }, spec);
    out.facts.push(`lost flight: bri>cam is lost in ${((f.arrivesAt - N) / MIN).toFixed(0)} min (${f.timeline[f.timeline.length - 1].label})`);
  }

  // --- (5) Return that carries "Seen" and lands 3 minutes after now (cam's message to edi, read on arrival).
  {
    const body = 'Train tickets booked. Platform nine and three quarters.';
    const fx = fixtureFor('cam', 'edi');
    const probeD = buildDelivery({ id: id('flight:seen'), seed: 'demo:seen', personality: 'chaotic', from: 'cam', to: 'edi', chars: body.length, departsAt: 0 });
    const probeR = buildReturn({ id: id('flight:seen:return'), parent: probeD, personality: 'chaotic', departsAt: 0, fixture: fx });
    const retDep = round(N + 3 * MIN - durationMs(probeR));
    const arrive = retDep - 25 * MIN;
    const dep = round(arrive - durationMs(probeD));
    const m = addMsg('seen', cConv, 'cam', body, dep);
    const d = delivery({ id: id('flight:seen'), seed: 'demo:seen', personality: 'chaotic', pigeonId: pigeonId('cam-biscuit'), from: 'cam', to: 'edi', chars: body.length, departsAt: dep });
    const r = ret({ id: id('flight:seen:return'), parent: d.f, personality: 'chaotic', pigeonId: pigeonId('cam-biscuit'), departsAt: retDep, fixture: fx });
    if (d.f.outcome !== 'delivered' || d.f.arrivesAt > retDep) throw new Error('The "Seen" delivery is not ready before the return');
    if (Math.abs(r.f.arrivesAt - (N + 3 * MIN)) > 2) throw new Error(`The "Seen" return lands off target: ${r.f.arrivesAt - N}`);
    claim('cam-biscuit', d.f.departsAt, r.f.arrivesAt, 'seen');
    addFlight('seen (cam>edi)', d.f, { conversationId: cConv, messageId: m.id, fromUser: uid('cam'), toUser: uid('edi'), createdBy: uid('cam') }, d.spec);
    addFlight('seen return (edi>cam)', r.f, { conversationId: cConv, fromUser: uid('edi'), toUser: uid('cam'), createdBy: uid('edi') }, r.spec);
    out.reads.push({ flight_id: d.f.id, reader_id: uid('edi'), read_at: retDep });
    out.facts.push(`"Seen" return lands at now+${((r.f.arrivesAt - N) / MIN).toFixed(1)} min, read_at ${((retDep - r.f.departsAt) / MIN).toFixed(0)} min before it departs`);
  }

  // --- (6) Jet-lagged pigeon flying home from New York (cam's message to nyc, read on arrival).
  {
    const fx = fixtureFor('cam', 'nyc');
    const retDep = round(N - 30 * HOUR);
    const body = 'Landed yet? Brenda sends her regards.';
    const probeD = buildDelivery({ id: id('flight:nyc'), seed: 'demo:nyc', personality: 'loyal', from: 'cam', to: 'nyc', chars: body.length, departsAt: 0 });
    const arrive = retDep - 1 * HOUR;
    const dep = round(arrive - durationMs(probeD));
    const m = addMsg('nyc', nConv, 'cam', body, dep);
    const d = delivery({ id: id('flight:nyc'), seed: 'demo:nyc', personality: 'loyal', pigeonId: pigeonId('cam-brenda'), from: 'cam', to: 'nyc', chars: m.body.length, departsAt: dep });
    const r = ret({ id: id('flight:nyc:return'), parent: d.f, personality: 'loyal', pigeonId: pigeonId('cam-brenda'), departsAt: retDep, fixture: fx, jetLagged: true });
    if (d.f.outcome !== 'delivered') throw new Error('The New York delivery is lost: change the seed');
    claim('cam-brenda', d.f.departsAt, r.f.arrivesAt, 'nyc');
    addFlight('new york (cam>nyc)', d.f, { conversationId: nConv, messageId: m.id, fromUser: uid('cam'), toUser: uid('nyc'), createdBy: uid('cam') }, d.spec);
    addFlight('new york return JET-LAGGED (nyc>cam)', r.f, { conversationId: nConv, fromUser: uid('nyc'), toUser: uid('cam'), createdBy: uid('nyc') }, r.spec);
    out.reads.push({ flight_id: d.f.id, reader_id: uid('nyc'), read_at: retDep });
    out.facts.push(`jet-lagged return from New York: in the air now, lands at now+${((r.f.arrivesAt - N) / HOUR).toFixed(0)} h (speed x0.7)`);
  }

  // --- (7) A wild pigeon on its way to the loft of cam (a breadcrumb lure). The egg that hatches soon is SOON_EGG.
  {
    // The lure id is the flight id: wildPersonality(lure id) then matches the engine pigeon of the flight.
    let w: Flight | null = null;
    for (let k = 0; k < 40 && !w; k++) {
      const wid = id(k === 0 ? 'flight:wild' : `flight:wild~${k}`);
      const f = buildWildFlight({ id: wid, ownerHome: homeOf('cam'), departsAt: round(N - 10 * MIN) });
      if (f.outcome === 'delivered' && f.arrivesAt > N + 10 * MIN) w = f;
    }
    if (!w) throw new Error('No wild flight seed lands after now');
    addFlight('wild pigeon (to cam)', w, { conversationId: null, fromUser: null, toUser: uid('cam'), createdBy: uid('cam') });
    out.lures.push({ id: w.id, user_id: uid('cam'), placed_at: w.departsAt, flight_id: w.id });
    out.spends.push({ user_id: uid('cam'), kind: 'breadcrumbs', amount: BREADCRUMB_COST_SEEDS, at: w.departsAt });
    out.facts.push(`wild pigeon: ${w.distanceKm.toFixed(0)} km out, lands at the loft of cam at now+${((w.arrivesAt - N) / MIN).toFixed(0)} min`);
  }

  // --- (8) Scroll swap (TECH 8.9): bri -> edi and edi -> bri pass in mid-air 5 virtual minutes before now.
  {
    const sw = rigged.swap;
    const tag = input.swapTag ?? '';
    const dA = round(N - 5 * MIN - sw.swapAtMin * MIN);
    const dB = round(dA + sw.gapMin * MIN);
    const mA = addMsg(`swapA${tag}`, sConv, 'bri', BODIES.swapA, dA);
    const mB = addMsg(`swapB${tag}`, sConv, 'edi', BODIES.swapB, dB);
    const a = delivery({ id: id(`flight:swapA${tag}`), seed: sw.a.seed, personality: sw.a.personality, pigeonId: pigeonId('bri-wallace'), from: 'bri', to: 'edi', chars: mA.body.length, departsAt: dA });
    const b = delivery({ id: id(`flight:swapB${tag}`), seed: sw.b.seed, personality: sw.b.personality, pigeonId: pigeonId('edi-irn'), from: 'edi', to: 'bri', chars: mB.body.length, departsAt: dB });
    if (a.f.outcome !== 'delivered' || b.f.outcome !== 'delivered') throw new Error('A rigged swap flight is lost: run npx tsx scripts/rig-seeds.ts');
    claim('bri-wallace', a.f.departsAt, Infinity, 'swapA');
    claim('edi-irn', b.f.departsAt, Infinity, 'swapB');
    addFlight(SWAP_LABELS[0], a.f, { conversationId: sConv, messageId: mA.id, fromUser: uid('bri'), toUser: uid('edi'), createdBy: uid('bri') }, a.spec);
    addFlight(SWAP_LABELS[1], b.f, { conversationId: sConv, messageId: mB.id, fromUser: uid('edi'), toUser: uid('bri'), createdBy: uid('edi') }, b.spec);
    // Same call as the app (detectSwap with the rigged seed). The row is stored and never computed again.
    const s = detectSwap(a.f, b.f, sw.swapSeed, [], TOWNS);
    if (!s) throw new Error('The rigged swap seed does not swap: run npx tsx scripts/rig-seeds.ts');
    out.swaps.push({ flight_a: s.flightA, flight_b: s.flightB, at: s.at, near_label: s.nearLabel });
    out.facts.push(
      `scroll swap: bri>edi and edi>bri passed ${s.distanceKm.toFixed(2)} km apart near ${s.nearLabel} at now-${((N - s.at) / MIN).toFixed(0)} min; ` +
        `they land at now+${((a.f.arrivesAt - N) / MIN).toFixed(0)} and now+${((b.f.arrivesAt - N) / MIN).toFixed(0)} min`,
    );
  }

  // ================================================================ history (forward, in time order)
  // The Lake District group: long messages first, short ones later, so the arrival order differs for each member.
  const GROUP: HistorySend[] = [
    {
      label: 'g1',
      conv: 'group',
      from: 'cam',
      body: 'Lake District weekend! I will bring the big tent and enough snacks for a small army. Pack waterproofs, because the forecast looks grim and the rain will find every hole.',
      atH: 132,
      // The rainy recorded fixture: this copy arrives smudged.
      to: [
        { user: 'edi', readMin: 40, fixture: 'cambridge-edinburgh-rainy' },
        { user: 'bri', readMin: 180 },
      ],
      via: ['cam-gordon', 'cam-dot'],
    },
    { label: 'g2', conv: 'group', from: 'edi', body: 'Tent: I have one. It has a hole.', atH: 130, replyTo: 'g1', to: [{ user: 'cam', readMin: 15 }, { user: 'bri', readMin: null }] },
    { label: 'g3', conv: 'group', from: 'bri', body: 'Can someone bring a stove?', atH: 129, to: [{ user: 'cam', readMin: 60 }, { user: 'edi', readMin: 20 }] },
    { label: 'g4', conv: 'group', from: 'cam', body: 'I will bring the stove. Jess, can you bring a kettle?', atH: 113, replyTo: 'g3', to: [{ user: 'edi', readMin: 90 }, { user: 'bri', readMin: 25 }], via: ['cam-dot', 'cam-brenda', 'cam-gordon'] },
    { label: 'g5', conv: 'group', from: 'edi', body: 'Stove sorted then. Which day are we going?', atH: 98, replyTo: 'g4', to: [{ user: 'cam', readMin: 10 }, { user: 'bri', readMin: 70 }] },
    {
      label: 'g6',
      conv: 'group',
      from: 'bri',
      body: 'Saturday! I will set off at dawn and I will bring the kettle, a second kettle, and a small and very loud radio, so nobody gets any ideas about sleeping in.',
      atH: 95,
      to: [{ user: 'cam', readMin: 35 }, { user: 'edi', readMin: 200 }],
    },
  ];
  const CAM_EDI: HistorySend[] = [
    { label: 'a', conv: 'cam-edi', from: 'edi', body: 'Pub on Saturday?', atH: 60, to: [{ user: 'cam', readMin: 30 }] },
    { label: 'b', conv: 'cam-edi', from: 'cam', body: 'Yes! Eight at the Eagle?', atH: 48, replyTo: 'a', to: [{ user: 'edi', readMin: 45 }], via: ['cam-dot', 'cam-gordon'] },
  ];
  const NYC: HistorySend[] = [
    { label: 'ny1', conv: 'cam-nyc', from: 'nyc', body: 'Greetings from Brooklyn! Liberty is very proud of herself.', atH: 196.5, to: [{ user: 'cam', readMin: 20 }], inAir: true },
  ];

  // ---------------------------------------------------------------- wild pigeons of the past (before the history: they spend seeds)
  for (const d of PIGEONS) {
    if (d.origin.kind !== 'wild') continue;
    const l = wildLure.get(d.key)!;
    addFlight(`wild pigeon (to ${d.owner})`, l.flight, { conversationId: null, fromUser: null, toUser: uid(d.owner), createdBy: uid(d.owner) });
    out.lures.push({ id: l.id, user_id: uid(d.owner), placed_at: l.flight.departsAt, flight_id: l.id });
    out.spends.push({ user_id: uid(d.owner), kind: 'breadcrumbs', amount: BREADCRUMB_COST_SEEDS, at: l.flight.departsAt });
  }

  // ---------------------------------------------------------------- feeds
  // A pigeon is fed 10 minutes before a departure when it would be hungry, and only when the owner can pay
  // (FEED_COST_SEEDS). Otherwise it flies hungry and slower, the same as in the app. The scripted flights
  // must leave fed: they are fed even if checkFeasible() then finds that the owner cannot pay.
  const fedState = new Map<string, number>();
  const fedOf = (key: string) => fedState.get(key) ?? createdAt(key);
  const balance = (owner: string, t: number, extra: SpendSeed[]) => {
    const u = uid(owner);
    let n = 0;
    for (const f of out.flights) if (f.row.kind === 'return' && f.row.to_user === u && f.flight.arrivesAt <= t) n += Math.ceil(f.row.distance_km / 10);
    for (const sp of out.spends) if (sp.user_id === u && sp.at <= t) n -= sp.amount;
    for (const sp of extra) if (sp.user_id === u && sp.at <= t) n -= sp.amount;
    return n;
  };
  /** A spend at `t` keeps the balance >= 0 at `t` and at each later spend that is already recorded. */
  const canSpend = (owner: string, t: number, pending: SpendSeed[]) => {
    if (balance(owner, t, pending) < 0) return false;
    return !out.spends.some((sp) => sp.user_id === uid(owner) && sp.at > t && balance(owner, sp.at, pending) < 0);
  };
  const ownerOf = (key: string) => key.split(/[-#]/)[0];
  const feed = (key: string, at: number) => {
    out.spends.push({ user_id: uid(ownerOf(key)), kind: 'feed', amount: FEED_COST_SEEDS, at });
    out.feedLog.push({ pigeon_id: pigeonId(key), at });
    fedState.set(key, at);
  };

  // ---------------------------------------------------------------- the history
  const placeErrors: string[] = [];
  const historyLabels = new Set<string>();
  const sends = [...HISTORY, ...GROUP, ...CAM_EDI, ...NYC].sort((x, y) => y.atH - x.atH);
  const msgIdByLabel = (label: string) => id(`msg:${label}`);
  for (const s of sends) {
    const sentAt = round(N - s.atH * HOUR);
    if (sentAt < signupAt(s.from)) throw new Error(`"${s.label}" is sent before ${s.from} signed up`);
    for (const r of s.to) if (sentAt < signupAt(r.user)) throw new Error(`"${s.label}" is sent to ${r.user} before ${r.user} signed up`);
    const msg = addMsg(s.label, convIds[s.conv], s.from, s.body, sentAt, s.replyTo ? msgIdByLabel(s.replyTo) : null);
    const roster = PIGEONS.filter((p) => p.owner === s.from).map((p) => p.key);
    const order = [...(s.via ?? []), ...roster.filter((k) => !(s.via ?? []).includes(k))];
    for (const r of s.to) {
      const fl = `${s.label}>${r.user}`;
      const fixture = r.fixture ?? fixtureFor(s.from, r.user);
      let placed = false;
      const rejected: string[] = [];
      for (const key of order) {
        if (createdAt(key) > sentAt) {
          rejected.push(`${key} not hatched`);
          continue;
        }
        if (!isFree(key, sentAt, sentAt + 1)) {
          const b = busy.get(key)!.find((x) => x.start < sentAt + 1 && sentAt < x.end)!;
          rejected.push(`${key} busy (${b.label} now${((b.start - N) / HOUR).toFixed(1)}h..now${((b.end - N) / HOUR).toFixed(1)}h)`);
          continue;
        }
        const canMarry = loftAt(s.from, sentAt).length >= MARRIAGE_MIN_PIGEONS;
        const jl = jetLagged(key, sentAt);
        // One attempt = one flight id (the app rolls a new uuid for each send). The seed does not depend on
        // the world, and a return's seed is its parent's id (app rule). Retry until the delivery and its return
        // are both delivered: the only loss of the demo is the scripted hawk.
        const attempt = (k: number) => {
          // Feeds of this attempt. They are kept only if this pigeon takes the message.
          const pending: SpendSeed[] = [];
          const pendingLog: { pigeon_id: string; at: number }[] = [];
          let fed = fedOf(key);
          const feedBefore = (t: number) => {
            if (t - fed <= FULL_MS) return;
            const at = round(t - 10 * MIN);
            const sp: SpendSeed = { user_id: uid(s.from), kind: 'feed', amount: FEED_COST_SEEDS, at };
            if (at >= createdAt(key) && canSpend(s.from, at, [...pending, sp])) {
              pending.push(sp);
              pendingLog.push({ pigeon_id: pigeonId(key), at });
              fed = at;
            }
          };
          feedBefore(sentAt);
          const tag = k === 0 ? fl : `${fl}~${k}`;
          const d = delivery({ id: id(`flight:${tag}`), seed: `demo:${tag}`, personality: personalityOfAny(key), pigeonId: pigeonId(key), from: s.from, to: r.user, chars: s.body.length, departsAt: sentAt, fixture, canMarry, jetLagged: jl, fedAt: fed });
          if (d.f.outcome !== 'delivered' || isMarried(d.f)) return null;
          const readAt = r.readMin == null ? null : round(d.f.arrivesAt + r.readMin * MIN);
          const retDep = round(readAt == null ? d.f.arrivesAt + RETURN_WAIT_MS : Math.min(readAt, d.f.arrivesAt + RETURN_WAIT_MS));
          // A return exists only when the app has created it by now (read, or the wait timeout).
          let rr: ReturnType<typeof ret> | null = null;
          if (retDep <= N) {
            feedBefore(retDep);
            // jet lag of the return: the delivery that just landed is the latest one of the pigeon.
            const at = d.f.arrivesAt;
            const jlr = retDep < jetlagUntil(at, offsetHoursBetween(tzOf(s.from), tzOf(r.user), at));
            rr = ret({ id: id(`flight:${tag}:return`), parent: d.f, personality: personalityOfAny(key), pigeonId: pigeonId(key), departsAt: retDep, fixture, jetLagged: jlr, fedAt: fed });
            if (rr.f.outcome !== 'delivered') return null;
          }
          return { d, rr, readAt, pending, pendingLog, fed };
        };
        let a: NonNullable<ReturnType<typeof attempt>> | null = null;
        for (let k = 0; k < 40 && !a; k++) a = attempt(k);
        if (!a) throw new Error(`No flight id for "${fl}" where the delivery and the return are delivered`);
        const { d, rr, readAt, pending, pendingLog, fed } = a;
        const end = rr ? rr.f.arrivesAt : Infinity;
        if (!isFree(key, sentAt, end)) {
          rejected.push(`${key} not back before its next flight (back at now${((end - N) / HOUR).toFixed(1)}h)`);
          continue;
        }
        if (!s.inAir && end > N) {
          rejected.push(`${key} not home before now (back at now+${((end - N) / HOUR).toFixed(1)}h)`);
          continue;
        }
        claim(key, sentAt, end, fl);
        out.spends.push(...pending);
        out.feedLog.push(...pendingLog);
        fedState.set(key, fed);
        const common = { conversationId: msg.conversation_id };
        addFlight(fl, d.f, { ...common, messageId: msg.id, fromUser: uid(s.from), toUser: uid(r.user), createdBy: uid(s.from) }, d.spec);
        historyLabels.add(fl);
        if (rr) {
          addFlight(`${fl} return`, rr.f, { ...common, fromUser: uid(r.user), toUser: uid(s.from), createdBy: uid(r.user) }, rr.spec);
          historyLabels.add(`${fl} return`);
        }
        if (readAt != null && readAt <= N) out.reads.push({ flight_id: d.f.id, reader_id: uid(r.user), read_at: readAt });
        placed = true;
        break;
      }
      if (process.env.SEED_DEBUG && s.via && rejected.length && rejected[0].startsWith(s.via[0])) placeErrors.push(`"${fl}": not ${rejected[0]}`);
      if (!placed) {
        const why = `No free ${s.from} pigeon for "${fl}" at now-${s.atH}h: ${rejected.join('; ')}`;
        if (!process.env.SEED_DEBUG) throw new Error(why);
        placeErrors.push(why);
      }
    }
  }
  // g7 (in the air now) was placed above; it replies to g6.
  out.messages.find((x) => x.id === id('msg:g7'))!.reply_to = id('msg:g6');

  if (process.env.SEED_DEBUG) {
    for (const e of placeErrors) console.log(`[debug] PLACE: ${e}`);
    for (const p of PIGEONS) {
      const arr = landedDeliveries(p.key, N).map((t) => ((t - N) / HOUR).toFixed(1));
      console.log(`[debug] ${p.key}: created ${((createdAt(p.key) - N) / HOUR).toFixed(1)}h, ${arr.length} landed deliveries at ${arr.join(' ')}`);
    }
  }

  // ---------------------------------------------------------------- feeds of the scripted flights (they must leave fed)
  // The scripted flights are the last flights of their pigeons, so the history feeds are all before them.
  const scripted = out.flights
    .filter((f) => f.row.pigeon_id && !historyLabels.has(f.label))
    .sort((a, b) => a.flight.departsAt - b.flight.departsAt);
  for (const sf of scripted) {
    const key = keyById.get(sf.row.pigeon_id!)!;
    if (sf.flight.departsAt - fedOf(key) > FULL_MS) feed(key, round(sf.flight.departsAt - 10 * MIN));
  }

  // ================================================================ derived rows: eggs, chicks, wild pigeons
  const eggs = deriveEggs();
  for (const e of eggs) if (!defs.has(e.chickKey)) autoChickPersonality.set(e.chickKey, e.personality);
  out.eggs = eggs.map((e) => e.egg);
  const nameOf = (key: string): string => {
    const d = defs.get(key);
    if (d?.name) return d.name;
    if (d?.origin.kind === 'wild') return wildPigeonName(wildLure.get(key)!.id);
    const e = eggs.find((x) => x.chickKey === key)!;
    return chickName(nameOf(e.parent));
  };
  const pigeonRow = (key: string, owner: string, personality: Personality, created: number, extra: Partial<PigeonSeed>): PigeonSeed => ({
    id: pigeonId(key),
    owner_id: uid(owner),
    name: nameOf(key),
    personality,
    base_speed_kmh: STARTER_SPEED_KMH,
    fed_at: created,
    source: 'starter',
    parent_id: null,
    skin: null,
    egg_id: null,
    lure_id: null,
    created_at: new Date(created).toISOString(),
    ...extra,
  });
  for (const d of PIGEONS) {
    if (d.origin.kind === 'starter') out.pigeons.push(pigeonRow(d.key, d.owner, personalityOf(d.key), signupAt(d.owner), {}));
    if (d.origin.kind === 'wild') {
      const l = wildLure.get(d.key)!;
      out.pigeons.push(pigeonRow(d.key, d.owner, wildPersonality(l.id), round(l.flight.arrivesAt), { source: 'wild', lure_id: l.id }));
    }
  }
  for (const e of eggs) {
    if (e.egg.hatch_at > N) continue;
    out.pigeons.push(pigeonRow(e.chickKey, ownerOf(e.parent), e.personality, e.egg.hatch_at, { source: 'egg', parent_id: pigeonId(e.parent), egg_id: e.egg.id }));
    keyById.set(pigeonId(e.chickKey), e.chickKey);
  }
  for (const d of PIGEONS) {
    if (d.origin.kind === 'egg' && !out.pigeons.some((p) => p.id === pigeonId(d.key))) {
      throw new Error(`Chick ${d.key} has no egg: ${d.origin.parent} needs ${d.origin.nth * EGG_MILESTONE_DELIVERIES} delivered deliveries (has ${landedDeliveries(d.origin.parent, N).length})`);
    }
  }

  // ---------------------------------------------------------------- the morning feed
  // On the morning of the demo, the owners feed each pigeon that would get hungry in the next 4 hours (if they can pay).
  for (const p of out.pigeons) {
    const key = keyById.get(p.id)!;
    const at = round(N - 50 * MIN);
    const sp: SpendSeed = { user_id: p.owner_id, kind: 'feed', amount: FEED_COST_SEEDS, at };
    if (N + 4 * HOUR - fedOf(key) > FULL_MS && fedOf(key) <= at && canSpend(ownerOf(key), at, [sp])) feed(key, at);
    p.fed_at = fedOf(key);
  }
  out.spends.sort((a, b) => a.at - b.at);

  // ================================================================ checks and facts
  checkFeasible(out, { signupAt, keyById, loftAt, jetLagged, personalityOf: personalityOfAny });

  const inGroup = out.messages.filter((m) => m.conversation_id === gConv && !m.is_system && m.sent_at <= N - 24 * HOUR);
  let inversions = 0;
  for (const user of ['cam', 'edi', 'bri']) {
    const arr = inGroup
      .filter((m) => m.sender_id !== uid(user))
      .map((m) => ({ sent: m.sent_at, arrives: out.flights.find((f) => f.row.message_id === m.id && f.row.to_user === uid(user))!.flight.arrivesAt }));
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[i].sent < arr[j].sent && arr[i].arrives > arr[j].arrives) inversions++;
  }
  out.facts.push(`group: ${inGroup.length} messages already landed, ${inversions} pairs arrive out of send order (summed over 3 members)`);
  if (inversions < 1) throw new Error('The group has no out-of-order arrival');
  const rainy = out.flights.find((f) => f.label === 'g1>edi')!.flight;
  out.facts.push(`rainy copy g1>edi: rain ${rainy.rainMm.toFixed(2)} mm, damage ${rainy.damage.toFixed(3)} (needs >= 0.1)`);
  if (rainy.damage < 0.1) throw new Error('The rainy copy has damage below 0.1');

  // The loft of each user at now (derived with the real function).
  const allFlights = out.flights.map((f) => f.flight);
  const statusAt = (pid: string) => derivePigeonStatusImpl(pid, allFlights, N);
  const homeNames = (u: string) => out.pigeons.filter((p) => p.owner_id === uid(u) && statusAt(p.id) === 'home').map((p) => p.name);
  if (homeNames('cam').length < 2) throw new Error('cam needs 2 home pigeons for the stage beats');
  const soonEgg = out.eggs.find((e) => e.parent_pigeon_id === pigeonId(SOON_EGG.parent) && e.milestone === SOON_EGG.nth);
  if (!soonEgg || soonEgg.hatch_at <= N || soonEgg.hatch_at > N + SOON_EGG.withinMs) {
    throw new Error(`The egg of Gordon must hatch in the 30 min after now (hatch_at ${soonEgg ? `now+${((soonEgg.hatch_at - N) / MIN).toFixed(0)} min` : 'none'}). Move send p15.`);
  }
  out.facts.push(`egg of Gordon (cam) hatches at now+${((soonEgg.hatch_at - N) / MIN).toFixed(0)} min`);
  for (const u of DEMO_USERS) {
    const mine = out.pigeons.filter((p) => p.owner_id === uid(u.key));
    const desc = mine.map((p) => `${p.name} (${p.source}, ${p.personality}, ${statusAt(p.id)}, hunger ${hungry(N, p.fed_at).toFixed(2)})`).join('; ');
    out.facts.push(`loft of ${u.username}: ${seedBalanceAt(out, uid(u.key), N)} seeds; ${desc}`);
  }

  // Every flight ends consistently.
  for (const f of out.flights) void effectiveEnd(f.flight, []);
  out.flights.sort((x, y) => x.row.departs_at - y.row.departs_at);
  out.messages.sort((x, y) => x.sent_at - y.sent_at);
  return out;
}

// ================================================================ feasibility

/** seed_balance() at `atMs`: landed returns to the user, minus the spends. (No grants: --rich is separate.) */
export function seedBalanceAt(sc: Scenario, userId: string, atMs: number): number {
  let n = 0;
  for (const f of sc.flights) if (f.row.kind === 'return' && f.row.to_user === userId && f.flight.arrivesAt <= atMs) n += Math.ceil(f.row.distance_km / 10);
  for (const s of sc.spends) if (s.user_id === userId && s.at <= atMs) n -= s.amount;
  return n;
}

interface FeasibleCtx {
  signupAt: (key: string) => number;
  keyById: Map<string, string>;
  loftAt: (owner: string, atMs: number) => string[];
  jetLagged: (pkey: string, departsAt: number) => boolean;
  personalityOf: (key: string) => Personality;
}

/** Throws on the first state that the app cannot reach. See the header of this file for the rules. */
export function checkFeasible(sc: Scenario, ctx: FeasibleCtx): void {
  const N = sc.now;
  const fail = (msg: string) => {
    throw new Error(`Not feasible: ${msg}`);
  };
  const userKey = new Map(DEMO_USERS.map((u) => [sc.userIds[u.key], u.key]));
  const pigeonById = new Map(sc.pigeons.map((p) => [p.id, p]));
  const flights = sc.flights.map((f) => f.flight);

  // Starter flock: 2 pigeons with different personalities, made at the sign-up.
  for (const u of DEMO_USERS) {
    const st = sc.pigeons.filter((p) => p.owner_id === sc.userIds[u.key] && p.source === 'starter');
    if (st.length !== 2) fail(`${u.username} has ${st.length} starter pigeons, not 2`);
    if (st[0].personality === st[1].personality) fail(`the starters of ${u.username} have the same personality`);
    for (const p of st) if (new Date(p.created_at).getTime() !== ctx.signupAt(u.key)) fail(`starter ${p.name} is not made at the sign-up`);
  }
  // Eggs and chicks.
  for (const e of sc.eggs) {
    const parent = pigeonById.get(e.parent_pigeon_id);
    if (!parent) fail(`egg ${e.id} has no parent`);
    if (e.hatch_at !== e.laid_at + EGG_HATCH_MS) fail(`egg ${e.id} does not hatch 4 h after it is laid`);
    const landed = sc.flights.filter(
      (f) => f.row.kind === 'delivery' && f.row.pigeon_id === e.parent_pigeon_id && f.flight.outcome === 'delivered' && f.flight.arrivesAt <= e.laid_at,
    ).length;
    if (landed < e.milestone * EGG_MILESTONE_DELIVERIES) fail(`egg ${e.milestone} of ${parent!.name} is laid after ${landed} deliveries`);
    if (landed >= (e.milestone + 1) * EGG_MILESTONE_DELIVERIES) fail(`egg ${e.milestone} of ${parent!.name} is laid after the next milestone`);
    const chickRow = sc.pigeons.find((p) => p.egg_id === e.id);
    if (e.hatch_at <= N && !chickRow) fail(`egg ${e.id} hatched but has no chick`);
    if (e.hatch_at > N && chickRow) fail(`egg ${e.id} has a chick before it hatches`);
    if (chickRow && chickRow.personality !== hatchPersonality(e.id, parent!.personality)) fail(`chick ${chickRow.name} has the wrong personality`);
    if (chickRow && (chickRow.parent_id !== parent!.id || new Date(chickRow.created_at).getTime() !== e.hatch_at)) fail(`chick ${chickRow.name} has the wrong parent or time`);
  }
  for (const p of sc.pigeons) {
    if (p.source === 'egg' && !sc.eggs.some((e) => e.id === p.egg_id)) fail(`pigeon ${p.name} has no egg`);
    if (p.source === 'wild') {
      const l = sc.lures.find((x) => x.id === p.lure_id);
      const f = l && sc.flights.find((x) => x.row.id === l.flight_id);
      if (!l || !f || f.flight.outcome !== 'delivered' || f.flight.arrivesAt > N) fail(`wild pigeon ${p.name} has no landed lure`);
      if (p.personality !== wildPersonality(l!.id)) fail(`wild pigeon ${p.name} has the wrong personality`);
    }
    if (p.base_speed_kmh !== STARTER_SPEED_KMH) fail(`pigeon ${p.name} has a speed that the app never gives`);
  }
  // Every egg that is due exists (the egg sweeper lays the latest milestone).
  for (const p of sc.pigeons) {
    const landed = sc.flights.filter((f) => f.row.kind === 'delivery' && f.row.pigeon_id === p.id && f.flight.outcome === 'delivered' && f.flight.arrivesAt <= N).length;
    const due = Math.floor(landed / EGG_MILESTONE_DELIVERIES);
    if (due > 0 && !sc.eggs.some((e) => e.parent_pigeon_id === p.id && e.milestone >= due)) fail(`${p.name} has ${landed} deliveries but no egg ${due}`);
  }
  // Lures: one breadcrumbs spend each.
  for (const l of sc.lures) {
    if (!sc.spends.some((s) => s.user_id === l.user_id && s.kind === 'breadcrumbs' && s.at === l.placed_at)) fail(`lure ${l.id} has no breadcrumbs spend`);
  }

  // Nothing is created after now (except a target that departs later, on request).
  const targetMsg = sc.flights.find((f) => f.label.startsWith('target'))?.row.message_id;
  for (const m of sc.messages) if (m.sent_at > N && m.id !== targetMsg) fail(`message ${m.id} is sent after now`);
  for (const f of sc.flights) if (f.flight.departsAt > N && !f.label.startsWith('target')) fail(`flight "${f.label}" departs after now`);
  for (const r of sc.reads) if (r.read_at > N) fail(`a read happens after now`);
  for (const s of sc.spends) if (s.at > N) fail(`a spend happens after now`);
  for (const e of sc.eggs) if (e.laid_at > N) fail(`an egg is laid after now`);

  // Flights: the pigeon exists and is home at departure, it is not hungry, and the app gives the same flight.
  for (const sf of sc.flights) {
    const f = sf.flight;
    if (f.kind === 'wild') continue;
    const p = pigeonById.get(f.pigeonId!);
    if (!p) fail(`flight "${sf.label}" uses a pigeon that does not exist`);
    if (new Date(p!.created_at).getTime() > f.departsAt) fail(`flight "${sf.label}" departs before ${p!.name} exists`);
    if (f.kind === 'delivery') {
      const before = flights.filter((x) => x.pigeonId === f.pigeonId && x.departsAt < f.departsAt);
      const st = derivePigeonStatusImpl(f.pigeonId!, before, f.departsAt);
      if (st !== 'home') fail(`"${sf.label}": ${p!.name} is ${st} at departure`);
      if (sf.row.from_user !== p!.owner_id) fail(`"${sf.label}": the sender does not own ${p!.name}`);
    }
    if (f.kind === 'return') {
      const parent = flights.find((x) => x.id === f.parentFlightId);
      if (!parent || parent.pigeonId !== f.pigeonId || f.departsAt < parent.arrivesAt) fail(`return "${sf.label}" departs before its delivery lands`);
      const read = sc.reads.find((r) => r.flight_id === parent!.id);
      const due = Math.min(read ? read.read_at : Infinity, parent!.arrivesAt + RETURN_WAIT_MS);
      if (f.departsAt !== round(due)) fail(`return "${sf.label}" departs at the wrong time`);
    }
    if (sf.spec) {
      const key = ctx.keyById.get(f.pigeonId!)!;
      const owner = userKey.get(p!.owner_id)!;
      if (sf.spec.kind === 'delivery') {
        const canMarry = ctx.loftAt(owner, f.departsAt).length >= MARRIAGE_MIN_PIGEONS;
        const again = buildDelivery({ ...sf.spec.spec, canMarry, jetLagged: ctx.jetLagged(key, f.departsAt) });
        if (again.arrivesAt !== f.arrivesAt || again.outcome !== f.outcome) fail(`delivery "${sf.label}" changes with the flags of the app (canMarry ${canMarry})`);
        if (isMarried(again)) fail(`delivery "${sf.label}" ends in a marriage`);
      } else {
        const again = buildReturn({ ...sf.spec.spec, jetLagged: ctx.jetLagged(key, f.departsAt) });
        if (again.arrivesAt !== f.arrivesAt) fail(`return "${sf.label}" changes with the jet lag of the app`);
      }
      if (sf.spec.spec.personality !== p!.personality) fail(`flight "${sf.label}" uses the wrong personality for ${p!.name}`);
    }
  }
  // Hunger: the hunger of the pigeon at each departure (from its feeds) is the hunger that the flight was built with.
  for (const sf of sc.flights) {
    const f = sf.flight;
    if (!sf.spec || !f.pigeonId) continue;
    const p = pigeonById.get(f.pigeonId)!;
    const fed = Math.max(new Date(p.created_at).getTime(), ...sc.feedLog.filter((x) => x.pigeon_id === p.id && x.at <= f.departsAt).map((x) => x.at));
    const assumed = sf.spec.spec.fedAt ?? f.departsAt - HOUR;
    if (Math.abs(hungry(f.departsAt, fed) - hungry(f.departsAt, assumed)) > 1e-9) fail(`"${sf.label}": ${p.name} has hunger ${hungry(f.departsAt, fed).toFixed(2)}, the flight has ${hungry(f.departsAt, assumed).toFixed(2)}`);
  }
  for (const p of sc.pigeons) {
    const last = Math.max(new Date(p.created_at).getTime(), ...sc.feedLog.filter((x) => x.pigeon_id === p.id).map((x) => x.at));
    if (p.fed_at !== last) fail(`${p.name}: fed_at is not its last feed`);
  }
  for (const u of DEMO_USERS) {
    const id = sc.userIds[u.key];
    const spends = sc.spends.filter((s) => s.user_id === id && s.kind === 'feed').map((s) => s.at).sort((a, b) => a - b);
    const mine = new Set(sc.pigeons.filter((p) => p.owner_id === id).map((p) => p.id));
    const log = sc.feedLog.filter((x) => mine.has(x.pigeon_id)).map((x) => x.at).sort((a, b) => a - b);
    if (spends.join() !== log.join()) fail(`the feed rows of ${u.username} do not match the feeds of the pigeons`);
  }
  // Seeds: the balance never goes below zero.
  for (const s of sc.spends) {
    const bal = seedBalanceAt(sc, s.user_id, s.at);
    if (bal < 0) fail(`${DEMO_USERS.find((u) => sc.userIds[u.key] === s.user_id)!.username} has ${bal} seeds after a ${s.kind} at now${((s.at - N) / HOUR).toFixed(1)}h`);
  }
  // Completeness: a delivery that landed at least RETURN_WAIT_MS before now has its return.
  for (const sf of sc.flights) {
    const f = sf.flight;
    if (f.kind !== 'delivery' || f.outcome !== 'delivered' || f.arrivesAt + RETURN_WAIT_MS > N) continue;
    if (!flights.some((x) => x.kind === 'return' && x.parentFlightId === f.id)) fail(`delivery "${sf.label}" has no return`);
  }
  // Groups have at most 4 members.
  for (const c of sc.conversations) if (sc.members.filter((m) => m.conversation_id === c.id).length > 4) fail(`conversation ${c.id} has more than 4 members`);
}
