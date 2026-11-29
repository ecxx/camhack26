import { Link } from 'react-router-dom';
import { useSession, type ViewerMessage } from '../../api/contract';
import { useState } from 'react';
import { inFlightLine, lostCard, marriedCard, swapCard } from '../../copy/templates';
import Icon from '../../ui/Icon';
import Pigeon from '../../ui/Pigeon';
import { Avatar, Meter, cx } from '../../ui/kit';
import { clockText } from '../../ui/time';
import { toneOf } from '../../ui/LettersLayout';
import ReceiptTicks from './ReceiptTicks';
import SystemCard from './SystemCard';
import { formatSentAt, stampView } from './stamp';
import type { SentExtras } from './types';

export { formatSentAt };

/** The time zone of the viewer: the profile tz, else the zone of the browser (one laptop can sign in as nyc). */
function viewerTimeZone(profileTz: string | null | undefined): string {
  if (profileTz) return profileTz;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The sent time. It has a tap action only when the body clock and the local clock differ. */
function SentStamp({ sentAt, tz, nowMs }: { sentAt: number; tz: string; nowMs: number }) {
  const [local, setLocal] = useState(false);
  const { profile } = useSession();
  const view = stampView(sentAt, tz, viewerTimeZone(profile?.tz), nowMs, local);
  if (!view.differs) return <>sent {view.text}</>;
  return (
    <button
      type="button"
      onClick={() => setLocal((v) => !v)}
      aria-label={view.label}
      data-tip={view.label}
      className="inline-flex cursor-pointer items-center gap-1 font-semibold"
    >
      sent {view.text} <Icon name="clock" size={12} stroke={2.4} />
    </button>
  );
}

/** Product copy of the swap label (TECH 8.9). The place of the swap is never shown to the recipient. */
const SWAP_LABEL = 'This pigeon seems to have swapped scrolls with another pigeon';

/** Draws block runs (rain damage) as smudged ink. */
function Body({ text, smudged }: { text: string; smudged: boolean }) {
  if (!smudged) return <>{text}</>;
  return (
    <>
      {text.split(/(█+)/).map((part, i) =>
        part.startsWith('█') ? (
          <span key={i} className="smudge" data-tip="Rain got to this word">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export interface MessageBubbleProps {
  item: ViewerMessage;
  senderName: string;
  names: Readonly<Record<string, string>>;
  isGroup: boolean;
  nowMs: number;
  /** The quoted message, when the reply target is visible. */
  quote?: { who: string; text: string } | null;
  /** Sent messages only. */
  extras?: SentExtras;
  onUnsend?: () => void;
}

export default function MessageBubble({ item, senderName, names, isGroup, nowMs, quote, extras, onUnsend }: MessageBubbleProps) {
  const { message, direction } = item;
  const mine = direction === 'sent';

  if (message.is_system) {
    return (
      <div className="my-1 text-center text-xs font-semibold text-ink-soft italic">
        {senderName}: {message.body}
      </div>
    );
  }

  const air = extras?.air ?? [];
  const flying = air.length > 0;
  const lead = air[0];
  const soggy = mine ? Object.entries(item.receipts).filter(([, r]) => r.rain).map(([id]) => id) : item.rain ? [message.sender_id] : [];
  // Part of the scroll fell off on the way (event 'dropped'): some words are gone, not only wet.
  const holey = mine ? Object.values(item.receipts).some((r) => r.rain?.dropped) : !!item.rain?.dropped;
  const arrivedAt = !mine && item.flight ? item.flight.flight.arrivesAt : null;

  return (
    <div className={cx('animate-float-up flex flex-col', mine ? 'items-end' : 'items-start')}>
      <div className={cx('flex max-w-[85%] items-end gap-2 md:max-w-[75%]', mine && 'flex-row-reverse')}>
        {!mine && isGroup && (
          <Avatar tone={toneOf(message.sender_id)} size={32}>
            {senderName[0]?.toUpperCase()}
          </Avatar>
        )}
        <div
          className={cx(
            'min-w-0 rounded-3xl border-2 border-ink px-4 py-2.5 shadow-sticker-sm',
            mine ? 'rounded-br-md' : 'rounded-bl-md',
            flying ? 'border-dashed bg-white' : mine ? 'bg-sky' : 'bg-white',
          )}
        >
          {!mine && isGroup && <p className="font-display text-sm font-semibold text-sky-deep">{senderName}</p>}
          {item.replyPlaceholder && (
            <div className="mb-1.5 flex items-center gap-1.5 rounded-xl border-2 border-dashed border-ink/40 bg-paper px-2 py-1 text-xs text-ink-soft italic">
              <Icon name="bird" size={14} />
              replying to a message still in the air
            </div>
          )}
          {!item.replyPlaceholder && quote && (
            <div className="mb-1.5 rounded-xl border-l-4 border-ink/40 bg-paper px-2 py-1 text-xs text-ink-soft">
              {quote.who}: {quote.text}
            </div>
          )}
          <p className="text-[15px] leading-snug break-words whitespace-pre-wrap">
            <Body text={item.body} smudged={!mine && !!item.rain} />
          </p>
          <p className={cx('mt-1 text-[11px] font-semibold', mine && !flying ? 'text-ink/70' : 'text-ink-soft')}>
            <SentStamp sentAt={message.sent_at} tz={message.sender_tz} nowMs={nowMs} />
            {arrivedAt != null && ` · landed ${clockText(arrivedAt)}`}
          </p>
          {item.swap && (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-sky-deep">
              <Icon name="swap" size={13} stroke={2.4} /> {SWAP_LABEL}
            </p>
          )}
          {soggy.length > 0 && (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-sky-deep">
              <Icon name={holey ? 'question' : 'drop'} size={12} stroke={2.4} /> {holey ? 'arrived with bits missing' : 'arrived a bit soggy'}
              {mine && isGroup && ` (${soggy.map((id) => names[id] ?? 'Someone').join(', ')})`}
            </p>
          )}

          {flying && lead && (
            <div className="mt-2 space-y-2 border-t-2 border-dashed border-ink/20 pt-2">
              <Meter
                value={lead.progress}
                tone="sky"
                rider={<Pigeon size={26} skin={lead.skin} personality={lead.personality} flying={lead.flying} drone={lead.drone} />}
                className="mx-2 my-2"
                label="Flight progress"
              />
              <p className="flex items-center gap-1 text-xs font-bold text-ink-soft">
                <Icon name="bird" size={14} />
                <span>
                  {inFlightLine(lead.pigeonName, lead.town)} · ETA {lead.etaText} <span className="font-normal">(unless hawks)</span>
                </span>
              </p>
              <div className="flex gap-2">
                <Link
                  to={`/sky?flight=${lead.flightId}`}
                  className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-0.5 font-display text-xs font-semibold hover:bg-sky-soft"
                >
                  <Icon name="eye" size={14} /> Watch it fly
                </Link>
                {extras?.canUnsend && onUnsend && (
                  <button
                    type="button"
                    onClick={onUnsend}
                    className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-coral px-3 py-0.5 font-display text-xs font-semibold text-white hover:brightness-105"
                  >
                    <Icon name="siren" size={14} /> Unsend
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {mine && (
        <ReceiptTicks receipts={item.receipts} names={names} isGroup={isGroup} inAir={new Set(air.map((a) => a.toUser))} />
      )}
      {item.swap?.own && <SystemCard card={swapCard()} tone="sun" />}
      {mine &&
        extras?.lost.map((l) => (
          <SystemCard
            key={l.key}
            card={l.married ? marriedCard(l.person, l.town, l.pigeon) : lostCard(l.person, l.town, l.pigeon)}
            to={l.married ? '/loft' : l.followFlightId ? `/sky?flight=${l.followFlightId}` : '/sky'}
          />
        ))}
    </div>
  );
}
