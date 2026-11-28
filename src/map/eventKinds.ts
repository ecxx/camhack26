import type { EventKind } from '../engine';
import { eventText, type EventKind as TextKind, type EventText } from '../copy/templates';

/** Engine timeline event kind -> copy template kind. */
export const TEXT_KIND: Record<EventKind, TextKind> = {
  greggs: 'distraction',
  bread: 'toddler',
  turbine: 'turbine',
  hawk: 'hawk',
  rival: 'rivals',
  rain: 'rain',
  storm: 'rain',
  lost: 'hawk',
};

/** Template text of an engine event. */
export const textOfEvent = (e: EventKind): EventText => eventText({ kind: TEXT_KIND[e], variant: 0 });

/** Remove emoji from engine labels (the UI uses icons instead). */
export const stripEmoji = (s: string): string =>
  s
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
