import { stampCopy } from '../../copy/templates';
import { clockText } from '../../ui/time';

/** "14:05" in the timezone of the sender (the pigeon's body clock). Adds the day when it is not the same day now. */
export function formatSentAt(sentAtMs: number, tz: string, nowMs: number): string {
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  const day: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  const fmt = (o: Intl.DateTimeFormatOptions, zone: string) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: zone }).format(sentAtMs);
  const sameDay = (zone: string) => new Intl.DateTimeFormat('en-GB', { ...day, timeZone: zone }).format(nowMs) === fmt(day, zone);
  for (const zone of [tz, 'UTC']) {
    try {
      return sameDay(zone) ? fmt(opts, zone) : `${fmt(day, zone)}, ${fmt(opts, zone)}`;
    } catch {
      // unknown zone: try UTC
    }
  }
  return clockText(sentAtMs);
}

export interface StampView {
  /** True when the body clock and the local clock show a different time. */
  differs: boolean;
  /** The time to show now. */
  text: string;
  /** The accessible label of the stamp button. */
  label: string;
}

/** Decides what the stamp shows. `showLocal` is true after the first tap. */
export function stampView(sentAtMs: number, senderTz: string, viewerTz: string, nowMs: number, showLocal: boolean): StampView {
  const body = formatSentAt(sentAtMs, senderTz, nowMs);
  const local = formatSentAt(sentAtMs, viewerTz, nowMs);
  if (body === local) return { differs: false, text: body, label: '' };
  return showLocal
    ? { differs: true, text: `${local} (${stampCopy.localSuffix})`, label: stampCopy.showBodyClock }
    : { differs: true, text: body, label: stampCopy.showLocal };
}
