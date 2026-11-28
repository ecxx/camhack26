/** Display maps and small types shared by the UI. Real data types come from the engine and the contract. */
import type { FlightKind, Personality } from '../engine';
import type { PigeonRow, PigeonStatus } from '../api/contract';
import type { IconName } from './Icon';

export type Tone = 'sun' | 'sky' | 'coral' | 'mint' | 'lilac' | 'bubblegum' | 'paper' | 'ink';

export const SKINS = ['classic', 'sunset', 'mint', 'lavender', 'golden', 'night'] as const;
export type Skin = (typeof SKINS)[number];

const isSkin = (s: string | null | undefined): s is Skin => !!s && (SKINS as readonly string[]).includes(s);

/** Stable non-negative hash of a string. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A valid skin for a pigeon row. Falls back to a stable hash of the pigeon id. */
export function skinOf(row: Pick<PigeonRow, 'id' | 'skin'>): Skin {
  return isSkin(row.skin) ? row.skin : SKINS[hashString(row.id) % SKINS.length];
}

export const PERSONALITY: Record<Personality, { icon: IconName; label: string; blurb: string; tone: Tone }> = {
  lazy: { icon: 'moon', label: 'Lazy', blurb: 'Naps a lot. Cannot walk past a chippy.', tone: 'lilac' },
  showoff: { icon: 'sunglasses', label: 'Show-off', blurb: 'Takes the scenic route so people see. Never says no to a race.', tone: 'sun' },
  loyal: { icon: 'heart', label: 'Loyal', blurb: 'Hardly ever stops. Flies home 15% faster.', tone: 'mint' },
  chaotic: { icon: 'spiral', label: 'Chaotic', blurb: 'Things happen around this bird. Mostly bad ones.', tone: 'bubblegum' },
  fussy: { icon: 'rain', label: 'Fussy', blurb: 'Hates rain. Too busy complaining to notice hawks.', tone: 'sky' },
  disorganised: { icon: 'question', label: 'Disorganised', blurb: 'A bit faster. Takes a lot of wrong turns.', tone: 'coral' },
};

/** 'limping' is a display-only extra: a pigeon that flies home after a lost delivery. */
export const STATUS: Record<PigeonStatus | 'limping', { label: string; icon: IconName; tone: Tone }> = {
  home: { label: 'Home and dry', icon: 'home', tone: 'mint' },
  outbound: { label: 'On the way', icon: 'bird', tone: 'sky' },
  waiting: { label: 'At a window', icon: 'window', tone: 'sun' },
  returning: { label: 'Heading home', icon: 'return', tone: 'lilac' },
  incoming: { label: 'Breadcrumbs out', icon: 'bread', tone: 'bubblegum' },
  limping: { label: 'Limping back', icon: 'bandage', tone: 'coral' },
  retired: { label: 'Married, retired', icon: 'heart', tone: 'bubblegum' },
};

/** Route colour key: another person's delivery to me shows as 'incoming'. */
export type FlightColorKey = FlightKind | 'incoming';

export const FLIGHT_COLOR: Record<FlightColorKey, string> = {
  delivery: '#3a8be0',
  return: '#2fb67c',
  intercept: '#ff4f40',
  wild: '#8b6cff',
  incoming: '#ff5fa2',
};

export const FLIGHT_LABEL: Record<FlightColorKey, string> = {
  delivery: 'Your post',
  return: 'Flying home',
  intercept: 'Interceptor',
  wild: 'Wild pigeon',
  incoming: 'Coming to you',
};

export const flightColorKey = (kind: FlightKind, mine: boolean): FlightColorKey => (!mine && kind === 'delivery' ? 'incoming' : kind);
