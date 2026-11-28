import { Link } from 'react-router-dom';
import type { CardText } from '../../copy/templates';
import Icon from '../../ui/Icon';
import { TONE_SOFT, cx } from '../../ui/kit';
import type { Tone } from '../../ui/meta';

/** A centred card in the message list (a lost message, for example). */
export default function SystemCard({ card, tone = 'coral', to }: { card: CardText; tone?: Tone; to?: string }) {
  return (
    <div className="animate-pop mx-auto my-2 w-full max-w-md">
      <div className={cx('flex flex-col items-center rounded-3xl border-2 border-ink p-4 text-center shadow-sticker', TONE_SOFT[tone])}>
        <span className="grid size-12 place-items-center rounded-full border-2 border-ink bg-white">
          <Icon name={card.icon} size={28} />
        </span>
        <p className="mt-2 font-display text-lg leading-tight font-semibold">{card.text}</p>
        <p className="mt-1 text-sm text-ink-soft">{card.sub}</p>
        {card.action && to && (
          <Link to={to} className="mt-3 inline-block rounded-full border-2 border-ink bg-white px-4 py-1 font-display text-sm font-semibold shadow-sticker-sm hover:-translate-y-0.5">
            {card.action} →
          </Link>
        )}
      </div>
    </div>
  );
}
