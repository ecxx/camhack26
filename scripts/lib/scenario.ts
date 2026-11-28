// The demo scenario (TECH.md section 10): pure function, no database, no network.
// Builds every row with the real engine and the recorded fixtures, relative to a virtual "now".
//
// Rules of the layout:
//   - Every pigeon flies one flight at a time. The builder checks this and throws if two flights overlap.
//   - Flight length does not depend on the departure time (pigeons are fed, weather is re-based to the
//     departure), so the scripted flights are placed BACKWARD from the moment that must be exact.
//   - Ids are derived from (world, label), so a re-run makes the same ids and the same return seeds.
import {
  cyrb128,
  detectSwap,
  effectiveEnd,
  solveCatch,
  type Flight,
  type Personality,
} from '../../src/engine';
import {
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
import { DEMO_USERS, TOWNS, homeOf } from './demo';
import {
  HOUR,
  MIN,
  buildChaser,
  buildDelivery,
  buildReturn,
  durationMs,
  type DeliverySpec,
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

type Pg = Omit<PigeonRow, 'created_at'>;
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

export interface SeedFlight {
  label: string;
  flight: Flight;
  extra: FlightInsertExtra;
  row: FlightInsert;
}

export interface Scenario {
  world: string;
  now: number;
  userIds: Record<string, string>;
  pigeons: Pg[];
  conversations: Conv[];
  members: ConversationMemberRow[];
  messages: Msg[];
  flights: SeedFlight[];
  reads: FlightReadRow[];
  lures: LureSeed[];
  eggs: EggSeed[];
  swaps: FlightSwapRow[];
  /** Short facts for the summary (what was checked). */
  facts: string[];
  /** What the seed does not contain yet. */
  skipped: string[];
}

export interface ScenarioInput {
  world: string;
  now: number;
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

interface PigeonDef {
  key: string;
  owner: string;
  name: string;
  personality: Personality;
}

const PIGEONS: PigeonDef[] = [
  { key: 'cam-gordon', owner: 'cam', name: 'Gordon', personality: 'lazy' },
  { key: 'cam-dot', owner: 'cam', name: 'Dot', personality: 'loyal' },
  { key: 'cam-pavarotti', owner: 'cam', name: 'Pavarotti', personality: 'showoff' },
  { key: 'cam-biscuit', owner: 'cam', name: 'Biscuit', personality: 'chaotic' },
  { key: 'cam-brenda', owner: 'cam', name: 'Brenda', personality: 'loyal' },
  { key: 'edi-nessie', owner: 'edi', name: 'Nessie', personality: 'showoff' },
  { key: 'edi-haggis', owner: 'edi', name: 'Haggis', personality: 'loyal' },
  { key: 'edi-tunnock', owner: 'edi', name: 'Tunnock', personality: 'lazy' },
  { key: 'edi-irn', owner: 'edi', name: 'Irn', personality: 'chaotic' },
  { key: 'bri-clifton', owner: 'bri', name: 'Clifton', personality: 'lazy' },
  { key: 'bri-banksy', owner: 'bri', name: 'Banksy', personality: 'showoff' },
  { key: 'bri-brunel', owner: 'bri', name: 'Brunel', personality: 'chaotic' },
  { key: 'bri-wallace', owner: 'bri', name: 'Wallace', personality: 'loyal' },
  { key: 'nyc-liberty', owner: 'nyc', name: 'Liberty', personality: 'loyal' },
  { key: 'nyc-empire', owner: 'nyc', name: 'Empire', personality: 'showoff' },
  { key: 'nyc-hudson', owner: 'nyc', name: 'Hudson', personality: 'lazy' },
  { key: 'nyc-yankee', owner: 'nyc', name: 'Yankee', personality: 'chaotic' },
];

// Which pigeons the history may use, in order. The scripted pigeons are last: their scripted
// flights are placed first, so a clash throws.
const HISTORY_ORDER: Record<string, string[]> = {
  cam: ['cam-biscuit', 'cam-pavarotti', 'cam-dot', 'cam-gordon', 'cam-brenda'],
  edi: ['edi-tunnock', 'edi-irn', 'edi-haggis', 'edi-nessie'],
  bri: ['bri-wallace', 'bri-brunel', 'bri-banksy', 'bri-clifton'],
  nyc: ['nyc-liberty', 'nyc-empire', 'nyc-hudson', 'nyc-yankee'],
};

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

export function buildScenario(input: ScenarioInput): Scenario {
  const { world, now: N, rigged } = input;
  const id = (label: string) => detId(`${world}:${label}`);
  const uid = (u: string) => input.userIds[u];
  const userDef = (u: string) => DEMO_USERS.find((x) => x.username === u)!;
  const fixtureOf = (from: string, to: string) => {
    const key = [from, to].sort().join('+');
    return (
      { 'cam+edi': 'cambridge-edinburgh', 'bri+cam': 'cambridge-bristol', 'bri+edi': 'bristol-edinburgh', 'cam+nyc': 'new-york-cambridge' } as Record<string, string>
    )[key];
  };

  const out: Scenario = {
    world,
    now: N,
    userIds: input.userIds,
    pigeons: [],
    conversations: [],
    members: [],
    messages: [],
    flights: [],
    reads: [],
    lures: [],
    eggs: [],
    swaps: [],
    facts: [],
    skipped: [
      'seed_spend rows (the balance is derived from landed returns)',
    ],
  };

  // ---------------------------------------------------------------- pigeons and the busy check
  const pigeonDef = new Map(PIGEONS.map((p) => [p.key, p]));
  for (const p of PIGEONS) {
    out.pigeons.push({
      id: id(`pigeon:${p.key}`),
      owner_id: uid(p.owner),
      name: p.name,
      personality: p.personality,
      base_speed_kmh: 80,
      fed_at: round(N - HOUR),
      source: 'starter',
      parent_id: null,
      skin: null,
      egg_id: null,
      lure_id: null,
    });
  }
  const pigeonId = (key: string) => id(`pigeon:${key}`);
  const busy = new Map<string, { start: number; end: number; label: string }[]>();
  const isFree = (key: string, start: number, end: number) =>
    !(busy.get(key) ?? []).some((b) => start < b.end && b.start < end);
  const claim = (key: string, start: number, end: number, label: string) => {
    if (!isFree(key, start, end)) {
      const clash = busy.get(key)!.find((b) => start < b.end && b.start < end)!;
      throw new Error(`Pigeon ${key} is busy: "${label}" overlaps "${clash.label}"`);
    }
    (busy.get(key) ?? busy.set(key, []).get(key)!).push({ start, end, label });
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
      sender_tz: userDef(sender).tz,
      is_system: false,
    };
    out.messages.push(m);
    return m;
  };
  const addFlight = (label: string, flight: Flight, extra: FlightInsertExtra) => {
    const row = flightToInsert(flight, extra);
    out.flights.push({ label, flight, extra, row });
  };

  /** Build a delivery. Same seed for the same label every time. Retries a lost seed unless `allowLost`. */
  const deliveryWithRetry = (spec: Omit<DeliverySpec, 'seed'> & { seed: string }, allowLost = false): Flight => {
    for (let k = 0; k < 40; k++) {
      const f = buildDelivery({ ...spec, seed: k === 0 ? spec.seed : `${spec.seed}~${k}` });
      if (allowLost || f.outcome === 'delivered') return f;
    }
    throw new Error(`No delivered seed for ${spec.seed}`);
  };

  /**
   * One message that flies to each recipient, then its returns. Forward in time from `sentAt`.
   * `readAfterMin` null = nobody reads it, so the pigeon flies home after RETURN_WAIT_MS.
   */
  const sendHistory = (o: {
    label: string;
    conv: string;
    sender: string;
    body: string;
    sentAt: number;
    replyTo?: string | null;
    to: { user: string; readAfterMin: number | null; fixture?: string }[];
    mustLandBefore?: number;
  }) => {
    const sentAt = round(o.sentAt);
    const msg = addMsg(o.label, o.conv, o.sender, o.body, sentAt, o.replyTo ?? null);
    for (const r of o.to) {
      const fl = `${o.label}>${r.user}`;
      const fixture = r.fixture ?? fixtureOf(o.sender, r.user);
      let placed = false;
      for (const key of HISTORY_ORDER[o.sender]) {
        const p = pigeonDef.get(key)!;
        const d = deliveryWithRetry({
          id: id(`flight:${fl}`),
          seed: `demo:${fl}`,
          personality: p.personality,
          pigeonId: pigeonId(key),
          from: o.sender,
          to: r.user,
          chars: o.body.length,
          departsAt: sentAt,
          fixture,
        });
        const readAt = r.readAfterMin == null ? null : round(d.arrivesAt + r.readAfterMin * MIN);
        const retDeparts = readAt == null ? d.arrivesAt + RETURN_WAIT_MS : Math.min(readAt, d.arrivesAt + RETURN_WAIT_MS);
        const ret = buildReturn({
          id: id(`flight:${fl}:return`),
          parent: d,
          personality: p.personality,
          pigeonId: pigeonId(key),
          departsAt: round(retDeparts),
          fixture: fixture!,
        });
        if (!isFree(key, d.departsAt, ret.arrivesAt)) continue;
        if (ret.arrivesAt > (o.mustLandBefore ?? N)) {
          throw new Error(`History flight "${fl}" is not home before the demo starts. Move it earlier.`);
        }
        claim(key, d.departsAt, ret.arrivesAt, fl);
        const common = { conversationId: msg.conversation_id };
        addFlight(fl, d, { ...common, messageId: msg.id, fromUser: uid(o.sender), toUser: uid(r.user), createdBy: uid(o.sender) });
        addFlight(`${fl} return`, ret, { ...common, fromUser: uid(r.user), toUser: uid(o.sender), createdBy: uid(r.user) });
        if (readAt != null) out.reads.push({ flight_id: d.id, reader_id: uid(r.user), read_at: readAt });
        placed = true;
        break;
      }
      if (!placed) throw new Error(`No free ${o.sender} pigeon for "${fl}"`);
    }
    return msg;
  };

  // ================================================================ scripted flights (placed first)
  const cConv = addConv('cam-edi', 'cam', ['cam', 'edi'], null);
  const gConv = addConv('group', 'cam', ['cam', 'edi', 'bri'], 'Lake District weekend');
  const nConv = addConv('cam-nyc', 'cam', ['cam', 'nyc'], null);
  const lConv = addConv('bri-cam', 'bri', ['bri', 'cam'], null);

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
      const f = buildDelivery({ id: id(`flight:${name}`), seed, personality: p, pigeonId: pigeonId(key), from: 'edi', to: 'cam', chars: m.body.length, departsAt: dep });
      claim(key, f.departsAt, f.arrivesAt, name);
      addFlight(name, f, { conversationId: cConv, messageId: m.id, fromUser: uid('edi'), toUser: uid('cam'), createdBy: uid('edi') });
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
    const f = buildDelivery({ id: id('flight:target'), seed: ic.targetSeed, personality: ic.targetPersonality, pigeonId: pigeonId('cam-gordon'), from: 'cam', to: 'edi', chars: m.body.length, departsAt: dep });
    claim('cam-gordon', f.departsAt, f.arrivesAt, 'target');
    addFlight('target (cam>edi)', f, { conversationId: cConv, messageId: m.id, fromUser: uid('cam'), toUser: uid('edi'), createdBy: uid('cam') });
    // Rehearse the stage beat with the same code path as the rig: a chaser from Dot in the middle of the window.
    const mid = Math.round((ic.launchWindowMin[0] + ic.launchWindowMin[1]) / 2);
    const chaser = buildChaser(f, { id: 'preview', personality: 'loyal', departsAt: dep + mid * MIN, fixture: fixtureOf('cam', 'edi') });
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
    const fE = buildDelivery({ id: id('flight:g7>edi'), seed: gm.seed, personality: gm.personality, pigeonId: pigeonId('bri-clifton'), from: 'bri', to: 'edi', chars: m.body.length, departsAt: dep });
    claim('bri-clifton', fE.departsAt, fE.arrivesAt, 'g7>edi');
    addFlight('g7 greggs (bri>edi)', fE, { conversationId: gConv, messageId: m.id, fromUser: uid('bri'), toUser: uid('edi'), createdBy: uid('bri') });
    const fC = deliveryWithRetry({ id: id('flight:g7>cam'), seed: 'demo:g7>cam', personality: 'showoff', pigeonId: pigeonId('bri-banksy'), from: 'bri', to: 'cam', chars: m.body.length, departsAt: dep });
    claim('bri-banksy', fC.departsAt, fC.arrivesAt, 'g7>cam');
    addFlight('g7 (bri>cam)', fC, { conversationId: gConv, messageId: m.id, fromUser: uid('bri'), toUser: uid('cam'), createdBy: uid('bri') });
    const st = fE.timeline.findIndex((s) => s.event === 'greggs' && s.state === 'stalled' && s.durMs > 40 * MIN);
    out.facts.push(`mid-route Greggs: bri>edi is ${gm.nowIntoFlightMin} min into the flight, inside the stall (${gm.stall.startMin}-${(gm.stall.startMin + gm.stall.durationMin).toFixed(0)} min); stall segment ${st}`);
  }

  // --- (4) One lost flight (hawk): bri -> cam, the hawk takes it 45 virtual minutes after now.
  {
    const ls = rigged.lost;
    const dep = round(N + 45 * MIN - ls.lostAtMin * MIN);
    const m = addMsg('lost', lConv, 'bri', BODIES.lost, dep);
    const f = buildDelivery({ id: id('flight:lost'), seed: ls.seed, personality: ls.personality, pigeonId: pigeonId('bri-brunel'), from: 'bri', to: 'cam', chars: m.body.length, departsAt: dep });
    if (f.outcome !== 'lost') throw new Error('The rigged lost seed does not lose the flight');
    claim('bri-brunel', f.departsAt, f.arrivesAt, 'lost');
    addFlight('lost (bri>cam)', f, { conversationId: lConv, messageId: m.id, fromUser: uid('bri'), toUser: uid('cam'), createdBy: uid('bri') });
    out.facts.push(`lost flight: bri>cam is lost in ${((f.arrivesAt - N) / MIN).toFixed(0)} min (${f.timeline[f.timeline.length - 1].label})`);
  }

  // --- (5) Return that carries "Seen" and lands 3 minutes after now (cam's message to edi, read on arrival).
  {
    const body = 'Train tickets booked. Platform nine and three quarters.';
    const probeD = buildDelivery({ id: id('flight:seen'), seed: 'demo:seen', personality: 'chaotic', from: 'cam', to: 'edi', chars: body.length, departsAt: 0 });
    const probeR = buildReturn({ id: id('flight:seen:return'), parent: probeD, personality: 'chaotic', departsAt: 0, fixture: fixtureOf('cam', 'edi')! });
    const retDep = round(N + 3 * MIN - durationMs(probeR));
    const arrive = retDep - 25 * MIN;
    const dep = round(arrive - durationMs(probeD));
    const m = addMsg('seen', cConv, 'cam', body, dep);
    const d = buildDelivery({ id: id('flight:seen'), seed: 'demo:seen', personality: 'chaotic', pigeonId: pigeonId('cam-biscuit'), from: 'cam', to: 'edi', chars: body.length, departsAt: dep });
    const ret = buildReturn({ id: id('flight:seen:return'), parent: d, personality: 'chaotic', pigeonId: pigeonId('cam-biscuit'), departsAt: retDep, fixture: fixtureOf('cam', 'edi')! });
    if (d.outcome !== 'delivered' || d.arrivesAt > retDep) throw new Error('The "Seen" delivery is not ready before the return');
    if (Math.abs(ret.arrivesAt - (N + 3 * MIN)) > 2) throw new Error(`The "Seen" return lands off target: ${ret.arrivesAt - N}`);
    claim('cam-biscuit', d.departsAt, ret.arrivesAt, 'seen');
    addFlight('seen (cam>edi)', d, { conversationId: cConv, messageId: m.id, fromUser: uid('cam'), toUser: uid('edi'), createdBy: uid('cam') });
    addFlight('seen return (edi>cam)', ret, { conversationId: cConv, fromUser: uid('edi'), toUser: uid('cam'), createdBy: uid('edi') });
    out.reads.push({ flight_id: d.id, reader_id: uid('edi'), read_at: retDep });
    out.facts.push(`"Seen" return lands at now+${((ret.arrivesAt - N) / MIN).toFixed(1)} min, read_at ${((retDep - ret.departsAt) / MIN).toFixed(0)} min before it departs`);
  }

  // --- (6) Jet-lagged pigeon flying home from New York (cam's message to nyc, read on arrival).
  {
    const fx = fixtureOf('cam', 'nyc')!;
    const retDep = round(N - 30 * HOUR);
    const body = 'Landed yet? Brenda sends her regards.';
    const probeD = buildDelivery({ id: id('flight:nyc'), seed: 'demo:nyc', personality: 'loyal', from: 'cam', to: 'nyc', chars: body.length, departsAt: 0 });
    const arrive = retDep - 1 * HOUR;
    const dep = round(arrive - durationMs(probeD));
    const m = addMsg('nyc', nConv, 'cam', body, dep);
    const d = buildDelivery({ id: id('flight:nyc'), seed: 'demo:nyc', personality: 'loyal', pigeonId: pigeonId('cam-brenda'), from: 'cam', to: 'nyc', chars: m.body.length, departsAt: dep });
    const ret = buildReturn({ id: id('flight:nyc:return'), parent: d, personality: 'loyal', pigeonId: pigeonId('cam-brenda'), departsAt: retDep, fixture: fx, jetLagged: true });
    if (d.outcome !== 'delivered') throw new Error('The New York delivery is lost: change the seed');
    claim('cam-brenda', d.departsAt, ret.arrivesAt, 'nyc');
    addFlight('new york (cam>nyc)', d, { conversationId: nConv, messageId: m.id, fromUser: uid('cam'), toUser: uid('nyc'), createdBy: uid('cam') });
    addFlight('new york return JET-LAGGED (nyc>cam)', ret, { conversationId: nConv, fromUser: uid('nyc'), toUser: uid('cam'), createdBy: uid('nyc') });
    out.reads.push({ flight_id: d.id, reader_id: uid('nyc'), read_at: retDep });
    out.facts.push(`jet-lagged return from New York: in the air now, lands at now+${((ret.arrivesAt - N) / HOUR).toFixed(0)} h (speed x0.7)`);
  }

  // --- (7) A wild pigeon on its way to the loft of cam (a breadcrumb lure), and an egg that hatches soon.
  {
    // The lure id is the flight id: wildPersonality(lure id) then matches the engine pigeon of the flight.
    let wild: Flight | null = null;
    for (let k = 0; k < 40 && !wild; k++) {
      const wid = id(k === 0 ? 'flight:wild' : `flight:wild~${k}`);
      const f = buildWildFlight({ id: wid, ownerHome: homeOf('cam'), departsAt: round(N - 10 * MIN) });
      if (f.outcome === 'delivered' && f.arrivesAt > N + 10 * MIN) wild = f;
    }
    if (!wild) throw new Error('No wild flight seed lands after now');
    addFlight('wild pigeon (to cam)', wild, { conversationId: null, fromUser: null, toUser: uid('cam'), createdBy: uid('cam') });
    out.lures.push({ id: wild.id, user_id: uid('cam'), placed_at: wild.departsAt, flight_id: wild.id });
    out.facts.push(`wild pigeon: ${wild.distanceKm.toFixed(0)} km out, lands at the loft of cam at now+${((wild.arrivesAt - N) / MIN).toFixed(0)} min`);

    out.eggs.push({
      id: id('egg:cam-gordon:1'),
      owner_id: uid('cam'),
      parent_pigeon_id: pigeonId('cam-gordon'),
      milestone: 1,
      laid_at: round(N - 4 * HOUR + 10 * MIN),
      hatch_at: round(N + 10 * MIN),
    });
    out.facts.push('egg of Gordon (cam) hatches at now+10 min');
  }

  // --- (8) Scroll swap (TECH 8.9): bri -> edi and edi -> bri pass in mid-air 5 virtual minutes before now.
  {
    const sw = rigged.swap;
    const tag = input.swapTag ?? '';
    const dA = round(N - 5 * MIN - sw.swapAtMin * MIN);
    const dB = round(dA + sw.gapMin * MIN);
    const sConv = addConv('bri-edi', 'bri', ['bri', 'edi'], null);
    const mA = addMsg(`swapA${tag}`, sConv, 'bri', BODIES.swapA, dA);
    const mB = addMsg(`swapB${tag}`, sConv, 'edi', BODIES.swapB, dB);
    const fA = buildDelivery({ id: id(`flight:swapA${tag}`), seed: sw.a.seed, personality: sw.a.personality, pigeonId: pigeonId('bri-wallace'), from: 'bri', to: 'edi', chars: mA.body.length, departsAt: dA });
    const fB = buildDelivery({ id: id(`flight:swapB${tag}`), seed: sw.b.seed, personality: sw.b.personality, pigeonId: pigeonId('edi-irn'), from: 'edi', to: 'bri', chars: mB.body.length, departsAt: dB });
    if (fA.outcome !== 'delivered' || fB.outcome !== 'delivered') throw new Error('A rigged swap flight is lost: run npx tsx scripts/rig-seeds.ts');
    claim('bri-wallace', fA.departsAt, fA.arrivesAt, 'swapA');
    claim('edi-irn', fB.departsAt, fB.arrivesAt, 'swapB');
    addFlight(SWAP_LABELS[0], fA, { conversationId: sConv, messageId: mA.id, fromUser: uid('bri'), toUser: uid('edi'), createdBy: uid('bri') });
    addFlight(SWAP_LABELS[1], fB, { conversationId: sConv, messageId: mB.id, fromUser: uid('edi'), toUser: uid('bri'), createdBy: uid('edi') });
    // Same call as the app (detectSwap with the rigged seed). The row is stored and never computed again.
    const s = detectSwap(fA, fB, sw.swapSeed, [], TOWNS);
    if (!s) throw new Error('The rigged swap seed does not swap: run npx tsx scripts/rig-seeds.ts');
    out.swaps.push({ flight_a: s.flightA, flight_b: s.flightB, at: s.at, near_label: s.nearLabel });
    out.facts.push(
      `scroll swap: bri>edi and edi>bri passed ${s.distanceKm.toFixed(2)} km apart near ${s.nearLabel} at now-${((N - s.at) / MIN).toFixed(0)} min; ` +
        `they land at now+${((fA.arrivesAt - N) / MIN).toFixed(0)} and now+${((fB.arrivesAt - N) / MIN).toFixed(0)} min`,
    );
  }

  // ================================================================ history (forward from sentAt)
  // cam <-> edi 1:1
  const a = sendHistory({ label: 'a', conv: cConv, sender: 'edi', body: 'Pub on Saturday?', sentAt: N - 60 * HOUR, to: [{ user: 'cam', readAfterMin: 30 }] });
  sendHistory({ label: 'b', conv: cConv, sender: 'cam', body: 'Yes! Eight at the Eagle?', sentAt: N - 48 * HOUR, replyTo: a.id, to: [{ user: 'edi', readAfterMin: 45 }] });

  // 3-person group. Long messages first, short ones later, so the arrival order differs for each member.
  const g1 = sendHistory({
    label: 'g1',
    conv: gConv,
    sender: 'cam',
    body: 'Lake District weekend! I will bring the big tent and enough snacks for a small army. Pack waterproofs, because the forecast looks grim and the rain will find every hole.',
    sentAt: N - 132 * HOUR,
    to: [
      // The rainy recorded fixture: this copy arrives smudged.
      { user: 'edi', readAfterMin: 40, fixture: 'cambridge-edinburgh-rainy' },
      { user: 'bri', readAfterMin: 180 },
    ],
  });
  sendHistory({ label: 'g2', conv: gConv, sender: 'edi', body: 'Tent: I have one. It has a hole.', sentAt: N - 130 * HOUR, replyTo: g1.id, to: [{ user: 'cam', readAfterMin: 15 }, { user: 'bri', readAfterMin: null }] });
  const g3 = sendHistory({ label: 'g3', conv: gConv, sender: 'bri', body: 'Can someone bring a stove?', sentAt: N - 129 * HOUR, to: [{ user: 'cam', readAfterMin: 60 }, { user: 'edi', readAfterMin: 20 }] });
  const g4 = sendHistory({ label: 'g4', conv: gConv, sender: 'cam', body: 'I will bring the stove. Bri, can you bring a kettle?', sentAt: N - 126 * HOUR, replyTo: g3.id, to: [{ user: 'edi', readAfterMin: 90 }, { user: 'bri', readAfterMin: 25 }] });
  sendHistory({ label: 'g5', conv: gConv, sender: 'edi', body: 'Stove sorted then. Which day are we going?', sentAt: N - 124 * HOUR, replyTo: g4.id, to: [{ user: 'cam', readAfterMin: 10 }, { user: 'bri', readAfterMin: 70 }] });
  sendHistory({
    label: 'g6',
    conv: gConv,
    sender: 'bri',
    body: 'Saturday! I will set off at dawn and I will bring the kettle, a second kettle, and a small and very loud radio, so nobody gets any ideas about sleeping in.',
    sentAt: N - 123 * HOUR,
    to: [{ user: 'cam', readAfterMin: 35 }, { user: 'edi', readAfterMin: 200 }],
  });
  // g7 (in the air now) was placed above; it replies to g6.
  const g6 = out.messages.find((x) => x.id === id('msg:g6'))!;
  const g7 = out.messages.find((x) => x.id === id('msg:g7'))!;
  g7.reply_to = g6.id;

  // ================================================================ checks and facts
  const inGroup = (c: string) => out.messages.filter((m) => m.conversation_id === c && !m.is_system);
  const groupMsgs = inGroup(gConv).filter((m) => m.sent_at <= N - 100 * HOUR);
  let inversions = 0;
  for (const user of ['cam', 'edi', 'bri']) {
    const arr = groupMsgs
      .filter((m) => m.sender_id !== uid(user))
      .map((m) => ({ sent: m.sent_at, arrives: out.flights.find((f) => f.row.message_id === m.id && f.row.to_user === uid(user))!.flight.arrivesAt }));
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[i].sent < arr[j].sent && arr[i].arrives > arr[j].arrives) inversions++;
  }
  out.facts.push(`group: ${groupMsgs.length} messages already landed, ${inversions} pairs arrive out of send order (summed over 3 members)`);
  if (inversions < 1) throw new Error('The group has no out-of-order arrival');
  const rainy = out.flights.find((f) => f.label === 'g1>edi')!.flight;
  out.facts.push(`rainy copy g1>edi: rain ${rainy.rainMm.toFixed(2)} mm, damage ${rainy.damage.toFixed(3)} (needs >= 0.1)`);
  if (rainy.damage < 0.1) throw new Error('The rainy copy has damage below 0.1');

  // Pigeon status at now (derived with the real function) and the free pigeons.
  const flightsOf = (key: string) => out.flights.filter((f) => f.row.pigeon_id === pigeonId(key)).map((f) => f.flight);
  const status: Record<string, string> = {};
  for (const p of PIGEONS) status[p.key] = derivePigeonStatusImpl(pigeonId(p.key), flightsOf(p.key), N);
  const home = (u: string) => PIGEONS.filter((p) => p.owner === u && status[p.key] === 'home').map((p) => p.name);
  out.facts.push(`home pigeons at now: cam ${home('cam').join(', ')}; edi ${home('edi').join(', ')}; bri ${home('bri').join(', ')}; nyc ${home('nyc').join(', ')}`);
  if (home('cam').length < 2) throw new Error('cam needs 2 home pigeons for the stage beats');
  out.facts.push('status at now: ' + Object.entries(status).filter(([, s]) => s !== 'home').map(([k, s]) => `${pigeonDef.get(k)!.name}=${s}`).join(', '));

  // Every flight ends consistently.
  for (const f of out.flights) void effectiveEnd(f.flight, []);
  out.flights.sort((x, y) => x.row.departs_at - y.row.departs_at);
  out.messages.sort((x, y) => x.sent_at - y.sent_at);
  return out;
}
