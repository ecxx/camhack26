import type { ViewerMessage } from '../../api/contract';
import type { InterceptTeaser } from '../../api/derive';
import MessageBubble from './MessageBubble';

export interface MessageListProps {
  items: readonly ViewerMessage[];
  teasers?: readonly InterceptTeaser[];
  names: Readonly<Record<string, string>>;
  isGroup: boolean;
  /** Optional label for the arrival place of a received message, by message id. */
  arrivalLabels?: Readonly<Record<string, string>>;
}

export default function MessageList({ items, teasers = [], names, isGroup, arrivalLabels = {} }: MessageListProps) {
  type Row = { key: string; sortKey: number; node: React.ReactNode };
  const rows: Row[] = items.map((item) => ({
    key: item.message.id,
    sortKey: item.sortKey,
    node: (
      <MessageBubble
        item={item}
        senderName={names[item.message.sender_id] ?? 'Someone'}
        names={names}
        isGroup={isGroup}
        arrivalLabel={arrivalLabels[item.message.id]}
      />
    ),
  }));
  for (const t of teasers) {
    rows.push({
      key: `teaser-${t.flightId}`,
      sortKey: t.sortKey,
      node: <div className="my-2 text-center text-xs italic text-slate-500">{t.text}</div>,
    });
  }
  rows.sort((a, b) => a.sortKey - b.sortKey);
  if (rows.length === 0) return <p className="p-4 text-center text-sm text-slate-500">No messages yet. Send a pigeon.</p>;
  return (
    <ol className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.key}>{r.node}</li>
      ))}
    </ol>
  );
}
