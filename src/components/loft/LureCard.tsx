import type { LureView } from '../../api/lures';
import { lureState } from '../../api/lures';
import { lureLostLine } from '../../copy/templates';
import Icon from '../../ui/Icon';
import { Card, Chip } from '../../ui/kit';
import { STATUS } from '../../ui/meta';
import { agoText } from '../letters/helpers';

export interface LureCardProps {
  view: LureView;
  /** Virtual ms. */
  nowMs: number;
}

/** One lure on /loft. No position, route, ETA or events: the player does not see them (TECH 8.6). */
export function LureCard({ view, nowMs }: LureCardProps) {
  const state = lureState(view.flight?.flight ?? null, nowMs);
  const lost = state === 'lost';
  const st = STATUS.incoming;
  const sent = agoText(Math.max(nowMs - view.lure.placed_at, 0));
  return (
    <Card as="li" className="flex flex-col overflow-hidden">
      <div className="relative grid h-36 place-items-center border-b-2 border-ink bg-sky-soft">
        <div className={lost ? 'text-ink-soft opacity-60' : 'animate-bob text-ink'}>
          <Icon name={lost ? 'hawk' : 'bread'} size={72} stroke={1.8} />
        </div>
        <span className="absolute top-2 left-2">
          <Chip tone={lost ? 'coral' : st.tone}>
            <Icon name={lost ? 'hawk' : st.icon} size={13} stroke={2.4} /> {lost ? 'Hawk got there first' : st.label}
          </Chip>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <h3 className="text-2xl font-bold">{lost ? 'No pigeon came' : 'Crumbs on the ledge'}</h3>
        <p className="text-sm text-ink-soft">{lost ? lureLostLine() : `Scattered ${sent}. Something wild might turn up.`}</p>
        {lost && <p className="text-xs text-ink-soft">Scattered {sent}.</p>}
      </div>
    </Card>
  );
}
