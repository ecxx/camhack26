import type { ViewerMessage } from '../../api/contract';
import MessageBubble from './MessageBubble';
import type { SentExtras } from './types';

export interface MessageListProps {
  items: readonly ViewerMessage[];
  names: Readonly<Record<string, string>>;
  isGroup: boolean;
  nowMs: number;
  /** Sent-message extras by message id. */
  extras: ReadonlyMap<string, SentExtras>;
  onUnsend: (messageId: string) => void;
}

export default function MessageList({ items, names, isGroup, nowMs, extras, onUnsend }: MessageListProps) {
  if (items.length === 0) return <p className="p-4 text-center text-sm text-ink-soft">No messages yet. Send a pigeon.</p>;
  const sorted = [...items].sort((a, b) => a.sortKey - b.sortKey);
  const byId = new Map(sorted.map((i) => [i.message.id, i]));
  return (
    <ol className="flex flex-col gap-4">
      {sorted.map((item) => {
        const replied = item.message.reply_to ? byId.get(item.message.reply_to) : undefined;
        return (
          <li key={item.message.id}>
            <MessageBubble
              item={item}
              senderName={names[item.message.sender_id] ?? 'Someone'}
              names={names}
              isGroup={isGroup}
              nowMs={nowMs}
              quote={replied && !replied.message.is_system ? { who: names[replied.message.sender_id] ?? 'Someone', text: replied.body } : null}
              extras={extras.get(item.message.id)}
              onUnsend={() => onUnsend(item.message.id)}
            />
          </li>
        );
      })}
    </ol>
  );
}
