// Demo only: the director arms one flight event for the NEXT send of this browser (any tab), and
// "the next unsend always catches". The keys live in localStorage, so the director tab and the chat tab
// (same user, same browser) share them. The send path (messages.ts) and the unsend path (unsend.ts) read
// them, force the event on one flight and clear them after the insert. When the force does not happen
// (the hunt found nothing, the loft cannot marry, the insert failed) the key stays armed.
// Each path also stores its last result, for the director page only. Player screens show nothing.

import { useMemo, useSyncExternalStore } from 'react';
import { realNow } from '../clock';

export type ForcedEvent = 'max' | 'married' | 'lost';

export const FORCE_EVENT_KEY = 'cw.forceEvent';
/** '1' = the next unsend hunts a chaser that catches. Absent = off. */
export const FORCE_CATCH_KEY = 'cw.forceCatch';
/** JSON ForceRecord of the last forced send. */
export const FORCE_EVENT_LAST_KEY = 'cw.forceEvent.last';
/** JSON ForceRecord of the last forced unsend. */
export const FORCE_CATCH_LAST_KEY = 'cw.forceCatch.last';

const VALUES: readonly ForcedEvent[] = ['max', 'married', 'lost'];
const KEYS = new Set([FORCE_EVENT_KEY, FORCE_CATCH_KEY, FORCE_EVENT_LAST_KEY, FORCE_CATCH_LAST_KEY]);

/**
 * - done: forced, inside the time limit.
 * - late: forced, but later in the flight than the limit (the best candidate in the budget).
 * - not_found: no candidate in the budget; normal plan, the key stays armed.
 * - no_slot: a marriage, but the loft cannot marry; normal plan, the key stays armed.
 * - error: the hunt threw; normal plan, the key stays armed.
 * - insert_failed: the flights were not inserted; the key stays armed.
 */
export type ForceReason = 'done' | 'late' | 'not_found' | 'no_slot' | 'error' | 'insert_failed';

export interface ForceRecord {
  event: ForcedEvent | 'catch';
  /** True when the forced flight is in the DB (the key was consumed). */
  ok: boolean;
  reason: ForceReason;
  /** Real ms. */
  at: number;
  /** Candidates built by the hunt, when it ran. */
  tries?: number;
  /** Wall ms of the hunt, when it ran. */
  ms?: number;
}

/** localStorage, or null (no window, tests, blocked storage). */
function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readRaw(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeRaw(key: string, v: string | null): void {
  try {
    const s = storage();
    if (v != null) s?.setItem(key, v);
    else s?.removeItem(key);
  } catch {
    // Blocked storage: nothing to arm.
  }
  notify();
}

// Same-tab writes fire no 'storage' event, so the writers notify these too.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** The armed event, or null. An unknown value counts as none. */
export function readForcedEvent(): ForcedEvent | null {
  const v = readRaw(FORCE_EVENT_KEY);
  return VALUES.includes(v as ForcedEvent) ? (v as ForcedEvent) : null;
}

/** Arm an event for the next send, or disarm (null). */
export function writeForcedEvent(v: ForcedEvent | null): void {
  writeRaw(FORCE_EVENT_KEY, v);
}

/** Clear the key only if it still holds `v`, so a new choice made during the send stays armed. */
export function consumeForcedEvent(v: ForcedEvent): void {
  if (readForcedEvent() === v) writeForcedEvent(null);
}

/** True when the next unsend must catch. */
export function readForceCatch(): boolean {
  return readRaw(FORCE_CATCH_KEY) === '1';
}

export function writeForceCatch(on: boolean): void {
  writeRaw(FORCE_CATCH_KEY, on ? '1' : null);
}

export function consumeForceCatch(): void {
  if (readForceCatch()) writeForceCatch(false);
}

/** Pure. A stored record, or null when it is absent or not valid. */
export function parseForceRecord(raw: string | null): ForceRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<ForceRecord>;
    if (!r || typeof r !== 'object' || typeof r.ok !== 'boolean' || typeof r.reason !== 'string' || typeof r.at !== 'number') return null;
    if (r.event !== 'catch' && !VALUES.includes(r.event as ForcedEvent)) return null;
    return r as ForceRecord;
  } catch {
    return null;
  }
}

export function readForceRecord(key: typeof FORCE_EVENT_LAST_KEY | typeof FORCE_CATCH_LAST_KEY): ForceRecord | null {
  return parseForceRecord(readRaw(key));
}

/** Store the last result of a forced send (event) or unsend (catch). `at` is now (real ms). */
export function writeForceRecord(rec: Omit<ForceRecord, 'at'>): void {
  const key = rec.event === 'catch' ? FORCE_CATCH_LAST_KEY : FORCE_EVENT_LAST_KEY;
  writeRaw(key, JSON.stringify({ ...rec, at: realNow() } satisfies ForceRecord));
}

/** Calls `cb` when a force key changes in this tab or in another tab. Returns the unsubscribe. */
export function subscribeForcedEvent(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || KEYS.has(e.key)) cb();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** The armed event, live. */
export function useForcedEvent(): ForcedEvent | null {
  return useSyncExternalStore(subscribeForcedEvent, readForcedEvent, () => null);
}

/** "The next unsend always catches", live. */
export function useForceCatch(): boolean {
  return useSyncExternalStore(subscribeForcedEvent, readForceCatch, () => false);
}

/** The last result of a forced send or unsend, live. */
export function useForceRecord(key: typeof FORCE_EVENT_LAST_KEY | typeof FORCE_CATCH_LAST_KEY): ForceRecord | null {
  // The snapshot is the raw string (stable), parsed once per change.
  const raw = useSyncExternalStore(subscribeForcedEvent, () => readRaw(key), () => null);
  return useMemo(() => parseForceRecord(raw), [raw]);
}
