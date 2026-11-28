/**
 * TODO: |offset(tzA, t) - offset(tzB, t)| in hours, via Intl.DateTimeFormat at
 * `atMs` (so DST is handled). Groggy if >= 2h.
 */
export function offsetHoursBetween(_tzA: string, _tzB: string, _atMs: number): number {
  return 0;
}

/** TODO: arrivesAt + 2h * hoursCrossed when hoursCrossed >= 2, else 0 (not groggy). */
export function jetlagUntil(_arrivesAt: number, _hoursCrossed: number): number {
  return 0;
}
