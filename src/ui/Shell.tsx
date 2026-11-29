import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { useEggSweeper, useLureSweeper, useReturnSweeper, useSeedBalance, useSession } from '../api/contract';
import { eggHatchedToast, lureLostToast, wildArrivedToast } from '../copy/templates';
import { PERSONALITY } from './meta';
import { useNow } from '../clock';
import ErrorBoundary from '../app/ErrorBoundary';
import { clockText, dayText } from './time';
import Icon, { type IconName } from './Icon';
import LogoutButton from './LogoutButton';
import Pigeon from './Pigeon';
import { SeedPill, cx } from './kit';

// ---------------------------------------------------------------- toasts

export interface Toast {
  id: number;
  icon: ReactNode;
  title: string;
  body?: string;
  tone?: 'mint' | 'coral' | 'sky' | 'sun' | 'lilac';
}

const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

const TOAST_BG = { mint: 'bg-mint-soft', coral: 'bg-coral-soft', sky: 'bg-sky-soft', sun: 'bg-sun-soft', lilac: 'bg-lilac-soft' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++seq.current;
    setToasts((all) => [...all.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 5200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'animate-float-up pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border-2 border-ink p-3 shadow-sticker',
              TOAST_BG[t.tone ?? 'mint'],
            )}
          >
            <div className="shrink-0 text-2xl">{t.icon}</div>
            <div className="min-w-0">
              <p className="font-display font-semibold leading-tight">{t.title}</p>
              {t.body && <p className="text-sm text-ink-soft">{t.body}</p>}
            </div>
            <button className="ml-auto text-ink-soft hover:text-ink" aria-label="Dismiss" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
              <Icon name="close" size={18} stroke={2.4} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- warp

export function SkyClock({ className }: { className?: string }) {
  const now = useNow(500);
  return (
    <span className={cx('inline-flex items-center gap-1.5 font-display font-semibold tabular-nums', className)} data-tip="Shared pigeon time">
      <Icon name="clock" size={16} /> {dayText(now)} {clockText(now)}
    </span>
  );
}

function ClockTime() {
  const now = useNow(500);
  return <span className="font-display font-semibold tabular-nums">{clockText(now)}</span>;
}

// ---------------------------------------------------------------- shell

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/inbox', label: 'Letters', icon: 'envelope' },
  { to: '/sky', label: 'Sky', icon: 'map' },
  { to: '/loft', label: 'Loft', icon: 'home' },
];

function Logo() {
  return (
    <Link to="/inbox" className="flex items-center gap-1.5">
      <Pigeon size={34} skin="classic" personality="showoff" />
      <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
        Crossed<span className="text-coral">Wings</span>
      </span>
    </Link>
  );
}

/** Calls the sweeper hook once. Renders nothing. A throw is caught by the boundary around it. */
function ReturnSweeper() {
  useReturnSweeper();
  return null;
}

/** Breadcrumbs sweeper (task 18): inserts a wild pigeon when its flight lands. Renders nothing. */
function LureSweeper() {
  const push = useToast();
  useLureSweeper({
    onArrived: (p) => push({ icon: <Icon name="bread" size={26} />, ...wildArrivedToast(p.name), tone: 'lilac' }),
    onLost: () => push({ icon: <Icon name="hawk" size={26} />, ...lureLostToast(), tone: 'coral' }),
  });
  return null;
}

/** Egg sweeper (task 19): lays eggs and hatches chicks. Renders nothing. */
function EggSweeper() {
  const push = useToast();
  useEggSweeper({
    onHatched: (chick, parent) =>
      push({ icon: <Icon name="egg" size={26} />, ...eggHatchedToast(parent.name, PERSONALITY[chick.personality].label, chick.personality === parent.personality), tone: 'sun' }),
  });
  return null;
}

/** Seed count. Shows nothing while the balance loads. */
function Seeds({ className, pill }: { className?: string; pill?: boolean }) {
  const seeds = useSeedBalance();
  if (seeds.loading) return null;
  if (pill) return <SeedPill seeds={seeds.data} className={className} />;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full border-2 border-ink bg-sun-soft px-2 py-0.5 font-display text-sm font-semibold tabular-nums', className)} data-tip={`${seeds.data} seeds in the jar`} data-tip-side="right">
      <Icon name="grain" size={14} /> {seeds.data}
    </span>
  );
}

/** Username chip from the session. */
function Who({ className }: { className?: string }) {
  const { profile } = useSession();
  if (!profile) return null;
  return <span className={cx('max-w-[9rem] truncate font-display text-sm font-semibold', className)}>{profile.username}</span>;
}

/** App frame for the gated pages: side rail, bottom nav and the page outlet. Mounts the return, lure and egg sweepers once. */
export default function Shell() {
  const { pathname } = useLocation();
  const [warpOpen, setWarpOpen] = useState(false);
  const fullBleed = pathname.startsWith('/sky');
  const chat = pathname.startsWith('/chat/');

  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* compact side rail (md to 2xl) */}
      <aside className="hidden w-20 shrink-0 flex-col items-center gap-5 border-r-2 border-ink bg-paper-2/60 py-4 md:flex 2xl:hidden">
        <Link to="/inbox" data-tip="CrossedWings" data-tip-side="right" aria-label="CrossedWings, back to your letters">
          <Pigeon size={44} skin="classic" personality="showoff" />
        </Link>
        <nav className="flex flex-col gap-2">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              data-tip={t.label}
              data-tip-side="right"
              aria-label={t.label}
              className={({ isActive }) =>
                cx('grid size-12 place-items-center rounded-2xl border-2 transition', isActive ? 'border-ink bg-sun shadow-sticker-sm' : 'border-transparent hover:border-ink hover:bg-white')
              }
            >
              <Icon name={t.icon} size={24} />
            </NavLink>
          ))}
        </nav>
        <div className="relative mt-auto flex flex-col items-center gap-2">
          <ErrorBoundary fallback={null}>
            <Seeds />
          </ErrorBoundary>
          <button
            className="flex flex-col items-center rounded-2xl border-2 border-transparent px-1 py-1 text-xs hover:border-ink hover:bg-white"
            onClick={() => setWarpOpen((o) => !o)}
            aria-expanded={warpOpen}
            aria-label="Pigeon clock"
            data-tip="Pigeon clock"
            data-tip-side="right"
          >
            <Icon name="clock" size={18} />
            <ClockTime />
          </button>
          {warpOpen && (
            <div className="animate-float-up absolute bottom-0 left-[calc(100%+12px)] z-40 w-max rounded-2xl border-2 border-ink bg-paper p-3 shadow-sticker">
              <SkyClock className="mb-2 !flex text-sm" />
              <Who className="mb-2 block" />
              <LogoutButton />
            </div>
          )}
        </div>
      </aside>

      {/* full side rail (2xl) */}
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r-2 border-ink bg-paper-2/60 p-5 2xl:flex">
        <Logo />
        <nav className="flex flex-col gap-2">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-2xl border-2 px-3 py-2 font-display text-lg font-semibold transition',
                  isActive ? 'border-ink bg-sun shadow-sticker-sm' : 'border-transparent hover:border-ink hover:bg-white',
                )
              }
            >
              <Icon name={t.icon} size={22} />
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3">
          <ErrorBoundary fallback={null}>
            <Seeds pill />
          </ErrorBoundary>
          <SkyClock className="!flex text-sm" />
          <div className="flex items-center gap-2 border-t-2 border-ink/10 pt-3">
            <Who className="block" />
            <LogoutButton compact className="ml-auto" />
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* top bar (mobile) */}
        {!chat && (
          <header className="flex items-center gap-2 border-b-2 border-ink bg-paper px-4 py-2 md:hidden">
            <Logo />
            <span className="ml-auto" />
            <ErrorBoundary fallback={null}>
              <Seeds pill />
            </ErrorBoundary>
            <Who className="ml-1 min-w-0" />
            <LogoutButton compact />
          </header>
        )}
        <ErrorBoundary fallback={null}>
          <ReturnSweeper />
        </ErrorBoundary>
        <ErrorBoundary fallback={null}>
          <LureSweeper />
        </ErrorBoundary>
        <ErrorBoundary fallback={null}>
          <EggSweeper />
        </ErrorBoundary>
        <main className={cx('min-h-0 flex-1', fullBleed ? 'overflow-hidden' : 'overflow-y-auto')}>
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
        {/* tab bar (mobile) */}
        {!chat && (
          <nav className="grid grid-cols-3 border-t-2 border-ink bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 font-display text-xs font-semibold', isActive ? 'text-ink' : 'text-ink-soft')}
              >
                {({ isActive }) => (
                  <>
                    <span className={cx('grid h-8 w-12 place-items-center rounded-full transition', isActive && 'border-2 border-ink bg-sun')}>
                      <Icon name={t.icon} size={20} />
                    </span>
                    {t.label}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
