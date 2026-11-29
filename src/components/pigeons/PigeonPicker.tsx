import { Link } from 'react-router-dom';
import type { PigeonWithStatus } from '../../api/contract';
import Icon from '../../ui/Icon';
import Pigeon from '../../ui/Pigeon';
import { STATUS, skinOf } from '../../ui/meta';
import { cx } from '../../ui/kit';

export interface PigeonPickerProps {
  pigeons: readonly PigeonWithStatus[];
  /** Picked pigeon ids in order. The first goes to the first recipient, and so on. */
  value: readonly string[];
  /** How many pigeons the message needs (one for each recipient). */
  need: number;
  onChange: (next: string[]) => void;
}

/** A row of pigeon chips. Only pigeons at home can be picked. */
export default function PigeonPicker({ pigeons, value, need, onChange }: PigeonPickerProps) {
  const free = pigeons.filter((p) => p.status === 'home').length;
  const short = need > free;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id].slice(-need));
  return (
    <>
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        <span className="shrink-0 font-display text-sm font-semibold text-ink-soft">Pigeon{need > 1 ? 's' : ''}:</span>
        {pigeons.map(({ pigeon: p, status }) => {
          const busy = status !== 'home';
          const on = value.includes(p.id);
          return (
            <button
              type="button"
              key={p.id}
              disabled={busy}
              aria-pressed={on}
              onClick={() => toggle(p.id)}
              data-tip={busy ? STATUS[status].label : `${Math.round(p.base_speed_kmh)} km/h`}
              className={cx(
                'flex shrink-0 items-center gap-1 rounded-full border-2 py-0.5 pr-3 pl-1 font-display text-sm font-semibold transition',
                on ? 'border-ink bg-sun shadow-sticker-sm' : 'border-ink/30 bg-white',
                busy && 'opacity-45',
              )}
            >
              <Pigeon size={26} skin={skinOf(p)} personality={p.personality} mood={busy ? 'sleepy' : 'happy'} />
              {p.name}
              {busy && <Icon name={STATUS[status].icon} size={14} />}
            </button>
          );
        })}
      </div>
      {short && (
        <p role="alert" className="rounded-2xl border-2 border-ink bg-sun-soft px-3 py-1.5 text-sm font-semibold">
          You need {need} pigeon{need === 1 ? '' : 's'} at home and have {free}.{' '}
          <Link to="/loft" className="inline-flex items-center gap-1 underline">
            Try breadcrumbs? <Icon name="bread" size={14} />
          </Link>
        </p>
      )}
    </>
  );
}
