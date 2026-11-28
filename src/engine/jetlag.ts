const HOUR_MS = 3_600_000;

/** Offset of a time zone from UTC at `atMs`, in ms (DST-correct, via Intl.DateTimeFormat). */
function zoneOffsetMs(tz: string, atMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(atMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  // The formatted wall clock has no milliseconds, so drop them from the reference time too.
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

/**
 * |offset(tzA, t) - offset(tzB, t)| in hours at `atMs` (DST is handled by Intl).
 * An unknown time zone name counts as 0 (the same zone), so a bad row never breaks a send.
 */
export function offsetHoursBetween(tzA: string, tzB: string, atMs: number): number {
  try {
    return Math.abs(zoneOffsetMs(tzA, atMs) - zoneOffsetMs(tzB, atMs)) / HOUR_MS;
  } catch {
    return 0;
  }
}

/** arrivesAt + 2h * hoursCrossed when hoursCrossed >= 2, else 0 (not groggy). */
export function jetlagUntil(arrivesAt: number, hoursCrossed: number): number {
  return hoursCrossed >= 2 ? arrivesAt + 2 * HOUR_MS * hoursCrossed : 0;
}
