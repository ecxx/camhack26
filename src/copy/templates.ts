/**
 * Every user-facing string that depends on data is built here.
 *
 * Rule: a template may only use fields that the real app has
 * (TECH.md §2–3): user names and loft towns, pigeon name / personality / status,
 * flight kind / outcome / timeline event kinds, the nearest town (bundled town list),
 * times, distances, speeds, message bodies the viewer is allowed to read.
 * No pronouns for pigeons or people (the data has none): use the name, or "they".
 * Variants are picked by a seeded index (the flight seed), never by hand.
 */
import type { Personality } from '../engine';
import type { IconName } from '../ui/Icon';

export type { Personality };

const pick = <T,>(list: readonly T[], variant = 0): T => list[((variant % list.length) + list.length) % list.length];

// ---------------------------------------------------------------- flight events (the engine's timeline labels)

export type EventKind =
  | 'departed_loft'
  | 'departed_window'
  | 'passing'
  | 'distraction'
  | 'toddler'
  | 'turbine'
  | 'hawk'
  | 'rivals'
  | 'headwind'
  | 'rain'
  | 'nap'
  | 'scenic'
  | 'wrongturn'
  | 'ocean'
  | 'nearly_there'
  | 'nearly_home'
  | 'limping'
  | 'jetlag'
  | 'chase'
  | 'caught'
  | 'spoons'
  | 'tree'
  | 'max'
  | 'roundabout'
  | 'plane'
  | 'dropped'
  | 'married'
  | 'powerline';

export interface EventInput {
  kind: EventKind;
  /** Nearest town from the bundled town list. */
  town?: string;
  /** Seeded variant index (from the flight's RNG). */
  variant?: number;
  /** A person's name (window owner) or a pigeon's name (chase target). */
  who?: string;
}

/** Places a pigeon gets distracted by: [label phrase, map bubble]. */
const DISTRACTIONS = [
  ['a Greggs', 'Greggs'],
  ['a chippy', 'Chips'],
  ['a bin outside a Pret', 'Bin'],
  ['a garden-centre café', 'Scone'],
  ['a pub beer garden', 'Pub'],
  ['a bird table', 'Seeds'],
  ['a car boot sale', 'Bargains'],
] as const;
const SNACKS = ['a sausage roll', 'half a sandwich', 'a bag of crisps', 'some toast crusts'] as const;
const NAP_SPOTS = ['a lamppost', 'a ship’s mast', 'a church roof', 'a bus shelter'] as const;

export interface EventText {
  label: string;
  icon: IconName;
  /** 1–2 words for the map bubble (stalls only). */
  bubble?: string;
  /** Stalls only: completes "<pigeon> has stopped …", e.g. "at a Greggs in Peterborough". */
  why?: string;
}

export function eventText(e: EventInput): EventText {
  const at = e.town ? ` in ${e.town}` : '';
  const near = e.town ? ` near ${e.town}` : '';
  const over = e.town ? ` over ${e.town}` : '';
  switch (e.kind) {
    case 'departed_loft':
      return { label: e.town ? `Left the ${e.town} loft` : 'Left the loft', icon: 'send' };
    case 'departed_window':
      return { label: e.who ? `Left ${e.who}’s windowsill` : 'Left the windowsill', icon: 'window' };
    case 'passing':
      return { label: `Flapped past ${e.town ?? 'somewhere nice'}`, icon: 'pin' };
    case 'distraction': {
      const [place, bubble] = pick(DISTRACTIONS, e.variant);
      return { label: `Stopped at ${place}${at}`, icon: 'pastry', bubble, why: `at ${place}${at}` };
    }
    case 'toddler': {
      const snack = pick(SNACKS, e.variant);
      return { label: `A toddler${at} offered ${snack}`, icon: 'bread', bubble: 'Snack', why: `for ${snack} from a toddler${at}` };
    }
    case 'turbine':
      return { label: `Swerved round a wind turbine${near}`, icon: 'turbine', bubble: 'Whoa', why: `to dodge a wind turbine${near}` };
    case 'hawk':
      return { label: `Last seen${over}. There was a hawk.`, icon: 'hawk', bubble: 'Hawk!' };
    case 'rivals':
      return { label: `Raced some rival corporate pigeons${near} (and lost)`, icon: 'building', bubble: 'Rivals', why: `to race some rival corporate pigeons${near}` };
    case 'headwind':
      return { label: `Battling a headwind${over}`, icon: 'wind' };
    case 'rain':
      return { label: `Heavy rain${over}. The scroll is getting soggy.`, icon: 'rain', bubble: 'Soggy', why: `to shelter from the rain${over}` };
    case 'nap':
      return { label: `Napping on ${pick(NAP_SPOTS, e.variant)}${near}`, icon: e.variant === 1 ? 'anchor' : 'zzz', bubble: 'zzz', why: `for a nap on ${pick(NAP_SPOTS, e.variant)}${near}` };
    case 'scenic':
      return { label: `Took the scenic route${over}`, icon: 'mountain' };
    case 'wrongturn':
      return { label: `Took a wrong turn${near}`, icon: 'question', bubble: 'Oops', why: `after a wrong turn${near}` };
    case 'ocean':
      return { label: 'Over the Atlantic. Very wet down there.', icon: 'wave' };
    case 'nearly_there':
      return { label: 'Out for delivery, looking for the window', icon: 'envelope' };
    case 'nearly_home':
      return { label: 'Almost home. Put the kettle on.', icon: 'home' };
    case 'limping':
      return { label: 'Limping home, bravely', icon: 'bandage', bubble: 'Ow' };
    case 'jetlag':
      return { label: e.who ? `Left ${e.who}’s windowsill, very jet-lagged` : 'Very jet-lagged', icon: 'globe' };
    case 'chase':
      return { label: 'Chasing at full flap (×1.25)', icon: 'siren' };
    case 'caught':
      return { label: e.who ? `Caught ${e.who}` : 'Caught them', icon: 'target', bubble: 'Gotcha' };
    case 'spoons':
      return { label: `Stopped at a Wetherspoons beer garden${at}`, icon: 'sunglasses', bubble: 'Pint', why: `at a Wetherspoons beer garden${at}` };
    case 'tree':
      return { label: `Flew into a tree${near}. Shook it off.`, icon: 'bandage', bubble: 'Bonk', why: `after flying into a tree${near}` };
    case 'max':
      return { label: `Flew into Max${near}. Shook it off.`, icon: 'bandage', bubble: 'Sorry', why: `after flying into Max${near}` };
    case 'roundabout':
      return {
        label: `Took a wrong turn at a roundabout${at}. Practice for Swindon.`,
        icon: 'spiral',
        bubble: 'Dizzy',
        why: `to find the way off a roundabout${at}`,
      };
    case 'plane':
      return { label: `Hitched a ride on a 747${near}`, icon: 'send', bubble: 'Whoosh' };
    case 'dropped':
      return { label: `Dropped part of the scroll${near}. Some words are gone.`, icon: 'question', bubble: 'Oops', why: `to look for a bit of the scroll${near}` };
    case 'married':
      return { label: `Met someone special${near}. Married, retired, not coming back.`, icon: 'heart', bubble: 'Love' };
    case 'powerline':
      return {
        label: `Recharged on a power line${near}. Feeling zippy.`,
        icon: 'battery',
        bubble: 'Bzzt',
        why: `to recharge on a power line${near}`,
      };
  }
}

/** "stopped at a Greggs in Peterborough" → for mid-sentence use. */
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function windLine(kind: 'tail' | 'head' | 'cross' | 'calm', kmh: number, pct: number): string {
  if (kind === 'calm') return 'Barely a breeze';
  const name = kind === 'tail' ? 'Tailwind' : kind === 'head' ? 'Headwind' : 'Crosswind';
  return `${name} ${kmh} km/h, ${pct >= 0 ? '+' : '−'}${Math.abs(pct)}% speed`;
}

// ---------------------------------------------------------------- payload

export function weightOf(chars: number): { label: string; icon: IconName; tone: 'mint' | 'sky' | 'sun' | 'coral' } {
  if (chars <= 40) return { label: 'feather-light', icon: 'feather', tone: 'mint' };
  if (chars <= 120) return { label: 'easy carry', icon: 'envelope', tone: 'sky' };
  if (chars <= 220) return { label: 'hefty', icon: 'box', tone: 'sun' };
  return { label: 'a bit much', icon: 'weight', tone: 'coral' };
}

/** TECH §8.7: payload_mult = 1 − 0.35 × clamp((chars − 40) / 240, 0, 1). */
export const payloadMultOf = (chars: number) => 1 - 0.35 * Math.min(1, Math.max(0, (chars - 40) / 240));
/** The tracker has no message body, only the stored payload_mult. Turn it back into a weight label. */
export const weightFromMult = (mult: number) => weightOf(Math.round(40 + ((1 - mult) / 0.35) * 240));

// ---------------------------------------------------------------- pigeons

export interface PigeonNoteInput {
  name: string;
  personality: Personality;
  status: 'home' | 'outbound' | 'waiting' | 'returning' | 'limping' | 'retired';
  /** The person the pigeon is flying to, waiting at, or coming back from. */
  person?: string;
  /** Nearest town where a delivery was lost (or where the pigeon married). */
  lostOver?: string;
  jetlag?: boolean;
}

const HOME_BY_PERSONALITY: Record<Personality, (n: string) => string> = {
  lazy: (n) => `Asleep on the gutter. Best not wake ${n}.`,
  showoff: () => 'Preening in the window, in case anyone looks.',
  loyal: () => 'By the door, ready to go.',
  chaotic: () => 'Somewhere in the loft. Probably.',
  fussy: () => 'Checking the forecast. Again.',
  disorganised: (n) => `Looking for the door. ${n} has been here for years.`,
};
const OUT_BY_PERSONALITY: Record<Personality, string> = {
  lazy: ', in no particular hurry',
  showoff: ', showing off the whole way',
  loyal: ', no stops planned',
  chaotic: ', more or less',
  fussy: ', if the weather holds',
  disorganised: ', probably the right way',
};

export function pigeonNote(p: PigeonNoteInput): string {
  const who = p.person ?? 'a friend';
  switch (p.status) {
    case 'home':
      return HOME_BY_PERSONALITY[p.personality](p.name);
    case 'outbound':
      return `On the way to ${who}${OUT_BY_PERSONALITY[p.personality]}.`;
    case 'waiting':
      return `At ${who}’s window, waiting for them to read it.`;
    case 'returning':
      return p.jetlag ? `Coming back from ${who}. Jet-lagged, so taking it slowly.` : `Coming back from ${who}. No word yet on whether they read it.`;
    case 'limping':
      return `Had a run-in with a hawk${p.lostOver ? ` over ${p.lostOver}` : ''}. ${p.name} is fine. The message is not.`;
    case 'retired':
      return `Met someone special${p.lostOver ? ` near ${p.lostOver}` : ''} and retired. Sends love, and an egg.`;
  }
}

/** What the flight detail says the pigeon is carrying. Only the sender sees it. */
export function carryingText(c: { kind: 'delivery' | 'return' | 'intercept' | 'limping'; body?: string; person?: string; pigeon: string; target?: string; lostOver?: string }): string {
  switch (c.kind) {
    case 'delivery':
      return c.body ?? 'Your scroll';
    case 'return':
      return `News from ${c.person ?? 'your friend'}. You’ll find out what when ${c.pigeon} lands.`;
    case 'intercept':
      return `Orders to stop ${c.target ?? 'the other pigeon'}`;
    case 'limping':
      return `Nothing. The scroll was lost${c.lostOver ? ` over ${c.lostOver}` : ''}.`;
  }
}

export const inFlightLine = (pigeon: string, town: string | null) => (town ? `${pigeon} is flapping near ${town}` : `${pigeon} is somewhere up there`);

// ---------------------------------------------------------------- receipts and chat cards

export const seenNote = (person: string, readAt: string, learnedAt: string) => `${person} read it at ${readAt}. You found out at ${learnedAt}.`;
export const noNewsNote = (pigeon: string) => `${pigeon} isn’t back yet. No news is just no news.`;

export interface CardText {
  icon: IconName;
  text: string;
  sub: string;
  action?: string;
}

export const lostCard = (person: string, town: string, pigeon: string): CardText => ({
  icon: 'hawk',
  text: `Your message to ${person} was lost over ${town}.`,
  sub: `${pigeon} had a run-in with a hawk. ${pigeon} is fine, and on the way home.`,
  action: `Follow ${pigeon}`,
});

export const marriedCard = (person: string, town: string, pigeon: string): CardText => ({
  icon: 'heart',
  text: `Your message to ${person} was lost over ${town}.`,
  sub: `${pigeon} met someone special, got married and retired. An egg is on its way to your loft.`,
  action: 'See the loft',
});

export const jetlagReturnCard = (pigeon: string, fromTown: string, person: string, zones: number): CardText => ({
  icon: 'globe',
  text: `${pigeon} is on the way back from ${fromTown}.`,
  sub: `${zones} time zones, and ${pigeon} is feeling every one. You’ll know if ${person} read it when ${pigeon} lands.`,
  action: `Follow ${pigeon}`,
});

export const swapCard = (): CardText => ({
  icon: 'swap',
  text: 'Your own message came back.',
  sub: 'Looks like a pigeon swapped scrolls in the air. Awkward.',
});

export const typingLine = (person: string, ago: string) => ({ who: `${person} was typing…`, ago: `(${ago})` });

// ---------------------------------------------------------------- unsend / interception

export const unsendTargetLine = (gapKm: number, stall: EventText | null) => (stall?.why ? `${gapKm} km ahead · stopped ${stall.why}` : `${gapKm} km ahead`);
export const unsendFailLine = (people: string[]) => `If the chase fails, ${listOf(people)} ${people.length > 1 ? 'get' : 'gets'} your message and then “please ignore my last message”.`;
export const chaseStatus = (chaser: string, target: string) => `${chaser} is after ${target}. It ends when ${chaser} catches up, or when ${target} lands.`;
export const chaseToast = (chaser: string, target: string) => ({ title: 'The chase is on!', body: `${chaser} is after ${target}. Watch it on the map.` });

export function raceText(r: { chaser: string; target: string; gapKm: number; started: boolean; done: boolean; targetStall: EventText | null; people: string[] }) {
  if (r.done)
    return {
      title: r.targetStall?.why ? `Caught, ${r.targetStall.why}` : 'Caught',
      line: `${listOf(r.people)} will never know. Both pigeons are heading home.`,
    };
  if (!r.started) return { title: 'On your marks…', line: `${r.chaser} is about to set off after ${r.target}.` };
  return {
    title: 'They’re off',
    line: `${r.chaser} is ${r.gapKm} km behind ${r.target}. ${r.targetStall?.why ? `${r.target} has stopped ${r.targetStall.why}.` : `${r.target} has no idea.`}`,
  };
}

// ---------------------------------------------------------------- toasts

export const pigeonHomeToast = (pigeon: string, person: string, seen: boolean, readAgo?: string) => ({
  title: `${pigeon}’s back`,
  body: seen ? `With a “Seen” from ${person}${readAgo ? `. They read it ${readAgo}` : ''}.` : `${person} hadn’t read it yet.`,
});
export const letterLandedToast = (person: string, sentAgo: string) => ({ title: `A letter from ${person} just landed`, body: `${person} sent it ${sentAgo}.` });
export const tookOffToast = (pigeon: string, km: number) => ({ title: `${pigeon} took off`, body: `${km.toLocaleString('en-GB')} km to go. Fingers crossed.` });
export const eggHatchedToast = (parent: string, personalityLabel: string, likeParent = true) => ({
  title: 'The egg hatched! Mind the shell.',
  body: likeParent ? `Meet ${parent} Jr. ${personalityLabel}, like the parent.` : `Meet ${parent} Jr. ${personalityLabel}, which is news to the parent.`,
});
export const fedToast = (pigeon: string, cost: number) => ({ title: `${pigeon} ate the lot`, body: `−${cost} seeds. Full tummy, quicker wings.` });
export const breadcrumbsToast = () => ({ title: 'Crumbs are out', body: 'A wild pigeon might turn up in the next few hours.' });

// ---------------------------------------------------------------- loft

export const loftTitle = (userName: string) => `${userName}’s loft`;
export const eggLine = (parent: string, deliveries: number) => `${parent} laid it after ${deliveries} deliveries. Expect a chip off the old block.`;
export const marriageEggLine = (parent: string) => `${parent} sent it home from the honeymoon. A new pigeon for the loft.`;
export const ledgerLine = {
  homeFrom: (pigeon: string, town: string) => `${pigeon} got back from ${town}`,
  delivered: (pigeon: string, person: string) => `${pigeon} delivered to ${person}`,
  fed: (pigeon: string) => `Fed ${pigeon}`,
  breadcrumbs: () => 'Scattered breadcrumbs',
};

// ---------------------------------------------------------------- helpers

export function listOf(names: string[]): string {
  if (names.length <= 1) return names[0] ?? 'they';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------- breadcrumbs (wild pigeons)

export const lureLostLine = () => 'A hawk got there first. The crumbs went to waste.';
export const lureLostToast = () => ({ title: 'No pigeon came', body: 'A hawk got there first. The seeds are gone.' });
export const wildArrivedToast = (pigeon: string) => ({ title: `${pigeon} followed the crumbs`, body: 'A wild pigeon just moved into your loft.' });

// ---------------------------------------------------------------- sign-up (name and password)

export const signupCopy = {
  passwordTitle: 'Lock your loft',
  passwordIntro: (name: string) => `Pick a password, ${name}. Your pigeons only open the door for you.`,
  passwordPlaceholder: 'Password (shh)',
  passwordLabel: 'Password',
  passwordHint: (min: number) => `At least ${min} characters. You need it to find your loft again on another device.`,
  nameHint: (min: number, max: number) => `${min} to ${max} characters. Letters, digits, - and _ only. No feathers.`,
  nameChecking: 'Checking the loft register...',
  nameFree: (name: string) => `${name} is free. No other pigeon fancier has it.`,
  nameTaken: (name: string) => `${name} is taken. Another pigeon fancier got there first, so try another one.`,
  nameUnknown: 'We could not check the loft register. Carry on: we check again at the end.',
};

// ---------------------------------------------------------------- the 404 page

export const notFoundCopy = {
  title: 'Coo, this page flew off',
  body: 'No pigeon lives at this address. The link is wrong, or the page migrated south for the winter.',
  action: 'Back to your letters',
};

// ---------------------------------------------------------------- chat timestamps (jet lag)

export const stampCopy = {
  marker: '🕰️',
  localSuffix: 'your time',
  showLocal: "Tap to see the time on your own clock. The pigeon's body clock is still on another time zone.",
  showBodyClock: "Tap to see the pigeon's body clock again.",
};

// ---------------------------------------------------------------------------------------------
// Pigeon upgrades (task 21). All UI text of the upgrade shop, the badges and the drone reveal.
// ---------------------------------------------------------------------------------------------

export const upgradeCopy = {
  button: 'Upgrades',
  buttonAway: 'Upgrades (pigeon must be home)',
  sheetTitle: (pigeonName: string) => `Upgrades for ${pigeonName}`,
  sheetIntro: 'Permanent. Each pigeon can have each upgrade once. Seeds are not refunded, because the pigeon has already got used to them.',
  homeOnly: 'Wait for this pigeon to land. Nobody fits a battery to a moving target.',
  close: 'Close',
  owned: 'Fitted',
  buy: 'Buy',
  buying: 'Fitting…',
  balance: (n: number) => `${n} seeds in the jar`,
  tooPoor: 'Not enough seeds yet.',
  battery: {
    name: 'Battery pack',
    description:
      'Adds power lines to the route. Over land, a pigeon can stop at one for a short recharge, then fly 10% faster. The bonus stops at +30%.',
    badge: 'Battery pack',
  },
  drone: {
    name: 'Government drone',
    description: 'Three times the speed. Hawks, Greggs, toddlers and roundabouts are not a factor. Rain, hunger, jet lag and long letters do not slow it down. It is not a bird.',
    badge: 'Government drone',
    classifiedName: 'CLASSIFIED',
    bars: '███████████',
    barsShort: '███',
    classifiedLine: 'Purchase is final. Questions are not.',
    cannotAfford: 'You cannot afford whatever this is.',
    unknownBadge: '???',
    unknownTitle: 'Something is fitted. Nobody will say what.',
    unknownNote: 'It will become clear on the next flight.',
    buyClassified: 'Buy it anyway',
  },
  buyError: (code: string) => {
    switch (code) {
      case 'invalid':
        return 'Not enough seeds. Wait for a pigeon to bring some home.';
      case 'conflict':
        return 'This pigeon already has that one.';
      case 'forbidden':
        return 'That pigeon is not yours to upgrade.';
      default:
        return 'The workshop is closed. Try again in a moment.';
    }
  },
} as const;

export const droneRevealCopy = {
  title: 'Classified document',
  stamp: 'TOP SECRET',
  redacted: 'REDACTED',
  line1: 'FIRMWARE UPDATE 4.2 COMPLETE. GOVERNMENT DRONE ACTIVE.',
  line2: "Birds aren't real.",
  close: 'Understood',
  closeLabel: 'Close the document',
} as const;

// The parcel tracker of a flight with the government drone: a classified version of the same page.
// ---------------------------------------------------------------------------------------------

export const classifiedTrackerCopy = {
  brand: 'CrossedWings',
  brandTail: 'Express',
  tagline: 'Parcel tracking · need-to-know basis',
  stamp: 'TOP SECRET',
  numberLabel: 'Tracking number (classified)',
  headline: {
    waiting: 'Awaiting clearance',
    flying: 'In transit. Do not look up.',
    stalled: 'Holding pattern. Routine.',
    detour: 'Rerouted for reasons',
    delivered: 'Delivered. This never happened.',
    lost: 'Lost. Nothing was lost.',
    intercepted: 'Intercepted by persons unknown',
  },
  etaLabel: 'Est. arrival',
  etaNote: '(no hawk would dare)',
  distanceLabel: 'Distance to target',
  courierLabel: 'Operative',
  courierName: (name: string | null) => (name ? `Agent ${name.slice(0, 1).toUpperCase()}.` : 'Agent ?'),
  clearance: 'Clearance level',
  toGo: (dur: string) => `T-minus ${dur}. Nothing will go wrong.`,
  contents: 'Contents:',
  contentsTail: 'Sealed by order.',
  mapShow: 'Request satellite feed',
  mapHide: 'End the satellite feed',
  mapLoading: 'Establishing a secure link...',
  mapFailed: 'The satellite is busy elsewhere.',
  logTitle: 'Flight log (redacted)',
  logEmpty: 'Not collected yet. The drone is charging.',
  collected: 'Package acquired from',
  collectedNoFrom: 'Package acquired',
  departed: 'Lift-off authorised',
  passing: 'Sighted over',
  outForDelivery: 'Approaching target. Window located.',
  delivered: 'Package delivered. This never happened.',
  qrTitle: 'Burn after scanning',
  smallPrintTitle: 'The small print',
  smallPrint: 'CrossedWings Express has no drone programme. The object above your house is a large pigeon. Please stop looking up.',
} as const;
