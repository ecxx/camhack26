// CrossedWings interface contract between U1 (flights) and U2 (app).
// Spec: docs/INTERFACE.md. Source of truth for the schema: supabase/migrations/*.sql.
//
// Rules for this file:
// - Row types match the migrations exactly (snake_case). Engine types are re-used, never copied.
// - flightFromRow / flightToInsert and the small helpers are implemented here. Both sides use them.
// - Every function has an owner (U1 or U2). The owner writes the body.
//   The owner can move the code to an own file and re-export it here. The signature must not change
//   without a change of docs/INTERFACE.md.
// - Time: only src/clock now() / realNow(). Never Date.now() here (lint-enforced).

import type {
  Flight,
  FlightKind,
  FlightOutcome,
  LngLat,
  Personality,
  PigeonSpec,
  Segment,
  UpgradeKind,
} from '../engine';
import { normalizeUpgrades } from '../engine/upgrades';
import { stripEmoji } from '../engine/feed';
import type { ClockRow } from '../clock';
import { getTrackerImpl } from './tracker';
import {
  canInterceptImpl,
  carriedMessageIdImpl,
  derivePigeonStatusImpl,
  isPigeonJetLaggedImpl,
  planFlightImpl,
  planInterceptFlightImpl,
  planReturnFlightImpl,
  planWildFlightImpl,
  planSwapImpl,
} from './plan';

export type { ClockRow, UpgradeKind };

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export type ContractErrorCode =
  | 'offline' // no Supabase client (missing env vars)
  | 'not_signed_in'
  | 'forbidden' // RLS or a director check refused the call (Postgres 42501, or an empty RLS result)
  | 'invalid' // the input breaks a rule that the client can check
  | 'conflict' // unique violation that the function could not resolve
  | 'username_taken'
  | 'not_enough_pigeons'
  | 'network'; // any other Supabase or fetch error; the original error is in `cause`

export class ContractError extends Error {
  readonly code: ContractErrorCode;
  constructor(code: ContractErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ContractError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------------------------
// Row types (one per table in 0001_schema.sql). snake_case, exactly as PostgREST returns them.
// bigint columns arrive as JSON numbers (virtual ms are far below 2^53). real columns are float4.
// ---------------------------------------------------------------------------------------------

export interface UserRow {
  id: string;
  username: string;
  home_lat: number;
  home_lng: number;
  home_label: string;
  /** IANA name, for example 'Europe/London'. */
  tz: string;
  created_at: string;
}

export type PigeonSource = 'starter' | 'wild' | 'egg' | 'stray';

export interface PigeonRow {
  id: string;
  owner_id: string;
  name: string;
  personality: Personality;
  base_speed_kmh: number;
  /** Virtual ms. */
  fed_at: number;
  source: PigeonSource;
  parent_id: string | null;
  skin: string | null;
  egg_id: string | null;
  lure_id: string | null;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  title: string | null;
  is_group: boolean;
  created_by: string;
  created_at: string;
}

export interface ConversationMemberRow {
  conversation_id: string;
  user_id: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  reply_to: string | null;
  /** Virtual ms. */
  sent_at: number;
  sender_tz: string;
  is_system: boolean;
}

/** One row of public.flights. */
export interface FlightRow {
  id: string;
  kind: FlightKind;
  conversation_id: string | null;
  message_id: string | null;
  parent_flight_id: string | null;
  pigeon_id: string | null;
  from_user: string | null;
  to_user: string | null;
  created_by: string;
  origin_lat: number;
  origin_lng: number;
  dest_lat: number;
  dest_lng: number;
  /** jsonb: [[lng, lat], ...], at most about 150 points. */
  path: LngLat[];
  /** jsonb: engine Segment[] (camelCase keys inside the JSON). */
  timeline: Segment[];
  /** Virtual ms. */
  departs_at: number;
  /** Virtual ms. */
  arrives_at: number;
  outcome: FlightOutcome;
  payload_mult: number;
  rain_mm: number;
  damage: number;
  seed: string;
  distance_km: number;
  /** Intercept flights only. null = the target escaped. */
  caught_at: number | null;
  catch_km: number | null;
  /** text[]: upgrades of the pigeon at plan time (UpgradeKind values). '{}' = none. Migration 0010. */
  upgrades: string[];
  created_at: string;
}

/**
 * The part of a flight row that the public tracker (get_tracker) also returns.
 * get_tracker removes message_id, created_by and conversation_id. It keeps created_at.
 */
export type FlightCoreRow = Omit<FlightRow, 'message_id' | 'created_by' | 'conversation_id' | 'created_at'> &
  Partial<Pick<FlightRow, 'created_at'>>;

/** Insert shape for public.flights. created_by and created_at have DB defaults. */
export type FlightInsert = Omit<FlightRow, 'created_by' | 'created_at' | 'upgrades'> & {
  created_by?: string;
  /** Omitted when the flight has no upgrades (the column default is '{}'). */
  upgrades?: string[];
};

export interface FlightReadRow {
  flight_id: string;
  reader_id: string;
  /** Virtual ms. */
  read_at: number;
}

export interface FlightSwapRow {
  flight_a: string;
  flight_b: string;
  /** Virtual ms. */
  at: number;
  near_label: string;
}

export interface TypingPingRow {
  id: number;
  conversation_id: string;
  user_id: string;
  /** Virtual ms. */
  at: number;
}

export type SeedSpendKind = 'feed' | 'breadcrumbs' | 'upgrade';

export interface SeedSpendRow {
  id: number;
  user_id: string;
  kind: SeedSpendKind;
  amount: number;
  /** Virtual ms. */
  at: number;
  created_at: string;
}

/** One row of public.lures (breadcrumbs, TECH 8.6). id = the id of its wild flight. */
export interface LureRow {
  id: string;
  user_id: string;
  /** Virtual ms. Equal to the departs_at of the wild flight. */
  placed_at: number;
  flight_id: string;
}

/** One row of public.eggs (TECH 8.6). */
export interface EggRow {
  id: string;
  owner_id: string;
  parent_pigeon_id: string;
  /** Delivery count / 5. Unique for each parent. */
  milestone: number;
  /** Virtual ms. */
  laid_at: number;
  /** Virtual ms. laid_at + EGG_HATCH_MS. */
  hatch_at: number;
}

// ---------------------------------------------------------------------------------------------
// Flight mapping: DB row <-> engine Flight
// ---------------------------------------------------------------------------------------------

/** Columns of a flight that the engine Flight type does not hold. */
export interface FlightMeta {
  conversationId: string | null;
  messageId: string | null;
  fromUser: string | null;
  toUser: string | null;
  createdBy: string;
  /** origin_lat / origin_lng as [lng, lat]. */
  origin: LngLat;
  /** dest_lat / dest_lng as [lng, lat]. */
  dest: LngLat;
}

/** A flight with its meta columns. This is the unit that the data hooks return. */
export interface FlightRec {
  flight: Flight;
  meta: FlightMeta;
}

/** Extra input of flightToInsert: the columns that the engine Flight type does not hold. */
export interface FlightInsertExtra {
  conversationId?: string | null;
  messageId?: string | null;
  fromUser?: string | null;
  toUser?: string | null;
  /** Omit in the browser (the DB uses auth.uid()). Required for the seed script (service role). */
  createdBy?: string;
  /** Default: first point of flight.path. */
  origin?: LngLat;
  /** Default: last point of flight.path. */
  dest?: LngLat;
}

/** Virtual ms in bigint columns must be integers. now() is fractional at mult != 1. */
export const toVirtualMs = (ms: number): number => Math.round(ms);

/** Row -> engine Flight. Optional engine fields are omitted when the column is null. */
export function flightFromRow(row: FlightCoreRow): Flight {
  const f: Flight = {
    id: row.id,
    kind: row.kind,
    pigeonId: row.pigeon_id,
    seed: row.seed,
    path: row.path,
    // Flights from before the icon change have emoji in their labels. The UI shows icons instead.
    timeline: row.timeline.map((seg) => (seg.label ? { ...seg, label: stripEmoji(seg.label) } : seg)),
    departsAt: Number(row.departs_at),
    arrivesAt: Number(row.arrives_at),
    outcome: row.outcome,
    distanceKm: row.distance_km,
    payloadMult: row.payload_mult,
    rainMm: row.rain_mm,
    damage: row.damage,
  };
  if (row.caught_at != null) f.caughtAt = Number(row.caught_at);
  if (row.catch_km != null) f.catchKm = row.catch_km;
  if (row.parent_flight_id != null) f.parentFlightId = row.parent_flight_id;
  const upgrades = normalizeUpgrades(row.upgrades);
  if (upgrades.length) f.upgrades = upgrades;
  return f;
}

/** Row -> the columns that the engine Flight does not hold. Needs a full row (not a tracker row). */
export function flightMetaFromRow(row: FlightRow): FlightMeta {
  return {
    conversationId: row.conversation_id,
    messageId: row.message_id,
    fromUser: row.from_user,
    toUser: row.to_user,
    createdBy: row.created_by,
    origin: [row.origin_lng, row.origin_lat],
    dest: [row.dest_lng, row.dest_lat],
  };
}

export function flightRecFromRow(row: FlightRow): FlightRec {
  return { flight: flightFromRow(row), meta: flightMetaFromRow(row) };
}

/** Meta -> extra, so a row that was read can be inserted again (tests, seed script). */
export function insertExtraFromMeta(meta: FlightMeta): FlightInsertExtra {
  return { ...meta };
}

/**
 * Engine Flight (+ extra) -> insert row. Checks the rules of the DB check constraints first.
 * Rounds the bigint columns. Does not set created_by unless extra.createdBy is given.
 */
export function flightToInsert(flight: Flight, extra: FlightInsertExtra = {}): FlightInsert {
  const origin = extra.origin ?? flight.path[0];
  const dest = extra.dest ?? flight.path[flight.path.length - 1];
  if (!origin || !dest) throw new ContractError('invalid', 'flight.path is empty');
  if ((flight.kind === 'wild') !== (flight.pigeonId == null)) {
    throw new ContractError('invalid', 'pigeonId must be null for wild flights and set for all other kinds');
  }
  if (flight.kind !== 'intercept' && (flight.caughtAt != null || flight.catchKm != null)) {
    throw new ContractError('invalid', 'caughtAt and catchKm are for intercept flights only');
  }
  const departsAt = toVirtualMs(flight.departsAt);
  const arrivesAt = toVirtualMs(flight.arrivesAt);
  if (arrivesAt < departsAt) throw new ContractError('invalid', 'arrivesAt is before departsAt');

  const row: FlightInsert = {
    id: flight.id,
    kind: flight.kind,
    conversation_id: extra.conversationId ?? null,
    message_id: extra.messageId ?? null,
    parent_flight_id: flight.parentFlightId ?? null,
    pigeon_id: flight.pigeonId,
    from_user: extra.fromUser ?? null,
    to_user: extra.toUser ?? null,
    origin_lat: origin[1],
    origin_lng: origin[0],
    dest_lat: dest[1],
    dest_lng: dest[0],
    path: flight.path,
    timeline: flight.timeline,
    departs_at: departsAt,
    arrives_at: arrivesAt,
    outcome: flight.outcome,
    payload_mult: flight.payloadMult,
    rain_mm: flight.rainMm,
    damage: flight.damage,
    seed: flight.seed,
    distance_km: flight.distanceKm,
    caught_at: flight.caughtAt == null ? null : toVirtualMs(flight.caughtAt),
    catch_km: flight.catchKm ?? null,
  };
  if (extra.createdBy) row.created_by = extra.createdBy;
  if (flight.upgrades?.length) row.upgrades = normalizeUpgrades(flight.upgrades);
  return row;
}

/** Row -> engine PigeonSpec (input of buildFlight). */
export function pigeonSpecFromRow(row: PigeonRow): PigeonSpec {
  return {
    id: row.id,
    personality: row.personality,
    baseSpeedKmh: row.base_speed_kmh,
    fedAt: Number(row.fed_at),
  };
}

/** New uuid for a flight, message or pigeon id that the client creates. */
export const newId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Plain HTTP on a LAN address (a laptop hotspot) is not a secure context, so randomUUID is missing.
  // getRandomValues works everywhere: build an RFC 4122 version 4 UUID from it.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

// ---------------------------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------------------------

/** A group has at most 4 members including the creator (TECH 8.4). */
export const MAX_GROUP_MEMBERS = 4;
/** Each user starts with this many seeds (a constant in seed_balance, migration 0011). */
export const STARTING_SEEDS = 16;
/** Seed cost of one feed (TECH.md §8.6). */
export const FEED_COST_SEEDS = 2;
/** Seed cost of one breadcrumb lure (TECH.md §8.6). */
export const BREADCRUMB_COST_SEEDS = 10;
/** A pigeon lays an egg at each multiple of this many delivered deliveries (TECH 8.6). */
export const EGG_MILESTONE_DELIVERIES = 5;
/** An egg hatches this long (virtual ms) after it is laid (TECH 8.6). */
export const EGG_HATCH_MS = 4 * 3_600_000;
/**
 * A delivery can end in a marriage (event 'married') only when the loft of the sender has at least this
 * many pigeons that are not retired, so a loft never drops below 2 pigeons (TECH 7).
 */
export const MARRIAGE_MIN_PIGEONS = 3;
/** eggs.milestone of the egg that a married pigeon sends home. Not a delivery milestone (TECH 8.6). */
export const MARRIAGE_EGG_MILESTONE = 1000;
/** The recipient has this long (virtual ms) to read a message before the pigeon flies home (TECH 8.1). */
export const RETURN_WAIT_MS = 2 * 3_600_000;
/** An unsend is not possible in the last 60 virtual seconds before arrival (TECH 8.3). */
export const UNSEND_CUTOFF_MS = 60_000;
/** A typing ping is sent at most once in this many REAL ms (TECH 8.2). */
export const TYPING_PING_THROTTLE_MS = 20_000;
/** Typing pings travel at this speed (TECH 8.2). */
export const TYPING_PING_SPEED_KMH = 80;

// ---------------------------------------------------------------------------------------------
// Hook result shape (no React import: a hook is a plain function that returns this object)
// ---------------------------------------------------------------------------------------------

export interface Live<T> {
  data: T;
  /** true until the first fetch ends. */
  loading: boolean;
  error: ContractError | null;
  /** Fetch again now. Hooks also fetch again on every Realtime (re)subscribe. */
  refetch: () => Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Auth and profiles (owner U2) - TECH 9, 3
// ---------------------------------------------------------------------------------------------

export interface SessionState {
  /** auth.uid(), or null when signed out. */
  userId: string | null;
  /** The users row. null when signed out or when onboarding is not done. */
  profile: UserRow | null;
  loading: boolean;
  error: ContractError | null;
}

export interface OnboardingInput {
  /** 2 to 24 characters, unique. */
  username: string;
  homeLat: number;
  homeLng: number;
  homeLabel: string;
  /** IANA name. Default in the UI: Intl.DateTimeFormat().resolvedOptions().timeZone. */
  tz: string;
}

/** Minimum length of a password at sign-up. Must match "Minimum password length" in the Supabase dashboard (task S20). */
export const PASSWORD_MIN = 6;

/** Allowed characters of a username. The username is part of the auth email, so a space or a symbol breaks the sign-in. */
export const USERNAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface GeoPlace {
  label: string;
  lat: number;
  lng: number;
}

/** Current session and profile. Re-renders on sign-in and sign-out. */
export { useSession } from './auth';

/** Demo accounts (seed script) only. Resolves with the profile. */
export { signInWithPassword } from './auth';

/**
 * Login form: username and password. The email is `<username>@pigeonpost.test`.
 * Throws ContractError 'invalid' for an empty field and 'forbidden' for a wrong username or password.
 */
export { signInWithUsername } from './auth';

/**
 * Anonymous sign-up. Steps: signInAnonymously, insert users row, createStarterFlock.
 * Throws ContractError 'username_taken' on a unique violation of users.username.
 */
export { signUpAnonymous } from './auth';

/**
 * Sign-up with a username and a password. Steps: signUp (email `<username>@pigeonpost.test`), insert users row,
 * createStarterFlock. The new account can sign in again with signInWithUsername, on any device.
 * Throws ContractError 'invalid' (bad username, short password, weak password), 'username_taken', 'network'.
 */
export { signUpWithPassword } from './auth';

/**
 * True when the username is free (case-insensitive) and no auth user has its email. Works signed out
 * (RPC `username_available`). For the name step of the sign-up. Throws ContractError 'invalid', 'offline', 'network'.
 */
export { isUsernameAvailable } from './auth';

export { signOut } from './auth';

/** Geocode a place name for the home pin. Up to 5 results. Never throws on an empty result. */
export { geocodePlace } from './auth';

/** Users by id. Unknown ids are absent from the result. */
export { getUsers } from './auth';

export { useUsers } from './auth';

/** Find users whose username starts with the prefix (to start a chat). Up to 10 results. */
export { searchUsers } from './auth';

// ---------------------------------------------------------------------------------------------
// Pigeons (owner U2; derivePigeonStatus is owner U1) - TECH 2.4, 3, 8.6
// ---------------------------------------------------------------------------------------------

/** 'retired': the pigeon married on a delivery (event 'married') and does not come back. */
export type PigeonStatus = 'home' | 'outbound' | 'waiting' | 'returning' | 'incoming' | 'retired';

export interface PigeonWithStatus {
  pigeon: PigeonRow;
  status: PigeonStatus;
  /** The flight that decides the status. null when status is 'home'. */
  flightId: string | null;
}

/** Pigeons of an owner (default: me). Includes a pigeon of another owner only when ownerId is set. */
export { usePigeons } from './pigeons';

/** Pigeons by id, of any owner. Unknown ids are absent. For the map labels (task 3). */
export { getPigeons, usePigeonsByIds } from './pigeons';

/**
 * Insert the 2 starter pigeons of the signed-in user. Does nothing when the user has pigeons.
 * RLS allows at most 4 pigeons per owner. Returns the pigeons of the user.
 */
export { createStarterFlock } from './pigeons';

/** My pigeons with derived status. Uses usePigeons, useMyFlights and useNow. Re-renders when a flight ends. */
export { usePigeonStatuses } from './pigeons';

/**
 * Pure. Status of one pigeon at nowMs from ALL flights that use this pigeon (any state).
 * Rules: TECH 2.4. A pigeon that delivered, or was lost, and has no return flight is 'waiting'.
 */
export function derivePigeonStatus(_pigeonId: string, _flights: readonly Flight[], _nowMs: number): PigeonStatus {
  return derivePigeonStatusImpl(_pigeonId, _flights, _nowMs);
}

/** Set fed_at to now() on a pigeon that I own. Also inserts a seed_spend row of kind 'feed'. */
export { feedPigeon } from './seeds';

export { renamePigeon } from './pigeons';

// ---------------------------------------------------------------------------------------------
// Conversations (owner U2) - TECH 3, 8.4
// ---------------------------------------------------------------------------------------------

export interface ConversationSummary {
  conversation: ConversationRow;
  /** All members including me. */
  members: UserRow[];
  /** sent_at of the newest message that I can see, or null. */
  lastMessageAt: number | null;
}

export { useConversations } from './conversations';

export { useConversation } from './conversations';

/**
 * Return the 1:1 conversation with the other user, or create it. Creating = insert conversation,
 * then insert both member rows (only the creator can insert members).
 */
export { findOrCreateDirect } from './conversations';

/** Create a group. memberIds excludes me. 2 or 3 ids (MAX_GROUP_MEMBERS = 4 including me). */
export { createGroup } from './conversations';

// ---------------------------------------------------------------------------------------------
// Messages and receipts (owner U2) - TECH 2.2, 8.1, 8.4, 8.7
// ---------------------------------------------------------------------------------------------

export interface SendMessageInput {
  conversationId: string;
  /** 1 to 280 characters. */
  body: string;
  replyTo?: string | null;
  /** recipient user id -> id of one of MY pigeons with status 'home'. One entry for each other member. */
  pigeonByRecipient: Record<string, string>;
}

export interface SendMessageResult {
  message: MessageRow;
  /** One delivery flight for each other member, as read back from the DB. */
  flights: FlightRec[];
}

/**
 * Send = (1) insert the message (sent_at = round(now()), sender_tz = my tz),
 * (2) for each other member call planFlight (U1), (3) insert all flights in ONE call (createFlights).
 * Throws 'not_enough_pigeons' when pigeonByRecipient lacks a member. Throws 'invalid' for a body
 * outside 1..280 characters. If step 3 fails, the message row stays; the error carries the message id
 * in `cause` so the UI can retry with retryDeliveries.
 */
export { sendMessage } from './messages';

/** Retry step 2 and 3 of sendMessage for a message of mine that has no flights. */
export { retryDeliveries } from './messages';

export type ReceiptState =
  | 'in_flight' // the return flight has not landed: the sender must show nothing yet
  | 'seen' // the return landed and carries a receipt (read_at <= return.departsAt)
  | 'delivered' // the return landed without a receipt
  | 'lost' // the delivery was lost; the pigeon limped home
  | 'married' // the pigeon married on the way and retired (no return flight); known at the marriage time
  | 'intercepted'; // the delivery was caught by an interceptor

export interface Receipt {
  state: ReceiptState;
  /** From flight_reads. null when not read. */
  readAt: number | null;
  /** arrivesAt of the return flight, when known. */
  landedAt: number | null;
  /**
   * Set by useMessages only (deriveReceipt does not set it). The copy of the message that this
   * member got, when rain changed it and the return flight landed. Copy: "Your message arrived a
   * bit soggy" (TECH 8.8).
   */
  rain?: RainDamage | null;
}

/** Rain damage of one delivered copy (TECH 8.8). Computed again each time: never store `body`. */
export interface RainDamage {
  /** smudge(message.body, flight.damage, flight.seed). */
  body: string;
  /** flight.damage, 0..0.4. */
  damage: number;
  /** The first rain label of the timeline, e.g. "Heavy rain over Peterborough, message getting soggy". */
  label: string | null;
  /** The pigeon dropped part of the scroll on the way (event 'dropped'), so some of the damage is lost words. */
  dropped: boolean;
}

export interface ViewerMessage {
  message: MessageRow;
  direction: 'sent' | 'received';
  /** received: my delivery flight for this message. sent: null. */
  flight: FlightRec | null;
  /** received: flight.arrivesAt. sent: message.sent_at. The list is sorted by this key. */
  sortKey: number;
  /** true when message.reply_to is set and that message did not arrive for me yet (TECH 8.4). */
  replyPlaceholder: boolean;
  /** sent only: one receipt for each other member, keyed by user id. */
  receipts: Record<string, Receipt>;
  /**
   * The text to show. received: the rain-damaged copy (rain.body) or message.body. sent: message.body
   * (the per-member damaged copies are in receipts[member].rain). Render this, not message.body.
   */
  body: string;
  /** received only: the rain damage of my copy. null when the rain did not change the text. */
  rain: RainDamage | null;
  /**
   * received only: set when my delivery pigeon swapped scrolls before it landed (TECH 8.9). `body` is then
   * the carried message. `own` is true when the carried message is one that I sent. The swap place
   * (near_label) is never given to the recipient. Absent or null: no swap.
   */
  swap?: { at: number; own: boolean } | null;
}

/**
 * Messages of one conversation as the signed-in user sees them (TECH 2.2, 8.4):
 * - sent messages: always shown;
 * - received messages: only when their delivery flight landed (outcome 'delivered', now() >= arrivesAt)
 *   and no interceptor caught it (effectiveEnd);
 * - sorted by sortKey.
 * Fetches again when a flights INSERT arrives (the message row is not visible to the recipient
 * until the flight row exists, so a messages event alone is not enough).
 */
export { useMessages } from './messages';

/**
 * Live flight_swaps rows where flight_a or flight_b is in `flightIds` (RLS shows a row to the parties of
 * one of the two flights). Adds rows that Realtime inserts. `at` is a number (virtual ms).
 */
export { useSwaps } from './swaps';

/** Pure. Receipt of one delivery (TECH 8.1). returnFlight null = not created yet. */
export { deriveReceipt } from './derive';

/** Pure. The rain-damaged copy that a flight delivers, or null when dry (TECH 8.8). Never store it. */
export { rainDamage } from './derive';

/**
 * Compose ETA with the wind (TECH 8.7, task 10). useRouteWind fetches the weather one time for each
 * route. Pass its data as estimateEta({ tailKmh }) on each keystroke. routeTailKmh is the pure part.
 */
export { useRouteWind } from './compose';
export { routeTailKmh, estimateEta } from './derive';

/**
 * Recipient opened a delivery: insert flight_reads (read_at = round(now())).
 * On 23505 select the existing row and return it. Never keeps the local copy.
 */
export { markRead } from './receipts';

/**
 * Create the return flight of a parent flight, when it is due (TECH 8.1, 8.3). Returns null when it
 * is not due yet. Steps: read parent + flight_reads, plan with planReturnFlight (U1), insert, and on
 * 23505 select the winner by (parent_flight_id, 'return'). Always returns the DB row, never the local copy.
 */
export { ensureReturnFlight } from './receipts';

/**
 * Mount once at the app root. On load and on each timer (re-armed when the clock row changes) call
 * ensureReturnFlight for every visible delivery and intercept flight that is due and has no return.
 */
export { useReturnSweeper } from './receipts';

// ---------------------------------------------------------------------------------------------
// Flights: data (owner U2) - TECH 2.1, 3.1, 9
// ---------------------------------------------------------------------------------------------

/**
 * Insert one flight. On 23505 (unique (parent_flight_id, kind), or the same id) select the winner
 * by (parent_flight_id, kind) or by id and return it. Throws 'forbidden' on an RLS refusal.
 */
export { createFlight } from './flights';

/** Insert several flights in one request (all or none). Same 23505 rule as createFlight. */
export { createFlights } from './flights';

/**
 * Every flight that RLS lets me read: my flights as sender or recipient, and all flights of my
 * conversations (TECH 3.1). Live: Realtime INSERT on public.flights, plus refetch on every SUBSCRIBED.
 * The map and the pigeon status use this hook. Sorted by departsAt ascending.
 */
export { useMyFlights } from './flights';

/** Flights of one conversation (a filter over the same store as useMyFlights). */
export { useConversationFlights } from './flights';

export { useFlight } from './flights';

// ---------------------------------------------------------------------------------------------
// Flights: planning (owner U1). Pure engine + weather. They never touch the DB. - TECH 1, 7, 8.1, 8.3
// ---------------------------------------------------------------------------------------------

export interface PlanDeliveryInput {
  /** New uuid (newId()). Also the default RNG seed. */
  id: string;
  pigeon: PigeonSpec;
  origin: LngLat;
  dest: LngLat;
  /** Virtual ms, integer. Normally round(now()). */
  departsAt: number;
  /** Message length in characters (payload weight). */
  chars: number;
  /** Sender is jet lagged (TECH 8.10). Optional in milestone 1 and 2. */
  jetLagged?: boolean;
  /** The pigeon can marry and retire on this flight (see MARRIAGE_MIN_PIGEONS). Default false. */
  canMarry?: boolean;
  /** Upgrades of the pigeon (pigeonUpgrades). Stored on the flight. Default none. */
  upgrades?: UpgradeKind[];
}

/** Build a delivery flight: fetch weather (fixture fallback), call buildFlight. Never rejects on a weather error. */
export function planFlight(_input: PlanDeliveryInput): Promise<Flight> {
  return planFlightImpl(_input);
}

export interface PlanReturnInput {
  id: string;
  /** The flight that the pigeon flew (delivery) or chased (intercept). */
  parent: Flight;
  /** Same pigeon as the parent. fedAt is the current value. */
  pigeon: PigeonSpec;
  /** Virtual ms, integer. For a normal return: min(read_at, parent.arrivesAt + RETURN_WAIT_MS). */
  departsAt: number;
  /**
   * Where the return starts, in km along parent.path. Default: end of the parent path.
   * Use catchKm for a caught target, and the loss point for a lost delivery.
   */
  fromKm?: number;
  /** Limping home (lost or caught pigeon): speed x 0.5. */
  limping?: boolean;
  /** Pigeon is jet lagged at departsAt (TECH 8.10): speed x 0.7, double stall rate. Use isPigeonJetLagged. */
  jetLagged?: boolean;
  /** Upgrades: use parent.upgrades (never read pigeon_upgrades for a return). Default none. */
  upgrades?: UpgradeKind[];
}

/** Build a return flight: reverse the sliced parent path, parentFlightId = parent.id, seed from parent.id + 'return'. */
export function planReturnFlight(_input: PlanReturnInput): Promise<Flight> {
  return planReturnFlightImpl(_input);
}

export interface PlanInterceptInput {
  id: string;
  target: Flight;
  /** A home pigeon of the sender. */
  pigeon: PigeonSpec;
  /** Virtual ms, integer. Normally round(now()). */
  departsAt: number;
  /** Pigeon is jet lagged at departsAt (TECH 8.10). Use isPigeonJetLagged. */
  jetLagged?: boolean;
  /** Upgrades of the chasing pigeon (pigeonUpgrades). Default none. */
  upgrades?: UpgradeKind[];
}

/**
 * Build an intercept flight on the path of the target (speedMult 1.25). Run solveCatch once and set
 * caughtAt and catchKm on the result (undefined = the target escaped). parentFlightId = target.id.
 */
export function planInterceptFlight(_input: PlanInterceptInput): Promise<Flight> {
  return planInterceptFlightImpl(_input);
}

export interface PlanWildInput {
  /** New uuid. Use the same uuid as the lure id: the personality comes from it. */
  id: string;
  /** [lng, lat] of the loft of the owner. */
  ownerHome: LngLat;
  /** Virtual ms, integer. Normally round(now()). */
  departsAt: number;
}

/**
 * Build a wild flight (kind 'wild', pigeonId null) from a random point 20 to 80 km away to the loft.
 * U2 sets meta: toUser = me, fromUser null, conversationId null, createdBy = me (TECH 8.6).
 */
export function planWildFlight(_input: PlanWildInput): Promise<Flight> {
  return planWildFlightImpl(_input);
}

export { wildPersonality, hatchPersonality } from '../engine';

/**
 * Pure. true when an unsend is allowed for the flight at nowMs (TECH 8.3): not landed, not lost, no swap yet.
 * Time check only. It cannot see swaps: the caller must also check that `flight_swaps` has no row.
 */
export function canIntercept(_target: Flight, _nowMs: number): boolean {
  return canInterceptImpl(_target, _nowMs, UNSEND_CUTOFF_MS);
}

/**
 * Pure. true when the last delivery of the pigeon crossed at least 2 h of UTC offset (meta.fromUser to
 * meta.toUser, offsets taken at its arrival) and departsAt is before arrivesAt + 2 h x hours crossed (TECH 8.10).
 * `recs` is any list of flights. Only delivered `delivery` flights of this pigeon count. `tzByUser` maps a
 * user id to an IANA time zone. An unknown user means no jet lag.
 */
export function isPigeonJetLagged(
  _pigeonId: string,
  _recs: readonly FlightRec[],
  _tzByUser: Readonly<Record<string, string>>,
  _departsAt: number,
): boolean {
  return isPigeonJetLaggedImpl(_pigeonId, _recs, _tzByUser, _departsAt);
}

// ---------------------------------------------------------------------------------------------
// Scroll swaps (owner U1 for the planning, U2 for the DB steps) - TECH 8.9
// ---------------------------------------------------------------------------------------------

/**
 * Pure. Compare a new flight with the flights in the air of the same conversation. `others` must hold only
 * flights of kind delivery or intercept that have no flight_swaps row yet. `children` are the intercept
 * flights of all of them. Returns the flight_swaps row to insert (flight_a < flight_b), or null.
 * The decision is stored: never call it again for a pair that is inserted.
 */
export function planSwap(_newFlight: Flight, _others: readonly Flight[], _children: readonly Flight[]): FlightSwapRow | null {
  return planSwapImpl(_newFlight, _others, _children);
}

/**
 * Pure. The message that the flight `rec` delivers. If the swap happened before rec lands, it is the
 * message of `otherRec`. Otherwise it is the own message.
 */
export function carriedMessageId(
  _rec: Pick<FlightRow, 'message_id' | 'arrives_at'>,
  _swap: Pick<FlightSwapRow, 'at'> | null,
  _otherRec: Pick<FlightRow, 'message_id'>,
): string | null {
  return carriedMessageIdImpl(_rec, _swap, _otherRec);
}

// ---------------------------------------------------------------------------------------------
// Interception (owner U2 for the DB steps; planning is U1) - TECH 8.3
// ---------------------------------------------------------------------------------------------

export interface UnsendInput {
  /** The message to unsend (sent by me). */
  messageId: string;
  /** One entry for each recipient to chase: the delivery flight and one of my home pigeons. */
  targets: readonly { deliveryFlightId: string; pigeonId: string }[];
}

export interface UnsendResult {
  /** The system message "please ignore my last message". reply_to = messageId. */
  systemMessage: MessageRow;
  /** One intercept flight for each target. caughtAt is set when the chase worked. */
  intercepts: FlightRec[];
}

/**
 * Steps: check canIntercept for each target, insert ONE system message (is_system = true,
 * reply_to = messageId), call planInterceptFlight for each target, insert the intercept flights with
 * createFlights (message_id = system message, to_user = recipient, parent = target).
 * Throws 'invalid' when canIntercept is false or a target has a flight_swaps row, 'forbidden' on an RLS refusal.
 * After the flights, it calls storeSwaps for the new intercept flights (a swap error never fails the unsend).
 * A caught target gets its return flight later through ensureReturnFlight (the sweeper).
 */
export { unsendMessage } from './unsend';

// ---------------------------------------------------------------------------------------------
// Typing pings (owner U2) - TECH 8.2
// ---------------------------------------------------------------------------------------------

export interface TypingIndicator {
  userId: string;
  username: string;
  /** Virtual ms the ping was sent. */
  pingAt: number;
  /** pingAt + distance / TYPING_PING_SPEED_KMH. The ping is visible from this time. */
  visibleAt: number;
  /** now() - pingAt, for the text "was typing (Xh ago)". */
  agoMs: number;
}

/** Insert a typing_pings row (at = round(now())). Throttled to TYPING_PING_THROTTLE_MS real ms. A throttled call resolves and sends nothing. */
export { sendTypingPing } from './typing';

/**
 * The newest ping of another member that already "arrived" (TECH 8.2). data is null when there is none.
 * Visible until the next ping arrives, or for max(5 virtual minutes, 8 real seconds).
 */
export { useTypingIndicator } from './typing';

// ---------------------------------------------------------------------------------------------
// Breadcrumbs and eggs (owner U2) - TECH 8.6
// ---------------------------------------------------------------------------------------------

/** A lure joined with its wild flight. flight is null until the flight row is visible. */
export type { LureView, LureState, LureSweeperOptions } from './lures';

/**
 * Scatter breadcrumbs. Steps, in this order: one new uuid (flight id = lure id), spendSeeds('breadcrumbs',
 * BREADCRUMB_COST_SEEDS), planWildFlight, insert the wild flight, insert the lures row.
 * Throws 'invalid' when the balance is too low (nothing is inserted).
 */
export { scatterBreadcrumbs } from './lures';

/** My lures with their flights, newest first. */
export { useLures } from './lures';

/**
 * Mount once in the shell. Inserts the wild pigeon of each lure whose flight landed 'delivered'
 * (23505 = another tab did it). onArrived runs only in the tab that inserted it. onLost runs once
 * for a lure that is lost while the app is open. No seed refund.
 */
export { useLureSweeper } from './lures';

/** Pure. 'out' until the wild flight lands, then 'arrived' or 'lost'. */
export { lureState, wildPigeonName, wildPigeonInsert } from './lures';

/** My eggs, oldest hatch first. Live (Realtime INSERT on eggs). */
export { useEggs } from './eggs';

/**
 * Mount once in the shell. Lays an egg when a pigeon reaches a new multiple of EGG_MILESTONE_DELIVERIES
 * delivered deliveries, and hatches the chick at hatch_at. 23505 = success. onHatched runs only in the
 * tab that inserted the chick.
 */
export { useEggSweeper } from './eggs';

/** Pure parts of the egg rules. */
export { deliveryCounts, eggsToLay, eggInsert, chickName, chickInsert, unhatchedEggs } from './eggs';

// ---------------------------------------------------------------------------------------------
// Seeds (owner U2) - TECH 8.6
// ---------------------------------------------------------------------------------------------

/** RPC seed_balance(): derived, never a counter. */
export { getSeedBalance } from './seeds';

/** Live balance. Fetches again when a flights INSERT arrives and when a return flight lands. */
export { useSeedBalance } from './seeds';

/** Insert a seed_spend row (at = round(now())). Throws 'invalid' when the balance is too low. */
export { spendSeeds } from './seeds';

// ---------------------------------------------------------------------------------------------
// Public tracker (owner U1) - TECH 8.5
// ---------------------------------------------------------------------------------------------

export interface TrackerPayload {
  flight: Flight;
  children: Flight[];
  swap: { at: number; nearLabel: string } | null;
  fromLabel: string | null;
  toLabel: string | null;
  pigeon: { name: string; personality: Personality } | null;
  /** Clock row of world 'main', or null. */
  clock: ClockRow | null;
  /** Server real ms. */
  serverNow: number;
}

/** RPC get_tracker(p_flight_id). Works without sign-in. Returns null when the flight id is unknown. */
export function getTracker(flightId: string): Promise<TrackerPayload | null> {
  return getTrackerImpl(flightId);
}

// ---------------------------------------------------------------------------------------------
// Map and director (owner U1) - TECH 4, 2.3
// ---------------------------------------------------------------------------------------------

export interface MultiFlightMapProps {
  /** From useMyFlights(). */
  flights: readonly FlightRec[];
  /** From usePigeons / useUsers, for the labels. Missing entries are allowed. */
  pigeonsById?: ReadonlyMap<string, PigeonRow>;
  usersById?: ReadonlyMap<string, UserRow>;
  /** Highlight and follow this flight. */
  selectedFlightId?: string | null;
  onSelectFlight?: (flightId: string | null) => void;
  /** flight_swaps rows. The map shows an icon at the swap point. */
  swaps?: readonly FlightSwapRow[];
}
// The components themselves live in src/map (U1): MultiFlightMap and DirectorPanel.
// The clock API is in src/clock: now, realNow, useNow, useClock, startClockSync, setClockMult, resetClock.
