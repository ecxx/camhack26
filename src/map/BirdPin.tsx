import type { ReactNode } from 'react';
import type { Personality } from '../engine';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import type { Skin } from '../ui/meta';

export interface PinBubble {
  icon?: IconName;
  text: string;
  /** Red icon, for a catch. */
  hot?: boolean;
}

export interface BirdPinProps {
  skin: Skin;
  personality?: Personality;
  /** Route colour (FLIGHT_COLOR). */
  color: string;
  /** The pigeon heads west. */
  flip?: boolean;
  flying?: boolean;
  selected?: boolean;
  dim?: boolean;
  mood?: 'happy' | 'sleepy' | 'hurt' | 'dizzy';
  bubble?: PinBubble;
  label?: string;
  /** The pigeon was lost: show a question mark in a dashed ring. */
  lost?: boolean;
  /** The flight has the government drone: show the drone in place of the bird. */
  drone?: boolean;
}

/** The pigeon sprite on the map. The component is 40 px wide and tall: the bubble and the label hang outside. */
export function BirdPin({ skin, personality, color, flip, flying, selected, dim, mood, bubble, label, lost, drone }: BirdPinProps): ReactNode {
  return (
    <div className="relative size-10 select-none" style={{ opacity: dim ? 0.55 : 1 }}>
      {selected && <span className="absolute -inset-2 animate-pulse rounded-full" style={{ background: color, opacity: 0.2 }} />}
      <span
        className={`grid size-10 place-items-center rounded-full bg-white shadow-sticker-sm ${lost ? 'border-[3px] border-dashed' : 'border-[3px]'}`}
        style={{ borderColor: color }}
      >
        {lost ? (
          <span style={{ color }}>
            <Icon name="question" size={20} stroke={2.6} />
          </span>
        ) : drone ? (
          <span className={flying ? 'animate-bob' : undefined} style={{ color }}>
            <Icon name="drone" size={26} stroke={2.2} />
          </span>
        ) : (
          <span className={flying ? 'animate-bob' : undefined}>
            <Pigeon skin={skin} personality={personality} size={32} flying={flying} flip={flip} mood={mood} />
          </span>
        )}
      </span>
      {bubble && (
        <span className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2">
          <span className="relative flex animate-pop items-center gap-1 whitespace-nowrap rounded-full border-2 border-ink bg-white px-2 py-0.5 font-display text-xs font-semibold text-ink">
            {bubble.icon && (
              <span className={bubble.hot ? 'text-coral' : undefined}>
                <Icon name={bubble.icon} size={13} stroke={2.4} />
              </span>
            )}
            {bubble.text}
            <span className="absolute top-full left-1/2 size-2 -translate-x-1/2 -translate-y-1.5 rotate-45 border-r-2 border-b-2 border-ink bg-white" />
          </span>
        </span>
      )}
      {label && (
        <span
          className="absolute top-full left-1/2 mt-0.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-paper/90 px-1.5 font-display text-[11px] font-semibold text-ink"
          style={{ color: lost ? color : undefined }}
        >
          {label}
        </span>
      )}
    </div>
  );
}

/** The swap icon: lilac sticker with the swap glyph. */
export function SwapPin(): ReactNode {
  return (
    <span className="grid size-9 animate-pop place-items-center rounded-full border-2 border-ink bg-lilac-soft shadow-sticker-sm">
      <Icon name="swap" size={20} stroke={2.4} />
    </span>
  );
}
