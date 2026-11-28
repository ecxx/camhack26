import type { Receipt } from '../../api/contract';

export function receiptText(r: Receipt, who?: string): string {
  const by = who ? `${who}: ` : '';
  switch (r.state) {
    case 'in_flight':
      return `${by}🕊 in flight`;
    case 'delivered':
      return `${by}✓ delivered, not read`;
    case 'seen':
      return `${by}✓✓ Seen`;
    case 'lost':
      return `${by}limping home, message lost`;
    case 'intercepted':
      return `${by}intercepted`;
  }
}

export interface ReceiptTicksProps {
  receipts: Readonly<Record<string, Receipt>>;
  /** user id -> display name. */
  names: Readonly<Record<string, string>>;
  isGroup: boolean;
}

/** 1:1 shows one short mark. A group lists each member: "Seen by Sam ✓✓ · Alex's pigeon still flying home". */
export default function ReceiptTicks({ receipts, names, isGroup }: ReceiptTicksProps) {
  const entries = Object.entries(receipts);
  if (entries.length === 0) return null;
  if (!isGroup) {
    return <span className="text-xs text-slate-500">{receiptText(entries[0][1])}</span>;
  }
  const parts = entries.map(([id, r]) => {
    const n = names[id] ?? 'Someone';
    switch (r.state) {
      case 'seen':
        return `Seen by ${n} ✓✓`;
      case 'delivered':
        return `Delivered to ${n} ✓`;
      case 'lost':
        return `${n}'s message was lost, limping home`;
      case 'intercepted':
        return `Intercepted before ${n}`;
      case 'in_flight':
        return `${n}'s pigeon still flying home`;
    }
  });
  return <span className="text-xs text-slate-500">{parts.join(' · ')}</span>;
}
