import type { UpgradeKind } from './upgrades';
// Shared engine types. Everything here is plain JSON so a Flight can be
// stored in Postgres (jsonb) and re-read by any client without loss.
// All times are VIRTUAL ms since epoch (see src/clock) unless stated otherwise.

export type LngLat = [lng: number, lat: number];

export type FlightKind = 'delivery' | 'return' | 'intercept' | 'wild';
export type Personality = 'lazy' | 'showoff' | 'loyal' | 'chaotic' | 'fussy' | 'disorganised';

/** Stored outcome of the flight on its own. 'intercepted' is derived (see effectiveEnd). */
export type FlightOutcome = 'delivered' | 'lost';

export type SegmentState = 'flying' | 'stalled' | 'detour';

export type EventKind =
  | 'greggs'
  | 'bread'
  | 'turbine'
  | 'hawk'
  | 'rival'
  | 'rain'
  | 'storm'
  | 'lost'
  | 'wrongturn'
  | 'spoons'
  | 'tree'
  | 'max'
  | 'roundabout'
  | 'plane'
  | 'dropped'
  | 'married'
  | 'powerline';

export interface Segment {
  durMs: number;
  /** Km of path covered per ms. 0 for stalls and detours (time-only penalties). */
  kmPerMs: number;
  state: SegmentState;
  /** Km along the path at the START of this segment. */
  startKm: number;
  /** Shown in the event feed / tracker. Absent for plain flying segments. */
  label?: string;
  event?: EventKind;
  /** Ground speed context for the UI ("Headwind 22 km/h, -27% speed"). */
  windKmh?: number;
  tailKmh?: number;
}

export interface Flight {
  id: string;
  kind: FlightKind;
  pigeonId: string | null;
  seed: string;
  path: LngLat[];
  timeline: Segment[];
  departsAt: number;
  /** Arrival, or the moment the pigeon was lost. */
  arrivesAt: number;
  outcome: FlightOutcome;
  distanceKm: number;
  payloadMult: number;
  rainMm: number;
  damage: number;
  /** Intercept flights only: virtual ms the chaser caught its target (null/undefined = escaped). */
  caughtAt?: number | null;
  catchKm?: number | null;
  parentFlightId?: string | null;
  /** Upgrades of the pigeon at plan time, sorted. Absent = none. */
  upgrades?: UpgradeKind[];
}

export type PositionState =
  | 'waiting'
  | 'flying'
  | 'stalled'
  | 'detour'
  | 'arrived'
  | 'lost'
  | 'intercepted';

export interface Position {
  km: number;
  state: PositionState;
  lng: number;
  lat: number;
  /** Compass bearing of travel, degrees. */
  bearing: number;
  segmentIndex: number;
  label?: string;
}

export interface Town {
  name: string;
  lat: number;
  lng: number;
  country?: string;
  population?: number;
}

/** Hourly weather at one sample point along a route. Times are REAL ms. */
export interface WeatherPoint {
  lng: number;
  lat: number;
  /** Real ms of hourly index 0. */
  startMs: number;
  windKmh: number[];
  /** Meteorological: degrees the wind blows FROM. */
  windDirFrom: number[];
  /** mm over the preceding hour. */
  precipMm: number[];
}

export interface WeatherSample {
  windKmh: number;
  windDirFrom: number;
  precipMm: number;
}

export interface PigeonSpec {
  id: string | null;
  personality: Personality;
  baseSpeedKmh: number;
  /** Virtual ms the pigeon was last fed. */
  fedAt: number;
}
