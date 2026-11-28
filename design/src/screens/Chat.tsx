import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { durText, minsOf, useNow } from '../mock/clock';
import { CHATS, CONVERSATIONS, ME, MY_FLIGHTS, PIGEONS, STATUS, USERS, flightById, kmTo, positionAt, type ChatItem, type Pigeon as PigeonT, type ReceiptState } from '../mock/data';
import { chaseToast, eventText, inFlightLine, tookOffToast, unsendFailLine, unsendTargetLine, weightOf } from '../copy/templates';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { useToast } from '../ui/Shell';
import SkyMap, { KIND_LABEL, colorKey } from '../ui/SkyMap';
import { Avatar, Button, Card, Chip, IconButton, Meter, TONE_SOFT, cx } from '../ui/kit';

type Msg = Extract<ChatItem, { t: 'msg' }>;

const RECEIPT: Record<ReceiptState, { icon: IconName; text: string; cls: string }> = {
  in_flight: { icon: 'bird', text: 'in flight', cls: 'text-sky-deep' },
  no_news: { icon: 'hourglass', text: 'no news yet', cls: 'text-ink-soft' },
  delivered: { icon: 'check', text: 'delivered', cls: 'text-ink-soft' },
  seen: { icon: 'checks', text: 'Seen', cls: 'text-mint' },
  lost: { icon: 'hawk', text: 'lost', cls: 'text-coral' },
  intercepted: { icon: 'target', text: 'intercepted', cls: 'text-lilac' },
};

function ReceiptLabel({ state }: { state: ReceiptState }) {
  const r = RECEIPT[state];
  return (
    <span className="inline-flex items-center gap-1">
      <Icon name={r.icon} size={14} stroke={2.4} />
      {r.text}
    </span>
  );
}

/** Draws ███ runs as smudged ink. */
function Body({ text, smudged }: { text: string; smudged?: boolean }) {
  if (!smudged) return <>{text}</>;
  return (
    <>
      {text.split(/(█+)/).map((part, i) =>
        part.startsWith('█') ? (
          <span key={i} className="smudge" title="Rain got to this word">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function SentStamp({ m }: { m: Msg }) {
  const [real, setReal] = useState(false);
  if (!m.bodyClock) return <span>sent {m.sent}</span>;
  return (
    <button
      className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-2"
      onClick={() => setReal((r) => !r)}
      title="The pigeon’s body clock. Tap for the real time."
    >
      {real ? (
        `sent ${m.bodyClock.real}`
      ) : (
        <>
          sent {m.sent} <Icon name="clock" size={12} stroke={2.4} />
        </>
      )}
    </button>
  );
}

function Sticker({ icon, children, className }: { icon: IconName; children: string; className: string }) {
  return (
    <span className={cx('z-10 -mb-2 ml-3 inline-flex items-center gap-1 rounded-full border-2 border-ink px-2 py-0.5 font-display text-xs font-bold shadow-sticker-sm', className)}>
      <Icon name={icon} size={13} stroke={2.4} />
      {children}
    </span>
  );
}

function Bubble({ m, isGroup, onUnsend }: { m: Msg; isGroup: boolean; onUnsend: () => void }) {
  const flyer = m.inFlight ? PIGEONS.find((p) => p.name === m.inFlight?.pigeon) : undefined;
  const mine = m.from === ME;
  const who = USERS[m.from];
  const flying = !!m.inFlight;
  return (
    <div className={cx('animate-float-up flex flex-col', mine ? 'items-end' : 'items-start')}>
      {m.swapped && (
        <Sticker icon="swap" className="rotate-[2deg] bg-lilac text-white">
          swapped scroll
        </Sticker>
      )}
      <div className={cx('flex max-w-[85%] items-end gap-2 md:max-w-[75%]', mine && 'flex-row-reverse')}>
        {!mine && isGroup && (
          <Avatar tone={who.tone} size={32}>
            {who.name[0]}
          </Avatar>
        )}
        <div
          className={cx(
            'min-w-0 rounded-3xl border-2 border-ink px-4 py-2.5 shadow-sticker-sm',
            mine ? 'rounded-br-md' : 'rounded-bl-md',
            flying ? 'border-dashed bg-white' : mine ? 'bg-sky' : m.swapped ? 'bg-lilac-soft' : 'bg-white',
          )}
        >
          {!mine && isGroup && <p className="font-display text-sm font-semibold text-sky-deep">{who.name}</p>}
          {m.reply && 'placeholder' in m.reply && (
            <div className="mb-1.5 flex items-center gap-1.5 rounded-xl border-2 border-dashed border-ink/40 bg-paper px-2 py-1 text-xs italic text-ink-soft">
              <Icon name="bird" size={14} />
              replying to a message still in the air
            </div>
          )}
          {m.reply && 'quote' in m.reply && (
            <div className="mb-1.5 rounded-xl border-l-4 border-ink/40 bg-paper px-2 py-1 text-xs text-ink-soft">
              {m.reply.who}: {m.reply.quote}
            </div>
          )}
          <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">
            <Body text={m.body} smudged={!!m.smudged} />
          </p>
          <p className={cx('mt-1 text-[11px] font-semibold', mine && !flying ? 'text-ink/70' : 'text-ink-soft')}>
            <SentStamp m={m} />
            {m.landed && ` · landed ${m.landed}`}
          </p>
          {m.smudged && (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-sky-deep">
              <Icon name="drop" size={12} stroke={2.4} /> arrived a bit soggy
            </p>
          )}

          {flying && m.inFlight && (
            <div className="mt-2 space-y-2 border-t-2 border-dashed border-ink/20 pt-2">
              <Meter value={m.inFlight.pct / 100} tone="sky" rider={<Pigeon size={26} skin={flyer?.skin} personality={flyer?.personality} flying />} className="mx-2 my-2" label="Flight progress" />
              <p className="flex items-center gap-1 text-xs font-bold text-ink-soft">
                <Icon name="bird" size={14} />
                <span>
                  {inFlightLine(m.inFlight.pigeon, m.inFlight.town)} · ETA {m.inFlight.eta} <span className="font-normal">(unless hawks)</span>
                </span>
              </p>
              <div className="flex gap-2">
                <Link to={`/sky?flight=${m.inFlight.flightId}`} className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-0.5 font-display text-xs font-semibold hover:bg-sky-soft">
                  <Icon name="eye" size={14} /> Watch
                </Link>
                <button onClick={onUnsend} className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-coral px-3 py-0.5 font-display text-xs font-semibold text-white hover:brightness-105">
                  <Icon name="siren" size={14} /> Unsend
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {mine && m.receipt && (
        <p className={cx('mt-1 mr-2 text-xs font-bold', RECEIPT[m.receipt].cls)}>
          <ReceiptLabel state={m.receipt} />
          {m.receiptNote && <span className="ml-1 font-normal italic text-ink-soft">· {m.receiptNote}</span>}
        </p>
      )}
      {mine && m.groupReceipts && (
        <div className="mt-1 mr-2 flex flex-wrap justify-end gap-1">
          {m.groupReceipts.map((r) => (
            <Chip key={r.who} tone={r.state === 'seen' ? 'mint' : r.state === 'in_flight' ? 'sky' : 'paper'}>
              {r.who}: <ReceiptLabel state={r.state} />
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

function SystemCard({ item }: { item: Extract<ChatItem, { t: 'system' }> }) {
  return (
    <div className="animate-pop mx-auto my-2 w-full max-w-md">
      <div className={cx('flex flex-col items-center rounded-3xl border-2 border-ink p-4 text-center shadow-sticker', TONE_SOFT[item.tone])}>
        <span className="grid size-12 place-items-center rounded-full border-2 border-ink bg-white">
          <Icon name={item.icon} size={28} />
        </span>
        <p className="mt-2 font-display text-lg font-semibold leading-tight">{item.text}</p>
        {item.sub && <p className="mt-1 text-sm text-ink-soft">{item.sub}</p>}
        {item.action && (
          <Link to={item.action.to} className="mt-3 inline-block rounded-full border-2 border-ink bg-white px-4 py-1 font-display text-sm font-semibold shadow-sticker-sm hover:-translate-y-0.5">
            {item.action.label} →
          </Link>
        )}
      </div>
    </div>
  );
}

function Typing({ who, ago }: { who: string; ago: string }) {
  return (
    <div className="flex items-end gap-2">
      <div className="flex items-center gap-2 rounded-3xl rounded-bl-md border-2 border-dashed border-ink bg-white px-4 py-3">
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="animate-blink size-2 rounded-full bg-ink" style={{ animationDelay: `${i * 0.2}s` }} />
          ))}
        </span>
      </div>
      <p className="pb-1 text-xs italic text-ink-soft">
        {who} was typing… <b>({ago})</b>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- compose

const weight = weightOf;
const payloadMult = (chars: number) => 1 - 0.35 * Math.min(1, Math.max(0, (chars - 40) / 240));

function Compose({ km, recipients, onSend }: { km: number; recipients: string[]; onSend: (body: string, pigeons: PigeonT[]) => void }) {
  const [body, setBody] = useState('');
  const [picked, setPicked] = useState<string[]>(['p1']);
  const chars = body.length;
  const w = weight(chars);
  const pigeons = PIGEONS.filter((p) => picked.includes(p.id));
  const lead = pigeons[0];
  const speed = lead ? lead.speedKmh * payloadMult(chars) * (1 - 0.25 * lead.hunger) : 0;
  const etaMin = lead ? (km / speed) * 60 : null;
  const need = recipients.length;
  const free = PIGEONS.filter((p) => p.status === 'home');
  const short = need > free.length;
  const ready = chars > 0 && picked.length === need;

  const toggle = (id: string) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-need)));

  return (
    <form
      className="border-t-2 border-ink bg-paper-2/70 p-3 md:p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onSend(body, pigeons);
        setBody('');
      }}
    >
      <div className="mx-auto max-w-3xl space-y-2">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
          <span className="shrink-0 font-display text-sm font-semibold text-ink-soft">Pigeon{need > 1 ? 's' : ''}:</span>
          {PIGEONS.map((p) => {
            const busy = p.status !== 'home';
            const on = picked.includes(p.id);
            return (
              <button
                type="button"
                key={p.id}
                disabled={busy}
                onClick={() => toggle(p.id)}
                title={busy ? STATUS[p.status].label : `${p.speedKmh} km/h`}
                className={cx(
                  'flex shrink-0 items-center gap-1 rounded-full border-2 py-0.5 pr-3 pl-1 font-display text-sm font-semibold transition',
                  on ? 'border-ink bg-sun shadow-sticker-sm' : 'border-ink/30 bg-white',
                  busy && 'opacity-45',
                )}
              >
                <Pigeon size={26} skin={p.skin} personality={p.personality} mood={busy ? 'sleepy' : 'happy'} />
                {p.name}
                {busy && <Icon name={STATUS[p.status].icon} size={14} />}
              </button>
            );
          })}
        </div>
        {short && (
          <p role="alert" className="rounded-2xl border-2 border-ink bg-sun-soft px-3 py-1.5 text-sm font-semibold">
            You need {need} pigeons at home and have {free.length}.{' '}
            <Link to="/loft" className="inline-flex items-center gap-1 underline">
              Try breadcrumbs? <Icon name="bread" size={14} />
            </Link>
          </p>
        )}
        <div className="flex items-end gap-2">
          <div className="scroll-paper relative flex-1 rounded-3xl border-2 border-ink shadow-sticker-sm">
            <textarea
              value={body}
              maxLength={280}
              rows={2}
              onChange={(e) => setBody(e.target.value.slice(0, 280))}
              placeholder="Write on the scroll…"
              className="block w-full resize-none bg-transparent px-4 pt-2.5 pb-1 text-[15px] leading-7 outline-none placeholder:text-ink-soft/70"
              aria-label="Message"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2 text-xs font-bold">
              <span className={cx('inline-flex items-center gap-1 rounded-full border-2 border-ink px-2 py-0.5', TONE_SOFT[w.tone])}>
                <Icon name={w.icon} size={13} stroke={2.4} /> {w.label}
              </span>
              <span className={cx('tabular-nums', chars >= 280 ? 'text-coral' : 'text-ink-soft')}>{chars}/280</span>
              {chars >= 280 && <em className="text-coral">that’s the whole scroll</em>}
              <span className="ml-auto text-ink-soft">
                {etaMin != null ? (
                  <>
                    ETA <b className="text-ink tabular-nums">{durText(etaMin)}</b> · {Math.round(speed)} km/h
                  </>
                ) : (
                  'Pick a pigeon for an ETA'
                )}
              </span>
            </div>
          </div>
          <Button type="submit" tone="coral" size="lg" disabled={!ready} className="shrink-0 !px-4" aria-label="Send by pigeon">
            <Icon name="send" size={20} />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- unsend sheet

function UnsendSheet({ msg, people, onClose, onLaunch }: { msg: Msg; people: string[]; onClose: () => void; onLaunch: (chaser: string) => void }) {
  const nowMin = minsOf(useNow(1000));
  const f = flightById(msg.inFlight?.flightId ?? '');
  const target = PIGEONS.find((p) => p.flightId === f?.id);
  const pos = f ? positionAt(f, nowMin) : null;
  const gapKm = f && pos ? Math.round(pos.frac * f.distanceKm) : 0;
  const stall = pos?.state === 'stalled' && pos.seg?.event ? eventText(pos.seg.event) : null;
  const targetSpeed = target?.speedKmh ?? 80;
  const chasers = PIGEONS.filter((p) => p.status === 'home');
  const [pick, setPick] = useState(chasers[0]?.id);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 p-0 md:items-center md:p-6" onClick={onClose}>
      <div
        className="animate-float-up w-full max-w-lg rounded-t-[2rem] border-2 border-ink bg-paper p-5 shadow-sticker-lg md:rounded-[2rem]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsend-title"
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-ink/30 md:hidden" />
        <div className="flex items-start gap-3">
          <span className="animate-wiggle grid size-12 shrink-0 place-items-center rounded-full border-2 border-ink bg-coral text-white">
            <Icon name="siren" size={26} />
          </span>
          <div>
            <h2 id="unsend-title" className="text-2xl font-bold">Unsend?</h2>
            <p className="text-ink-soft">You cannot delete a pigeon. You can chase it.</p>
          </div>
        </div>

        <Card tone="sky" className="mt-4 p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Chasing</p>
          <div className="mt-1 flex items-center gap-3">
            <Pigeon size={44} skin={target?.skin} personality={target?.personality} flying={pos?.state === 'flying'} />
            <div className="min-w-0">
              <p className="font-display font-semibold">
                {target?.name ?? 'Your pigeon'} · {targetSpeed} km/h
              </p>
              <p className="truncate text-sm text-ink-soft">“{msg.body}”</p>
              <p className="flex items-center gap-1 text-xs font-bold text-coral">
                {stall && <Icon name={stall.icon} size={14} />} {unsendTargetLine(gapKm, stall)}
              </p>
            </div>
          </div>
        </Card>

        <p className="mt-4 mb-2 font-display font-semibold">Send someone faster</p>
        <div className="space-y-2">
          {PIGEONS.map((p) => {
            const free = p.status === 'home';
            const urgent = Math.round(p.speedKmh * 1.25);
            return (
              <label
                key={p.id}
                className={cx(
                  'flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-2 transition',
                  pick === p.id ? 'border-ink bg-sun-soft shadow-sticker-sm' : 'border-ink/20 bg-white',
                  !free && 'cursor-not-allowed opacity-45',
                )}
              >
                <input type="radio" name="chaser" className="sr-only" disabled={!free} checked={pick === p.id} onChange={() => setPick(p.id)} />
                <Pigeon size={36} skin={p.skin} personality={p.personality} mood={free ? 'happy' : 'sleepy'} />
                <div className="min-w-0 flex-1">
                  <p className="font-display font-semibold">{p.name}</p>
                  <p className="flex items-center gap-1 text-xs text-ink-soft">
                    {free ? (
                      `${urgent} km/h when rushed`
                    ) : (
                      <>
                        <Icon name={STATUS[p.status].icon} size={12} /> {STATUS[p.status].label}
                      </>
                    )}
                  </p>
                </div>
                {free && <Chip tone={urgent > targetSpeed ? 'mint' : 'sun'}>{urgent > targetSpeed ? 'can catch up' : 'only if it stops'}</Chip>}
              </label>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-ink-soft">
          {unsendFailLine(people)}
        </p>
        <div className="mt-4 flex gap-2">
          <Button tone="paper" onClick={onClose} className="flex-1">
            Let it go
          </Button>
          <Button tone="coral" onClick={() => onLaunch(PIGEONS.find((p) => p.id === pick)?.name ?? 'Your pigeon')} className="flex-[2]" disabled={!pick}>
            <Icon name="send" size={18} /> Chase it
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- info rail (xl)

function InfoRail({ others, convId }: { others: string[]; convId: string }) {
  const nowMin = minsOf(useNow(1000));
  const mine = MY_FLIGHTS.filter((f) => f.conversationId === convId);
  return (
    <aside className="hidden h-full w-[300px] shrink-0 flex-col gap-5 overflow-y-auto border-l-2 border-ink bg-paper-2/60 p-4 xl:flex">
      <section>
        <h2 className="mb-2 font-display text-sm font-bold tracking-wide text-ink-soft uppercase">Who’s here</h2>
        <ul className="space-y-2">
          {others.map((id) => {
            const u = USERS[id];
            const km = kmTo(id);
            return (
              <li key={id} className="flex items-center gap-3 rounded-2xl border-2 border-ink bg-white p-2 shadow-sticker-sm">
                <Avatar tone={u.tone} size={40}>
                  {u.name[0]}
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate font-display font-semibold leading-tight">{u.name}</p>
                  <p className="text-xs text-ink-soft">
                    {u.homeLabel} · {km.toLocaleString('en-GB')} km · ~{durText((km / 80) * 60)} by pigeon
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-display text-sm font-bold tracking-wide text-ink-soft uppercase">Your pigeons here</h2>
        {mine.length === 0 ? (
          <p className="rounded-2xl border-2 border-dashed border-ink/30 p-3 text-sm text-ink-soft">None of yours are out.</p>
        ) : (
          <>
            <ul className="space-y-2">
              {mine.map((f) => {
                const p = positionAt(f, nowMin);
                return (
                  <li key={f.id}>
                    <Link to={`/sky?flight=${f.id}`} className="block rounded-2xl border-2 border-ink bg-white p-2.5 shadow-sticker-sm transition hover:-translate-y-0.5">
                      <div className="flex items-center gap-2">
                        <Pigeon size={32} skin={f.skin} personality={f.personality} flying={p.state === 'flying'} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display font-semibold leading-tight">{f.pigeonName}</p>
                          <p className="truncate text-xs font-bold text-ink-soft">
                            {KIND_LABEL[colorKey(f)]} · {p.state === 'stalled' && p.seg?.label ? p.seg.label : p.state}
                          </p>
                        </div>
                      </div>
                      <Meter value={p.frac} tone="sky" label="Progress" className="mt-2" />
                    </Link>
                  </li>
                );
              })}
            </ul>
            <SkyMap flights={mine} compact crop nowMin={nowMin} clouds={false} className="mt-3 aspect-[4/3] rounded-2xl border-2 border-ink shadow-sticker-sm" />
          </>
        )}
      </section>
    </aside>
  );
}

// ---------------------------------------------------------------- page

export default function Chat() {
  const { id = 'sam' } = useParams();
  const navigate = useNavigate();
  const push = useToast();
  const conv = CONVERSATIONS.find((c) => c.id === id) ?? CONVERSATIONS[0];
  const others = conv.members.filter((m) => m !== ME);
  const km = useMemo(() => Math.max(...others.map(kmTo)), [others]);
  const [extra, setExtra] = useState<Msg[]>([]);
  const [unsend, setUnsend] = useState<Msg | null>(null);
  const items: ChatItem[] = [...(CHATS[conv.id] ?? []), ...extra];
  const place = conv.isGroup ? `${others.length + 1} lofts` : USERS[others[0]].homeLabel;

  return (
    <div className="flex h-full">
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b-2 border-ink bg-paper px-3 py-2 md:px-6">
        <IconButton label="Back" onClick={() => navigate('/inbox')} className="lg:hidden">
          ←
        </IconButton>
        <Avatar tone={conv.tone} size={44}>
          {conv.isGroup ? <Icon name="users" size={22} /> : USERS[others[0]].name[0]}
        </Avatar>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl leading-tight font-semibold">{conv.title}</h1>
          <p className="truncate text-xs font-semibold text-ink-soft">
            {place} · {km.toLocaleString('en-GB')} km · ~{durText((km / 80) * 60)} by pigeon
          </p>
        </div>
        <Link to="/sky" aria-label="Open the sky map" className="grid size-10 place-items-center rounded-full border-2 border-ink bg-white shadow-sticker-sm">
          <Icon name="map" size={20} />
        </Link>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-3 py-5 md:px-6">
          {items.map((item, i) => {
            if (item.t === 'day')
              return (
                <div key={i} className="my-1 flex items-center gap-3 text-xs font-bold uppercase tracking-widest text-ink-soft">
                  <span className="h-0.5 flex-1 rounded bg-ink/15" />
                  {item.label}
                  <span className="h-0.5 flex-1 rounded bg-ink/15" />
                </div>
              );
            if (item.t === 'system') return <SystemCard key={i} item={item} />;
            if (item.t === 'typing') return <Typing key={i} who={item.who} ago={item.ago} />;
            return <Bubble key={item.id} m={item} isGroup={conv.isGroup} onUnsend={() => setUnsend(item)} />;
          })}
        </div>
      </div>

      <Compose
        km={km}
        recipients={others}
        onSend={(body, pigeons) => {
          setExtra((x) => [
            ...x,
            {
              t: 'msg',
              id: `new-${x.length}`,
              from: ME,
              body,
              sent: 'just now',
              receipt: 'in_flight',
              inFlight: { flightId: 'f1', pigeon: pigeons[0].name, town: USERS[ME].homeLabel, pct: 2, eta: `~${durText((km / pigeons[0].speedKmh) * 60)}` },
            },
          ]);
          push({ icon: <Pigeon size={34} skin={pigeons[0].skin} personality={pigeons[0].personality} flying />, ...tookOffToast(pigeons[0].name, km), tone: 'sky' });
        }}
      />

      {unsend && (
        <UnsendSheet
          msg={unsend}
          people={others.map((o) => USERS[o].name)}
          onClose={() => setUnsend(null)}
          onLaunch={(chaser) => {
            const target = PIGEONS.find((p) => p.flightId === unsend.inFlight?.flightId);
            setUnsend(null);
            push({ icon: <Icon name="siren" size={28} />, ...chaseToast(chaser, target?.name ?? 'your pigeon'), tone: 'coral' });
            navigate('/sky?race=1&flight=f7');
          }}
        />
      )}
    </div>
    <InfoRail others={others} convId={conv.id} />
    </div>
  );
}
