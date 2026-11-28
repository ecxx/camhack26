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
import type { EventKind, Flight, FlightKind, LngLat, PigeonSpec, Segment, Town, WeatherPoint } from './types';
import { weatherAt, weatherTimeMs } from './weather';
import { windEffect } from './wind';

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
  parentFlightId?: string | null;
  bucketKm?: number;
}

const BASE_AIRSPEED = 80;
const MIN = 60_000;

// Per-bucket base probabilities (TECH.md section 7).
const P = { greggs: 0.06, bread: 0.04, turbine: 0.03, hawk: 0.02, rival: 0.03 };
// Fraction of hawk events that lose the pigeon (TECH 7). Measured loss rates are in events.test.ts.
const HAWK_LOSS = 0.04;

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

export function buildFlight(input: BuildInput): Flight {
  const seed = input.seed ?? input.id;
  const mods = PERSONALITIES[input.pigeon.personality];
  const towns = input.towns ?? [];
  const bucketKm = input.bucketKm ?? 15;
  const weather = input.weather ?? [];
  const baseMs = input.weatherBaseMs ?? input.departsAt;
  const where = (p: LngLat) => (towns.length ? ` ${placeLabel(towns, p)}` : '');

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
  const pMult = payloadMult(input.chars ?? 0);
  const airBase =
    (input.pigeon.baseSpeedKmh || BASE_AIRSPEED) *
    pMult *
    mods.speed *
    hungerSpeedMult(input.departsAt, input.pigeon.fedAt) *
    (input.jetLagged ? 0.7 : 1) *
    (input.speedMult ?? 1) *
    (input.kind === 'return' ? mods.returnSpeed : 1);

  const evMult = mods.eventMult * (input.eventMult ?? 1);
  const stallMult = mods.stallMult * (input.jetLagged ? 2 : 1);
  const rng = makeRng(seed, 'events');
  // Own stream, so a wrong turn never shifts the rolls of the other events.
  const rngTurn = makeRng(seed, 'wrongturn');

  const timeline: Segment[] = [];
  let km = 0;
  let elapsedMs = 0;
  let postSpeed = 1;
  let rainMm = 0;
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
    const wx = weatherAt(weather, midPt, weatherTimeMs(baseMs, elapsedMs));
    const overLand = !towns.length || nearestTown(towns, midPt) != null;

    // Fixed draw order per bucket so stream position never depends on outcomes of earlier rolls.
    const u = { greggs: rng.next(), bread: rng.next(), turbine: rng.next(), hawk: rng.next(), rival: rng.next() };
    const turn = { roll: rngTurn.next(), km: rngTurn.range(10, 30) };

    // ground speed for this bucket (needed for time-only detour penalties)
    const rainy = wx.precipMm >= 2;
    const air = airBase * postSpeed * (rainy ? mods.rainSpeed : 1);
    const wind = windEffect(air, wx.windKmh, wx.windDirFrom, mid.bearing);
    const groundKmh = wind.groundKmh;

    if (overLand) {
      if (u.greggs < P.greggs * stallMult * evMult * scale) {
        addStall('stalled', rng.range(20, 90) * MIN, `\u{1F950} Distracted by a Greggs${where(midPt)}`, 'greggs');
      }
      if (u.bread < P.bread * stallMult * evMult * scale) {
        addStall('stalled', rng.range(10, 30) * MIN, `\u{1F35E} Toddler with bread${where(midPt)}`, 'bread');
        postSpeed *= 0.97;
      }
      if (u.turbine < P.turbine * evMult * scale) {
        addStall('detour', (5 / groundKmh) * HOUR_MS, `\u{1F32C}️ Dodged a wind turbine, +5 km${where(midPt)}`, 'turbine');
      }
      if (u.rival < P.rival * mods.rivalMult * evMult * scale) {
        if (rng.chance(0.5)) {
          addStall('stalled', rng.range(5, 20) * MIN, `\u{1F3E2} Raced corporate pigeons and lost${where(midPt)}`, 'rival');
        } else {
          postSpeed *= 1.05;
          pendingLabel = { label: `\u{1F3E2} Beat corporate pigeons, +5% speed${where(midPt)}`, event: 'rival' };
        }
      }
      if (u.hawk < P.hawk * mods.hawkMult * evMult * scale) {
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
    }
    if (lost) break;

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
    damage: Math.min(Math.max(rainMm * 0.04, 0), 0.4),
    parentFlightId: input.parentFlightId ?? null,
  };
}

/** Initial track bearing of a flight's path (handy for UI). */
export function initialBearing(f: Flight): number {
  return bearingDeg(f.path[0], f.path[1]);
}
