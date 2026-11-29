import {
  bearingDeg,
  decimate,
  greatCirclePath,
  indexPath,
  nearestTown,
  placeLabel,
  positionAtKm,
  type ScenicWaypoint,
  scenicRoute,
} from './geo';
import { payloadMult } from './payload';
import { HOUR_MS, PERSONALITIES, hungerSpeedMult } from './personality';
import { makeRng, type Rng } from './rng';
import { combineUpgrades, normalizeUpgrades, POWERLINE_BOOST, POWERLINE_MAX_BOOST, POWERLINE_P, type UpgradeKind } from './upgrades';
import type { EventKind, Flight, FlightKind, LngLat, PigeonSpec, Segment, Town, WeatherPoint } from './types';
import { weatherAt, weatherTimeMs } from './weather';
import { MAX_GROUND_KMH, windEffect } from './wind';

export interface BuildInput {
  id: string;
  kind: FlightKind;
  /** RNG seed; defaults to the flight id. */
  seed?: string;
  pigeon: PigeonSpec;
  origin: LngLat;
  dest: LngLat;
  /** Supply for returns / interceptors (reuse or slice another flight's path). Otherwise built here. */
  path?: LngLat[];
  /** Virtual ms. */
  departsAt: number;
  /** Message length, for the payload multiplier. */
  chars?: number;
  weather?: WeatherPoint[];
  /** REAL ms that corresponds to departure (see weatherTimeMs). Defaults to departsAt. */
  weatherBaseMs?: number;
  towns?: readonly Town[];
  /** Extra airspeed multiplier: interceptor urgency 1.25, limping home 0.5, ... */
  speedMult?: number;
  /** Groggy: x0.7 speed, doubled stall rate. */
  jetLagged?: boolean;
  /** Flight-level tuning of all event probabilities (there is no global loss cap). */
  eventMult?: number;
  /**
   * The pigeon can meet someone, marry and retire (the flight ends with outcome 'lost' and event 'married').
   * Only for deliveries from a loft with at least MARRIAGE_MIN_PIGEONS pigeons. Default false.
   */
  canMarry?: boolean;
  parentFlightId?: string | null;
  bucketKm?: number;
  /** Upgrades of the pigeon at plan time (HANDOFF-U1 3.5). Copied, sorted, into the flight. */
  upgrades?: readonly UpgradeKind[];
}

const BASE_AIRSPEED = 80;
const MIN = 60_000;

/**
 * Per-bucket base probabilities (TECH.md section 7). The totals are fixed, so more kinds of event do not
 * mean more events: the stall group (x stallMult) sums to 0.10 and the other events sum to 0.08.
 * `married` + the hawk loss (0.0002 + 0.015 x 0.04) keep the loss rate of the old hawk table (0.02 x 0.04).
 */
export const EVENT_P = {
  // stall group: 0.10
  greggs: 0.045,
  bread: 0.03,
  spoons: 0.025,
  // other events: 0.08
  turbine: 0.015,
  hawk: 0.015,
  rival: 0.02,
  // tree and max share one roll (see the loop): together they are the old 1% tree.
  tree: 0.005,
  max: 0.005,
  roundabout: 0.01,
  plane: 0.005,
  dropped: 0.0048,
  married: 0.0002,
} as const;
const P = EVENT_P;
// Fraction of hawk events that lose the pigeon (TECH 7). Measured loss rates are in events.test.ts.
const HAWK_LOSS = 0.04;
/** Cruising speed of a 747, for the hitchhike hop. */
const PLANE_KMH = 800;

/** True when the flight ended because the pigeon married and retired (event 'married'). */
export function isMarried(f: Pick<Flight, 'outcome' | 'timeline'>): boolean {
  if (f.outcome !== 'lost' || !f.timeline?.length) return false;
  return f.timeline[f.timeline.length - 1].event === 'married';
}

/**
 * 1 to 3 waypoints, evenly spaced along the track, each offset up to 25% of the distance.
 * All draws are unconditional, so the stream position does not depend on the scenic roll.
 */
export function drawScenicWaypoints(rng: Rng): ScenicWaypoint[] {
  const n = rng.int(1, 3);
  const wps: ScenicWaypoint[] = [];
  for (let i = 0; i < n; i++) {
    wps.push({ t: (i + 1) / (n + 1), frac: rng.range(0.05, 0.25), side: rng.chance(0.5) ? 1 : -1 });
  }
  return wps;
}

/** The inputs of buildFlight that decide the still-air speed. */
export type AirspeedInput = Pick<BuildInput, 'kind' | 'pigeon' | 'departsAt' | 'chars' | 'speedMult' | 'jetLagged' | 'upgrades'>;

/**
 * Pure. The still-air speed (km/h) of a flight at departure: base x payload x personality x hunger x
 * upgrades x jet lag x speedMult (x the return factor). No wind, no events, no ground speed cap.
 * buildFlight uses it, so a preview (for example the Unsend sheet) shows the speed that the flight gets.
 */
export function airspeedKmh(input: AirspeedInput): number {
  const mods = PERSONALITIES[input.pigeon.personality];
  const up = combineUpgrades(normalizeUpgrades(input.upgrades));
  const pMult = up.ignorePayload ? 1 : payloadMult(input.chars ?? 0);
  const jetLagged = !!input.jetLagged && !up.ignoreJetLag;
  return (
    (input.pigeon.baseSpeedKmh || BASE_AIRSPEED) *
    pMult *
    mods.speed *
    (up.ignoreHunger ? 1 : hungerSpeedMult(input.departsAt, input.pigeon.fedAt)) *
    up.speed *
    (jetLagged ? 0.7 : 1) *
    (input.speedMult ?? 1) *
    (input.kind === 'return' ? mods.returnSpeed : 1)
  );
}

export function buildFlight(input: BuildInput): Flight {
  const seed = input.seed ?? input.id;
  const mods = PERSONALITIES[input.pigeon.personality];
  const upgrades = normalizeUpgrades(input.upgrades);
  const up = combineUpgrades(upgrades);
  const towns = input.towns ?? [];
  const bucketKm = input.bucketKm ?? 15;
  const weather = input.weather ?? [];
  const baseMs = input.weatherBaseMs ?? input.departsAt;
  const where = (p: LngLat) => (towns.length ? ` ${placeLabel(towns, p)}` : '');
  const townOf = (p: LngLat) => (towns.length ? (nearestTown(towns, p)?.town.name ?? null) : null);
  const inTown = (p: LngLat) => {
    const t = townOf(p);
    return t ? ` in ${t}` : '';
  };
  const nearTown = (p: LngLat) => {
    const t = townOf(p);
    return t ? ` near ${t}` : '';
  };

  // --- path (scenic roll uses its own stream so a weather fallback never shifts it) ---
  const rngScenic = makeRng(seed, 'scenic');
  const scenic = rngScenic.chance(mods.scenicProb);
  const wps = drawScenicWaypoints(rngScenic);
  const path =
    input.path ??
    decimate(
      scenic && input.kind !== 'return'
        ? scenicRoute(input.origin, input.dest, wps)
        : greatCirclePath(input.origin, input.dest),
    );
  const idx = indexPath(path);
  const totalKm = idx.totalKm;

  // --- airspeed ---
  const pMult = up.ignorePayload ? 1 : payloadMult(input.chars ?? 0);
  const jetLagged = !!input.jetLagged && !up.ignoreJetLag;
  const airBase = airspeedKmh(input);

  // A faster upgrade raises the ground speed cap by the same factor, so the cap does not eat the buff.
  const maxGround = MAX_GROUND_KMH * Math.max(up.speed, 1);
  const evMult = mods.eventMult * (input.eventMult ?? 1) * up.eventMult;
  const stallMult = mods.stallMult * (jetLagged ? 2 : 1);
  const rng = makeRng(seed, 'events');
  // Own stream, so a wrong turn never shifts the rolls of the other events.
  const rngTurn = makeRng(seed, 'wrongturn');
  // The newer events have their own stream, so they never shift the draws of the first five (see the rig).
  const rngMore = makeRng(seed, 'events-more');
  // Upgrade events have their own stream too. It is only drawn from when an upgrade needs it.
  const rngUp = makeRng(seed, 'upgrades');

  const timeline: Segment[] = [];
  let km = 0;
  let elapsedMs = 0;
  let postSpeed = 1;
  let batteryBoost = 1;
  let rainMm = 0;
  let droppedDamage = 0;
  let stormCooldownKm = 0;
  let prevRainy = false;
  let pendingLabel: { label: string; event: EventKind } | null = null;
  let lost = false;

  const addStall = (state: 'stalled' | 'detour', durMs: number, label: string, event: EventKind) => {
    const durMsR = Math.max(1, Math.round(durMs));
    timeline.push({ durMs: durMsR, kmPerMs: 0, state, startKm: km, label, event });
    elapsedMs += durMsR;
  };

  while (km < totalKm - 1e-9 && !lost) {
    const len = Math.min(bucketKm, totalKm - km);
    const scale = len / bucketKm;
    const mid = positionAtKm(idx, km + len / 2);
    const midPt: LngLat = [mid.lng, mid.lat];
    const bucketStartElapsed = elapsedMs;
    const wxRaw = weatherAt(weather, midPt, weatherTimeMs(baseMs, elapsedMs));
    // Weatherproof (drone): the rain is not there for this pigeon. The wind still counts.
    const wx = up.weatherproof ? { ...wxRaw, precipMm: 0 } : wxRaw;
    const overLand = !towns.length || nearestTown(towns, midPt) != null;

    // Fixed draw order per bucket so stream position never depends on outcomes of earlier rolls.
    const u = { greggs: rng.next(), bread: rng.next(), turbine: rng.next(), hawk: rng.next(), rival: rng.next() };
    const turn = { roll: rngTurn.next(), km: rngTurn.range(10, 30) };
    const v = {
      spoons: rngMore.next(),
      tree: rngMore.next(),
      roundabout: rngMore.next(),
      plane: rngMore.next(),
      dropped: rngMore.next(),
      married: rngMore.next(),
    };
    // Battery pack: two draws in every bucket (also over the sea), so the stream never depends on the path.
    const pl = up.powerLines ? { roll: rngUp.next(), min: rngUp.range(5, 10) } : null;

    // ground speed for this bucket (needed for time-only detour penalties)
    const rainy = wx.precipMm >= 2;
    const air = airBase * postSpeed * batteryBoost * (rainy ? mods.rainSpeed : 1);
    const wind = windEffect(air, wx.windKmh, wx.windDirFrom, mid.bearing, maxGround);
    const groundKmh = wind.groundKmh;
    let hop = false;

    if (overLand) {
      if (u.greggs < P.greggs * stallMult * evMult * up.greggsMult * scale) {
        addStall('stalled', rng.range(20, 90) * MIN, `\u{1F950} Distracted by a Greggs${where(midPt)}`, 'greggs');
      }
      if (u.bread < P.bread * stallMult * evMult * up.breadMult * scale) {
        addStall('stalled', rng.range(10, 30) * MIN, `\u{1F35E} Toddler with bread${where(midPt)}`, 'bread');
        postSpeed *= 0.97;
      }
      if (v.spoons < P.spoons * stallMult * evMult * scale) {
        addStall('stalled', rngMore.range(30, 120) * MIN, `Stopped at a Wetherspoons beer garden${inTown(midPt)}`, 'spoons');
      }
      if (u.turbine < P.turbine * evMult * scale) {
        addStall('detour', (5 / groundKmh) * HOUR_MS, `\u{1F32C}️ Dodged a wind turbine, +5 km${where(midPt)}`, 'turbine');
      }
      // One roll for tree and max, so max adds no draw and never shifts the events-more stream.
      if (v.tree < (P.tree + P.max) * evMult * scale) {
        const max = v.tree >= P.tree * evMult * scale;
        const what = max ? 'Max' : 'a tree';
        addStall('stalled', rngMore.range(5, 15) * MIN, `Flew into ${what}${nearTown(midPt)}. Shook it off.`, max ? 'max' : 'tree');
      }
      if (v.roundabout < P.roundabout * evMult * scale) {
        // The label never says "lost": that word means a lost flight in the feed and the tracker.
        const extra = rngMore.range(8, 25);
        const laps = rngMore.int(3, 9);
        const town = townOf(midPt);
        const label =
          town === 'Swindon'
            ? `Went round the Magic Roundabout in Swindon ${laps} times, +${Math.round(extra)} km. Nobody knows the way out.`
            : `Took a wrong turn at a roundabout${inTown(midPt)}. Went round ${laps} times, +${Math.round(extra)} km. Practice for Swindon.`;
        addStall('detour', (extra / groundKmh) * HOUR_MS, label, 'roundabout');
      }
      if (u.rival < P.rival * mods.rivalMult * evMult * scale) {
        if (rng.chance(0.5)) {
          addStall('stalled', rng.range(5, 20) * MIN, `\u{1F3E2} Raced corporate pigeons and lost${where(midPt)}`, 'rival');
        } else {
          postSpeed *= 1.05;
          pendingLabel = { label: `\u{1F3E2} Beat corporate pigeons, +5% speed${where(midPt)}`, event: 'rival' };
        }
      }
      // Only a delivery carries a message that can lose words.
      if (v.dropped < P.dropped * evMult * scale && input.kind === 'delivery') {
        droppedDamage += rngMore.range(0.1, 0.25);
        addStall('stalled', rngMore.range(5, 15) * MIN, `Dropped part of the scroll${nearTown(midPt)}. Some words are gone.`, 'dropped');
      }
      if (u.hawk < P.hawk * mods.hawkMult * up.hawkMult * evMult * scale) {
        if (rng.chance(HAWK_LOSS)) {
          // Flies part of the bucket, then is lost. Timeline is truncated here.
          const part = len * rng.range(0.2, 0.9);
          pushFlying(part);
          const at = positionAtKm(idx, km);
          addStall('stalled', 1, `\u{1F985} Lost to a hawk. Last seen${where([at.lng, at.lat])}`, 'lost');
          lost = true;
        } else {
          const extra = rng.range(20, 60);
          addStall('detour', (extra / groundKmh) * HOUR_MS, `\u{1F985} Scared by a hawk, detour +${Math.round(extra)} km`, 'hawk');
        }
      }
      if (!lost && turn.roll < mods.wrongTurnP * evMult * scale) {
        addStall('detour', (turn.km / groundKmh) * HOUR_MS, `\u{1F9ED} Took a wrong turn${where(midPt)}, +${Math.round(turn.km)} km`, 'wrongturn');
      }
      if (!lost && input.canMarry && v.married < P.married * evMult * scale) {
        // Flies part of the bucket, meets someone and retires. Timeline is truncated here, like a hawk loss.
        const part = len * rngMore.range(0.2, 0.9);
        pushFlying(part);
        const at = positionAtKm(idx, km);
        addStall('stalled', 1, `Met someone special${nearTown([at.lng, at.lat])}. Married, retired, not coming back.`, 'married');
        lost = true;
      }
      hop = v.plane < P.plane * evMult * scale;
    }
    if (lost) break;

    if (pl && overLand && pl.roll < POWERLINE_P * scale) {
      addStall('stalled', pl.min * MIN, `Recharged on a power line${where(midPt)}`, 'powerline');
      batteryBoost = Math.min(batteryBoost * POWERLINE_BOOST, POWERLINE_MAX_BOOST);
    }

    // Grounded by storms (weather driven, no rng draws). A fussy pigeon (stormMm < 8) also stops for heavy rain.
    if (wx.precipMm >= mods.stormMm && km >= stormCooldownKm) {
      const label = wx.precipMm >= 8 ? `⛈️ Grounded by a storm${where(midPt)}` : `☔ Refused to fly in this rain${where(midPt)}`;
      addStall('stalled', HOUR_MS, label, 'storm');
      stormCooldownKm = km + 60;
    }

    const wet = wx.precipMm > 1;
    // Label at the start of each wet stretch (TECH 8.8). No rng draws. If another label is pending,
    // retry in the next wet bucket instead of dropping the rain label.
    if (wet && !prevRainy && !pendingLabel) {
      pendingLabel = { label: `⛈️ Heavy rain${where(midPt)}, message getting soggy`, event: 'rain' };
      prevRainy = true;
    } else if (!wet) {
      prevRainy = false;
    }

    pushFlying(len);
    // rain_mm = precipitation (mm/h) x hours spent in this bucket, stalls included (a bird that sits in the rain gets wet).
    rainMm += wx.precipMm * ((elapsedMs - bucketStartElapsed) / HOUR_MS);

    // Hitched a ride on a 747: a fast hop further along the path. It never reaches the destination.
    if (hop) {
      const hopKm = Math.min(rngMore.range(40, 150), (totalKm - km) * 0.7);
      if (hopKm >= 5) {
        const durMs = Math.max(1, Math.round((hopKm / PLANE_KMH) * HOUR_MS));
        timeline.push({
          durMs,
          kmPerMs: hopKm / durMs,
          state: 'flying',
          startKm: km,
          label: `Hitched a ride on a 747${nearTown(midPt)}, +${Math.round(hopKm)} km`,
          event: 'plane',
        });
        elapsedMs += durMs;
        km += hopKm;
      }
    }

    function pushFlying(lenKm: number) {
      const durMs = Math.max(1, Math.round((lenKm / groundKmh) * HOUR_MS));
      const seg: Segment = {
        durMs,
        kmPerMs: lenKm / durMs,
        state: 'flying',
        startKm: km,
        windKmh: Math.round(wx.windKmh),
        tailKmh: Math.round(wind.tailKmh),
      };
      if (pendingLabel) {
        seg.label = pendingLabel.label;
        seg.event = pendingLabel.event;
        pendingLabel = null;
      }
      timeline.push(seg);
      elapsedMs += durMs;
      km += lenKm;
    }
  }

  const totalMs = timeline.reduce((s, x) => s + x.durMs, 0);
  return {
    id: input.id,
    kind: input.kind,
    pigeonId: input.pigeon.id,
    seed,
    path,
    timeline,
    departsAt: input.departsAt,
    arrivesAt: input.departsAt + totalMs,
    outcome: lost ? 'lost' : 'delivered',
    distanceKm: totalKm,
    payloadMult: pMult,
    rainMm,
    damage: Math.min(Math.max(rainMm * 0.04 + droppedDamage, 0), 0.4),
    parentFlightId: input.parentFlightId ?? null,
    // Only set when there is an upgrade, so a flight with no upgrades is the same as before.
    ...(upgrades.length ? { upgrades } : {}),
  };
}

/** Initial track bearing of a flight's path (handy for UI). */
export function initialBearing(f: Flight): number {
  return bearingDeg(f.path[0], f.path[1]);
}
