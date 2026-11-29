// Demo only: the director arms one flight event for the NEXT send of this browser (any tab).
// The key lives in localStorage, so the director tab and the chat tab (same user, same browser) share it.
// The send path (messages.ts) reads it, forces the event on one delivery and clears it after the insert.

import { useSyncExternalStore } from 'react';

export type ForcedEvent = 'max' | 'married';

export const FORCE_EVENT_KEY = 'cw.forceEvent';

const VALUES: readonly ForcedEvent[] = ['max', 'married'];

/** localStorage, or null (no window, tests, blocked storage). */
function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

// Same-tab writes fire no 'storage' event, so the writers notify these too.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** The armed event, or null. An unknown value counts as none. */
export function readForcedEvent(): ForcedEvent | null {
  try {
    const v = storage()?.getItem(FORCE_EVENT_KEY);
    return VALUES.includes(v as ForcedEvent) ? (v as ForcedEvent) : null;
  } catch {
    return null;
  }
}

/** Arm an event for the next send, or disarm (null). */
export function writeForcedEvent(v: ForcedEvent | null): void {
  try {
    const s = storage();
    if (v) s?.setItem(FORCE_EVENT_KEY, v);
    else s?.removeItem(FORCE_EVENT_KEY);
  } catch {
    // Blocked storage: nothing to arm.
  }
  notify();
}

/** Clear the key only if it still holds `v`, so a new choice made during the send stays armed. */
export function consumeForcedEvent(v: ForcedEvent): void {
  if (readForcedEvent() === v) writeForcedEvent(null);
}

/** Calls `cb` when the armed event changes in this tab or in another tab. Returns the unsubscribe. */
export function subscribeForcedEvent(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === FORCE_EVENT_KEY || e.key === null) cb();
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
