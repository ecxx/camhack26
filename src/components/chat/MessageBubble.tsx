import type { Receipt, ViewerMessage } from '../../api/contract';
import ReceiptTicks from './ReceiptTicks';

/** "14:05" in the timezone of the sender. Falls back to UTC for an unknown zone. */
export function formatSentAt(sentAtMs: number, tz: string): string {
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz }).format(sentAtMs);
  } catch {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(sentAtMs);
  }
}

export interface MessageBubbleProps {
  item: ViewerMessage;
  senderName: string;
  names: Readonly<Record<string, string>>;
  isGroup: boolean;
  /** Label of the place where the pigeon landed, for example "Landed over Stevenage". */
  arrivalLabel?: string;
}

export default function MessageBubble({ item, senderName, names, isGroup, arrivalLabel }: MessageBubbleProps) {
  const { message, direction } = item;
  const mine = direction === 'sent';
  const receipts: Record<string, Receipt> = item.receipts;

  if (message.is_system) {
    return (
      <div className="my-2 text-center text-xs italic text-slate-500">
        {senderName}: {message.body}
      </div>
    );
  }
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-2xl px-3 py-2 ${mine ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-900'}`}>
        {!mine && isGroup && <div className="text-xs font-semibold opacity-70">{senderName}</div>}
        {item.replyPlaceholder && (
          <div className={`mb-1 rounded px-2 py-1 text-xs italic ${mine ? 'bg-sky-700' : 'bg-slate-200'}`}>
            🙈 replying to a message still in the air
          </div>
        )}
        <p className="whitespace-pre-wrap break-words">{message.body}</p>
        <div className={`mt-1 text-[11px] ${mine ? 'text-sky-100' : 'text-slate-500'}`}>
          sent {formatSentAt(message.sent_at, message.sender_tz)}
          {!mine && arrivalLabel ? ` · ${arrivalLabel}` : ''}
        </div>
        {mine && (
          <div className="mt-0.5 text-sky-100 [&_span]:!text-sky-100">
            <ReceiptTicks receipts={receipts} names={names} isGroup={isGroup} />
          </div>
        )}
      </div>
    </div>
  );
}
