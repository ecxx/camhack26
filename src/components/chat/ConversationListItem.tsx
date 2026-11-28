export interface ConversationListItemProps {
  title: string;
  isGroup: boolean;
  /** Last visible message text, or null. */
  preview: string | null;
  /** Virtual ms of the last message, or null. */
  lastAt: number | null;
  unread?: boolean;
  onOpen?: () => void;
}

export default function ConversationListItem({ title, isGroup, preview, lastAt, unread, onOpen }: ConversationListItemProps) {
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-slate-50">
      <span aria-hidden className="text-2xl">
        {isGroup ? '👥' : '🕊'}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate ${unread ? 'font-bold' : 'font-medium'}`}>{title}</span>
        <span className="block truncate text-sm text-slate-500">{preview ?? 'No messages yet'}</span>
      </span>
      {lastAt != null && (
        <time className="text-xs text-slate-400" dateTime={new Date(lastAt).toISOString()}>
          {new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }).format(lastAt)}
        </time>
      )}
    </button>
  );
}
