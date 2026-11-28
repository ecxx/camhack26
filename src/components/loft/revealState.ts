import { useCallback, useState } from 'react';
import type { FlightRec } from '../../api/contract';
import { droneRevealKey } from '../../api/upgrades';

export const STEP_MS = 900;
/** Number of redaction bars (one for each line of text). */
export const BAR_COUNT = 2;

/** True when the user asked for less motion. Safe without window (tests, SSR). */
export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** True when the reveal for this pigeon already ran on this device. */
export function droneRevealSeen(pigeonId: string): boolean {
  try {
    return localStorage.getItem(droneRevealKey(pigeonId)) !== null;
  } catch {
    return false;
  }
}

export function markDroneRevealSeen(pigeonId: string): void {
  try {
    localStorage.setItem(droneRevealKey(pigeonId), '1');
  } catch {
    /* storage can be blocked: the sheet may then play again. */
  }
}

/** How many bars are gone after `step` steps (pure, for tests). */
export function barsGone(step: number, reduced: boolean): number {
  return reduced ? BAR_COUNT : Math.min(Math.max(step, 0), BAR_COUNT);
}

/** The pigeon of the first flight with the drone whose reveal did not play on this device. null if none. */
export function unseenDronePigeon(recs: readonly FlightRec[]): string | null {
  for (const r of recs) {
    const id = r.flight.pigeonId;
    if (id && r.flight.upgrades?.includes('gov_drone') && !droneRevealSeen(id)) return id;
  }
  return null;
}

/**
 * For the send and unsend flows (rule 4): call `check(res.flights)` after the call returns.
 * `check` returns true when it opens the reveal sheet.
 */
export function useDroneRevealTrigger() {
  const [pigeonId, setPigeonId] = useState<string | null>(null);
  const check = useCallback((recs: readonly FlightRec[]) => {
    const id = unseenDronePigeon(recs);
    if (id) setPigeonId(id);
    return id != null;
  }, []);
  const close = useCallback(() => setPigeonId(null), []);
  return { pigeonId, check, close };
}
