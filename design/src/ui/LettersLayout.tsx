import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { durText, minsOf, useNow } from '../mock/clock';
import { CONVERSATIONS, MY_FLIGHTS, PIGEONS, USERS, naiveEtaMin, positionAt, type Conversation, type MockFlight } from '../mock/data';
import Pigeon from './Pigeon';
import { KIND_COLOR, KIND_LABEL, colorKey } from './SkyMap';
import Icon from './Icon';
import { Avatar, Chip, LinkButton, Meter, Squiggle, cx } from './kit';

export function AirCard({ f, nowMin, className }: { f: MockFlight; nowMin: number; className?: string }) {
  const p = positionAt(f, nowMin);
  const eta = naiveEtaMin(f, p);
  const key = colorKey(f);
  const stalled = p.state === 'stalled';
  return (
    <Link
      to={`/sky?flight=${f.id}`}
      className={cx('flex flex-col gap-2 rounded-3xl border-2 border-ink bg-white p-3 shadow-sticker transition hover:-translate-y-0.5', className)}
    >
      <div className="flex items-center gap-2">
        <div className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-ink bg-sky-soft">
          <Pigeon size={40} skin={f.skin} personality={f.personality} flying={p.state === 'flying'} />
        </div>
        <div className="min-w-0">
          <p className="truncate font-display font-semibold leading-tight">{f.pigeonName}</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs font-bold text-ink-soft">
            <span className="size-2.5 shrink-0 rounded-full border border-ink" style={{ background: KIND_COLOR[key] }} />
            {KIND_LABEL[key]}
          </p>
        </div>
      </div>
      <p className="truncate text-sm text-ink-soft">
        {f.fromLabel} → {f.toLabel}
      </p>
      <Meter value={p.frac} tone={f.kind === 'return' ? 'mint' : f.kind === 'wild' ? 'lilac' : f.mine ? 'sky' : 'bubblegum'} label="Progress" />
      <p className={cx('mt-auto flex items-center gap-1 truncate text-xs font-bold', stalled ? 'text-coral' : 'text-ink-soft')}>
        {stalled ? (
          <>
            {p.seg?.icon && <Icon name={p.seg.icon} size={14} />}
            <span className="truncate">{p.seg?.label}</span>
          </>
        ) : eta != null ? (
          `ETA ~${durText(eta)} (unless hawks)`
        ) : (
          '…'
        )}
      </p>
    </Link>
  );
}

function ConvAvatar({ c }: { c: Conversation }) {
  if (c.isGroup)
    return (
      <Avatar tone={c.tone} size={48}>
        <Icon name="users" size={22} />
      </Avatar>
    );
  const other = USERS[c.members.find((m) => m !== 'me') ?? 'me'];
  return (
    <Avatar tone={c.tone} size={48}>
      {other.name[0]}
    </Avatar>
  );
}

function ConvList() {
  return (
    <ul className="space-y-2.5">
      {CONVERSATIONS.map((c) => (
        <li key={c.id}>
          <NavLink
            to={`/chat/${c.id}`}
            className={({ isActive }) =>
              cx(
                'group flex items-center gap-3 rounded-3xl border-2 border-ink p-3 transition',
                isActive ? 'bg-sun shadow-sticker' : 'bg-white shadow-sticker-sm hover:-translate-y-0.5 hover:bg-sun-soft',
              )
            }
          >
            <ConvAvatar c={c} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <p className={cx('truncate font-display text-lg leading-tight', c.unread ? 'font-bold' : 'font-medium')}>{c.title}</p>
                <span className="ml-auto shrink-0 text-xs text-ink-soft">{c.lastAt}</span>
              </div>
              {c.typing ? (
                <p className="truncate text-sm italic text-sky-deep">
                  {c.title} was typing… <span className="text-ink-soft">({c.typing})</span>
                </p>
              ) : (
                <p className={cx('flex items-center gap-1 truncate text-sm', c.unread ? 'font-bold text-ink' : 'text-ink-soft')}>
                  {c.previewIcon && <Icon name={c.previewIcon} size={15} />}
                  <span className="truncate">{c.preview}</span>
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {c.myPigeonsOut > 0 && (
                  <Chip tone="sky">
                    <Icon name="bird" size={13} /> {c.myPigeonsOut} pigeon{c.myPigeonsOut === 1 ? '' : 's'} out
                  </Chip>
                )}
                {c.isGroup && (
                  <Chip tone="lilac">
                    <Icon name="users" size={13} /> {c.members.length}
                  </Chip>
                )}
                {c.id === 'mum' && (
                  <Chip tone="coral">
                    <Icon name="hawk" size={13} /> lost
                  </Chip>
                )}
                {c.id === 'jo' && (
                  <Chip tone="bubblegum">
                    <Icon name="globe" size={13} /> jet lag
                  </Chip>
                )}
              </div>
            </div>
            {c.unread > 0 && (
              <span className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink bg-coral font-display text-sm font-bold text-white">{c.unread}</span>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export default function LettersLayout() {
  const { pathname } = useLocation();
  const isInbox = pathname === '/inbox';
  const nowMin = minsOf(useNow(1000));
  const out = MY_FLIGHTS.filter((f) => {
    const s = positionAt(f, nowMin).state;
    return s === 'flying' || s === 'stalled';
  });
  const home = PIGEONS.filter((p) => p.status === 'home').length;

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
              {out.map((f) => (
                <AirCard key={f.id} f={f} nowMin={nowMin} className="w-60 shrink-0 snap-start" />
              ))}
              {out.length === 0 && <p className="text-ink-soft">Nobody out there. Quiet skies.</p>}
            </div>
          </section>
          <h2 className="text-xl font-bold">Conversations</h2>
        </div>

        {/* Desktop: compact header */}
        <div className="sticky top-0 z-10 hidden items-center gap-3 border-b-2 border-ink bg-paper px-4 py-3 lg:flex">
          <h1 className="text-2xl font-bold">Letters</h1>
          <LinkButton to="/new" tone="coral" size="sm" className="ml-auto">
            <Icon name="pen" size={16} /> New letter
          </LinkButton>
        </div>

        <div className="mx-auto w-full max-w-3xl px-4 pt-3 pb-6 md:px-8 lg:max-w-none lg:px-4 lg:pt-4">
          <ConvList />
        </div>
      </aside>

      <div className={cx('h-full min-w-0 flex-1 overflow-y-auto', isInbox ? 'hidden lg:block' : 'block')}>
        <Outlet />
      </div>
    </div>
  );
}
