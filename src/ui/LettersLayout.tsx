import { useMemo } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useConversations, useMyFlights, usePigeons, usePigeonStatuses, useSession, useUsers, type ConversationSummary, type FlightRec, type PigeonRow, type UserRow } from '../api/contract';
import { useNow } from '../clock';
import { positionAt, type EventKind } from '../engine';
import { eventText } from '../copy/templates';
import { TEXT_KIND } from '../components/letters/helpers';
import Pigeon from './Pigeon';
import Icon, { type IconName } from './Icon';
import { Avatar, Chip, LinkButton, Meter, Squiggle, cx } from './kit';
import { FLIGHT_COLOR, FLIGHT_LABEL, flightColorKey, skinOf, type Tone } from './meta';
import { clockText, dayText, durText } from './time';

const stallIcon = (e: EventKind | undefined): IconName => (e ? eventText({ kind: TEXT_KIND[e] }).icon : 'pin');

/** True while a flight is in the air (flying, stalled or on a detour). */
export function isInAir(rec: FlightRec, nowMs: number): boolean {
  const s = positionAt(rec.flight, nowMs).state;
  return s === 'flying' || s === 'stalled' || s === 'detour';
}

export interface AirCardProps {
  /** One of MY flights (a flight of one of my pigeons). Never pass another person's flight. */
  rec: FlightRec;
  pigeon: PigeonRow | undefined;
  /** Virtual ms. */
  nowMs: number;
  fromLabel?: string;
  toLabel?: string;
  className?: string;
}

/** A card for a pigeon in the air. The ETA is naive (distance over base speed) and never the true arrives_at. */
export function AirCard({ rec, pigeon, nowMs, fromLabel, toLabel, className }: AirCardProps) {
  const { flight } = rec;
  const p = positionAt(flight, nowMs);
  const frac = flight.distanceKm > 0 ? Math.min(1, p.km / flight.distanceKm) : 0;
  const etaMin = pigeon ? (Math.max(0, flight.distanceKm - p.km) * 60) / Math.max(pigeon.base_speed_kmh, 1) : null;
  const stalled = p.state === 'stalled' || p.state === 'detour';
  const key = flightColorKey(flight.kind, true);
  const tone: Tone = flight.kind === 'return' ? 'mint' : flight.kind === 'wild' ? 'lilac' : 'sky';
  return (
    <Link
      to={`/sky?flight=${flight.id}`}
      className={cx('flex flex-col gap-2 rounded-3xl border-2 border-ink bg-white p-3 shadow-sticker transition hover:-translate-y-0.5', className)}
    >
      <div className="flex items-center gap-2">
        <div className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-ink bg-sky-soft">
          {pigeon ? <Pigeon size={40} skin={skinOf(pigeon)} personality={pigeon.personality} flying={p.state === 'flying'} /> : <Icon name="bird" size={24} />}
        </div>
        <div className="min-w-0">
          <p className="truncate font-display font-semibold leading-tight">{pigeon?.name ?? 'A pigeon'}</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs font-bold text-ink-soft">
            <span className="size-2.5 shrink-0 rounded-full border border-ink" style={{ background: FLIGHT_COLOR[key] }} />
            {FLIGHT_LABEL[key]}
          </p>
        </div>
      </div>
      {(fromLabel || toLabel) && (
        <p className="truncate text-sm text-ink-soft">
          {fromLabel ?? '…'} → {toLabel ?? '…'}
        </p>
      )}
      <Meter value={frac} tone={tone} label="Progress" />
      <p className={cx('mt-auto flex items-center gap-1 truncate text-xs font-bold', stalled ? 'text-coral' : 'text-ink-soft')}>
        {stalled && p.label ? (
          <>
            <Icon name={stallIcon(flight.timeline[p.segmentIndex]?.event)} size={14} />
            <span className="truncate">{p.label}</span>
          </>
        ) : etaMin != null ? (
          `ETA ~${durText(etaMin)} (unless hawks)`
        ) : (
          '…'
        )}
      </p>
    </Link>
  );
}

/** Title of a conversation: its title, else the other members' names. */
export function conversationTitle(c: ConversationSummary, myId: string | null): string {
  if (c.conversation.title) return c.conversation.title;
  const others = c.members.filter((m) => m.id !== myId).map((m) => m.username);
  return others.length ? others.join(', ') : 'Just you';
}

const TONES: Tone[] = ['sun', 'sky', 'mint', 'bubblegum', 'lilac'];
export const toneOf = (id: string): Tone => TONES[[...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % TONES.length];

function whenText(ms: number, nowMs: number): string {
  return dayText(ms) === dayText(nowMs) ? clockText(ms) : `${dayText(ms)} ${clockText(ms)}`;
}

function ConvAvatar({ c, myId, tone }: { c: ConversationSummary; myId: string | null; tone: Tone }) {
  if (c.conversation.is_group)
    return (
      <Avatar tone={tone} size={48}>
        <Icon name="users" size={22} />
      </Avatar>
    );
  const other = c.members.find((m) => m.id !== myId);
  return (
    <Avatar tone={tone} size={48}>
      {(other?.username ?? '?')[0].toUpperCase()}
    </Avatar>
  );
}

function ConvList({ convs, myId, outByConv, nowMs }: { convs: ConversationSummary[]; myId: string | null; outByConv: Map<string, number>; nowMs: number }) {
  return (
    <ul className="space-y-2.5">
      {convs.map((c) => {
        const id = c.conversation.id;
        const title = conversationTitle(c, myId);
        const others = c.members.filter((m) => m.id !== myId);
        const out = outByConv.get(id) ?? 0;
        // TODO(port): no unread count and no message preview in ConversationSummary. Show the other places instead.
        const sub = c.conversation.is_group ? others.map((m) => m.username).join(', ') : (others[0]?.home_label ?? '');
        return (
          <li key={id}>
            <NavLink
              to={`/chat/${id}`}
              className={({ isActive }) =>
                cx(
                  'group flex items-center gap-3 rounded-3xl border-2 border-ink p-3 transition',
                  isActive ? 'bg-sun shadow-sticker' : 'bg-white shadow-sticker-sm hover:-translate-y-0.5 hover:bg-sun-soft',
                )
              }
            >
              <ConvAvatar c={c} myId={myId} tone={toneOf(id)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <p className="truncate font-display text-lg leading-tight font-medium">{title}</p>
                  {c.lastMessageAt != null && <span className="ml-auto shrink-0 text-xs text-ink-soft">{whenText(c.lastMessageAt, nowMs)}</span>}
                </div>
                <p className="truncate text-sm text-ink-soft">{sub}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {out > 0 && (
                    <Chip tone="sky">
                      <Icon name="bird" size={13} /> {out} pigeon{out === 1 ? '' : 's'} out
                    </Chip>
                  )}
                  {c.conversation.is_group && (
                    <Chip tone="lilac">
                      <Icon name="users" size={13} /> {c.members.length}
                    </Chip>
                  )}
                </div>
              </div>
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

/** My pigeons, the flights of mine that are in the air, and the home towns of the people on them. */
export function useAirFlights() {
  const nowMs = useNow(1000);
  const pigeons = usePigeons();
  const flights = useMyFlights();
  const statuses = usePigeonStatuses();

  const pigeonById = useMemo(() => new Map(pigeons.data.map((p) => [p.id, p])), [pigeons.data]);
  // Only my own flights: the flight must use one of my pigeons.
  const mine = useMemo(() => flights.data.filter((r) => r.flight.pigeonId != null && pigeonById.has(r.flight.pigeonId)), [flights.data, pigeonById]);
  const out = mine.filter((r) => isInAir(r, nowMs));

  const userIds = useMemo(() => out.flatMap((r) => [r.meta.fromUser, r.meta.toUser].filter((x): x is string => !!x)), [out]);
  const users = useUsers(userIds);
  const userById = useMemo(() => new Map<string, UserRow>(users.data.map((u) => [u.id, u])), [users.data]);
  const placeOf = (id: string | null) => (id ? userById.get(id)?.home_label : undefined);
  const home = statuses.data.filter((p) => p.status === 'home').length;
  return { nowMs, out, pigeonById, placeOf, home };
}

/** Letters pages: the list of conversations on the left, the open page (outlet) on the right. */
export default function LettersLayout() {
  const { pathname } = useLocation();
  const isInbox = pathname === '/inbox';
  const session = useSession();
  const myId = session.userId;
  const convs = useConversations();
  const { nowMs, out, pigeonById, placeOf, home } = useAirFlights();

  const outByConv = new Map<string, number>();
  for (const r of out) if (r.meta.conversationId) outByConv.set(r.meta.conversationId, (outByConv.get(r.meta.conversationId) ?? 0) + 1);

  const sorted = [...convs.data].sort(
    (a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0) || b.conversation.created_at.localeCompare(a.conversation.created_at),
  );
  const list = (
    <>
      {convs.error && (
        <p role="alert" className="mb-3 rounded-2xl border-2 border-ink bg-coral-soft p-3 text-sm">
          The wind scattered your chats. They did not load: {convs.error.message}
        </p>
      )}
      {convs.loading && <p className="text-sm text-ink-soft">Sorting the post…</p>}
      {!convs.loading && !convs.error && sorted.length === 0 && (
        <p className="rounded-3xl border-2 border-dashed border-ink p-6 text-center text-sm text-ink-soft">No chats yet. Find a friend and send your first pigeon.</p>
      )}
      <ConvList convs={sorted} myId={myId} outByConv={outByConv} nowMs={nowMs} />
    </>
  );

  return (
    <div className="flex h-full">
      <aside
        className={cx(
          'h-full shrink-0 flex-col overflow-y-auto lg:flex lg:w-[340px] lg:border-r-2 lg:border-ink lg:bg-paper-2/50',
          isInbox ? 'flex w-full' : 'hidden',
        )}
      >
        {/* Mobile and tablet: full page header and the air strip */}
        <div className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-6 md:px-8 lg:hidden">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold md:text-4xl">Letters</h1>
              <Squiggle />
              <p className="mt-2 text-ink-soft">
                {out.length} out · {home} at home
              </p>
            </div>
            <LinkButton to="/new" tone="coral" size="lg">
              <Icon name="pen" size={20} /> New letter
            </LinkButton>
          </header>
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xl font-bold">Up in the air</h2>
              <Link to="/sky" className="text-sm font-bold text-sky-deep underline decoration-2 underline-offset-2">
                Open the sky →
              </Link>
            </div>
            <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 items-stretch gap-4 overflow-x-auto px-4 pt-1 pb-3 md:-mx-8 md:scroll-px-8 md:px-8">
              {out.map((r) => (
                <AirCard
                  key={r.flight.id}
                  rec={r}
                  pigeon={r.flight.pigeonId ? pigeonById.get(r.flight.pigeonId) : undefined}
                  nowMs={nowMs}
                  fromLabel={placeOf(r.meta.fromUser)}
                  toLabel={placeOf(r.meta.toUser)}
                  className="w-60 shrink-0 snap-start"
                />
              ))}
              {out.length === 0 && <p className="text-ink-soft">Nobody out there. Quiet skies.</p>}
            </div>
          </section>
          <h2 className="text-xl font-bold">Correspondence</h2>
        </div>

        {/* Desktop: compact header */}
        <div className="sticky top-0 z-10 hidden items-center gap-3 border-b-2 border-ink bg-paper px-4 py-3 lg:flex">
          <h1 className="text-2xl font-bold">Letters</h1>
          <LinkButton to="/new" tone="coral" size="sm" className="ml-auto">
            <Icon name="pen" size={16} /> New letter
          </LinkButton>
        </div>

        <div className="mx-auto w-full max-w-3xl px-4 pt-3 pb-6 md:px-8 lg:max-w-none lg:px-4 lg:pt-4">{list}</div>
      </aside>

      {/* The third pane (people and pigeons) belongs to the chat page, inside this outlet. */}
      <div className={cx('h-full min-w-0 flex-1 overflow-y-auto', isInbox ? 'hidden lg:block' : 'block')}>
        <Outlet />
      </div>
    </div>
  );
}
