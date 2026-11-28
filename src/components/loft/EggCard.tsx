import { EGG_HATCH_MS, MARRIAGE_EGG_MILESTONE, type EggRow, type PigeonRow } from '../../api/contract';
import { eggLine, marriageEggLine } from '../../copy/templates';
import Icon from '../../ui/Icon';
import { Card, Meter } from '../../ui/kit';
import { durText } from '../../ui/time';

export interface EggCardProps {
  egg: EggRow;
  /** undefined while the parent is not loaded. */
  parent: PigeonRow | undefined;
  /** Delivered trips of the parent. */
  deliveries: number;
  /** Virtual ms. */
  nowMs: number;
}

/** Card of one egg that has not hatched. Shows the time to hatch, or "Hatching…" when it is due. */
export function EggCard({ egg, parent, deliveries, nowMs }: EggCardProps) {
  const left = egg.hatch_at - nowMs;
  const due = left <= 0;
  const progress = 1 - Math.max(0, left) / Math.max(egg.hatch_at - egg.laid_at, EGG_HATCH_MS);
  const name = parent?.name ?? 'A pigeon';
  return (
    <Card tone="mint" className="flex flex-col gap-3 p-5 xl:p-4">
      <Icon name="egg" size={44} stroke={1.8} className={due ? 'animate-bob' : undefined} />
      <h3 className="text-xl font-semibold">An egg from {name}</h3>
      <p className="text-sm text-ink-soft">{egg.milestone === MARRIAGE_EGG_MILESTONE ? marriageEggLine(name) : eggLine(name, deliveries)}</p>
      <Meter value={progress} tone="sun" label="Time until the egg hatches" />
      <p className="text-sm font-bold" aria-live="polite">
        {due ? 'Hatching…' : `Hatches in ${durText(Math.ceil(left / 60_000))}`}
      </p>
    </Card>
  );
}
