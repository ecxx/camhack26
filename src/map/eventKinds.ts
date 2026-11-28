import type { EventKind, FeedKind } from '../engine';
import type { IconName } from '../ui/Icon';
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
  wrongturn: 'wrongturn',
  spoons: 'spoons',
  tree: 'tree',
  max: 'max',
  roundabout: 'roundabout',
  plane: 'plane',
  dropped: 'dropped',
  married: 'married',
  powerline: 'powerline',
};

/** Template text of an engine event. */
export const textOfEvent = (e: EventKind): EventText => eventText({ kind: TEXT_KIND[e], variant: 0 });

/** Remove emoji from engine labels (the UI uses icons instead). */
export const stripEmoji = (s: string): string =>
  s
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The icon of a feed entry (engine event or end of the flight). The UI shows it in place of the emoji of the label. */
export function feedIcon(event: FeedKind | string | undefined): IconName {
  if (event === 'delivered') return 'envelope';
  if (event === 'intercepted' || event === 'caught') return 'target';
  if (event === 'lost') return 'hawk';
  if (event && event in TEXT_KIND) return textOfEvent(event as EventKind).icon;
  return 'pin';
}
