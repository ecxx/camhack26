/** Time text helpers. All inputs are virtual ms (from src/clock). */

const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/London' });

/** "14:05" in shared pigeon time (London). */
export const clockText = (ms: number): string => timeFmt.format(ms);
/** "Sat" in shared pigeon time (London). */
export const dayText = (ms: number): string => dayFmt.format(ms);

/** "42m", "3h 05m" or "1d 2h" from minutes. */
export function durText(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}
