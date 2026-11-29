import type { Receipt } from '../../api/contract';
import Icon, { type IconName } from '../../ui/Icon';
import { Chip } from '../../ui/kit';
import { clockText } from '../../ui/time';
import { seenNote } from '../../copy/templates';

/** The delivery is in the air, or landed with no news yet ('no_news'), or the return pigeon landed. */
export type ShownState = 'in_flight' | 'no_news' | Receipt['state'];

const RECEIPT: Record<ShownState, { icon: IconName; text: string; cls: string }> = {
  in_flight: { icon: 'bird', text: 'in flight', cls: 'text-sky-deep' },
  no_news: { icon: 'hourglass', text: 'no news yet', cls: 'text-ink-soft' },
  delivered: { icon: 'check', text: 'delivered', cls: 'text-ink-soft' },
  seen: { icon: 'checks', text: 'Seen', cls: 'text-mint' },
  lost: { icon: 'hawk', text: 'lost', cls: 'text-coral' },
  married: { icon: 'heart', text: 'lost (eloped)', cls: 'text-coral' },
  intercepted: { icon: 'target', text: 'intercepted', cls: 'text-lilac' },
};

/** The sender learns nothing until the return pigeon lands. Until then the state is in_flight or no_news. */
export function shownState(r: Receipt, deliveryInAir: boolean): ShownState {
  if (r.state !== 'in_flight') return r.state;
  return deliveryInAir ? 'in_flight' : 'no_news';
}

export function ReceiptLabel({ state }: { state: ShownState }) {
  const r = RECEIPT[state];
  return (
    <span className="inline-flex items-center gap-1">
      <Icon name={r.icon} size={14} stroke={2.4} />
      {r.text}
    </span>
  );
}

export interface ReceiptTicksProps {
  receipts: Readonly<Record<string, Receipt>>;
  /** user id -> display name. */
  names: Readonly<Record<string, string>>;
  isGroup: boolean;
  /** Recipient ids whose delivery pigeon is still in the air. */
  inAir: ReadonlySet<string>;
}

/** 1:1 shows one line. A group shows one chip for each member. */
export default function ReceiptTicks({ receipts, names, isGroup, inAir }: ReceiptTicksProps) {
  const entries = Object.entries(receipts);
  if (entries.length === 0) return null;
  if (!isGroup) {
    const [id, r] = entries[0];
    const s = shownState(r, inAir.has(id));
    return (
      <p className={`mt-1 mr-2 flex flex-wrap items-center justify-end gap-x-1 text-xs leading-tight font-bold ${RECEIPT[s].cls}`}>
        <ReceiptLabel state={s} />
        {s === 'seen' && r.readAt != null && r.landedAt != null && (
          <span className="font-normal text-ink-soft italic">· {seenNote(names[id] ?? 'They', clockText(r.readAt), clockText(r.landedAt))}</span>
        )}
      </p>
    );
  }
  return (
    <div className="mt-1 mr-2 flex flex-wrap justify-end gap-1">
      {entries.map(([id, r]) => {
        const s = shownState(r, inAir.has(id));
        return (
          <Chip key={id} tone={s === 'seen' ? 'mint' : s === 'in_flight' ? 'sky' : 'paper'}>
            {names[id] ?? 'Someone'}: <ReceiptLabel state={s} />
          </Chip>
        );
      })}
    </div>
  );
}
