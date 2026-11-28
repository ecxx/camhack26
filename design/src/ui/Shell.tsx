import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { WARPS, clockText, dayText, setMult, setPaused, useClockState, useNow } from '../mock/clock';
import { SEEDS } from '../mock/data';
import { pigeonHomeToast } from '../copy/templates';
import Icon, { type IconName } from './Icon';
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
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- warp

export function WarpControl({ big, className }: { big?: boolean; className?: string }) {
  const { mult, paused } = useClockState();
  return (
    <div className={cx('inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white p-1 shadow-sticker-sm', className)} role="group" aria-label="Time warp">
      <button
        className={cx('grid place-items-center rounded-full font-display font-semibold', big ? 'size-10 text-lg' : 'size-7 text-sm', paused ? 'bg-coral text-white' : 'hover:bg-paper-2')}
        onClick={() => setPaused(!paused)}
        aria-label={paused ? 'Play' : 'Pause'}
        title={paused ? 'Play' : 'Pause'}
      >
        {paused ? '▶' : '❚❚'}
      </button>
      {WARPS.map((w) => (
        <button
          key={w}
          onClick={() => {
            setPaused(false);
            setMult(w);
          }}
          className={cx(
            'rounded-full font-display font-semibold transition-colors',
            big ? 'px-4 py-2 text-lg' : 'px-2 py-0.5 text-xs',
            mult === w && !paused ? 'bg-ink text-paper' : 'hover:bg-paper-2',
          )}
          aria-pressed={mult === w}
        >
          {w}×
        </button>
      ))}
    </div>
  );
}

export function SkyClock({ className }: { className?: string }) {
  const now = useNow(500);
  return (
    <span className={cx('inline-flex items-center gap-1.5 font-display font-semibold tabular-nums', className)} title="Shared pigeon time">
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
  { to: '/kit', label: 'Kit', icon: 'palette' },
];

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-1.5" title="Back to the design index">
      <Pigeon size={34} skin="classic" personality="showoff" />
      <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
        Crossed <span className="text-coral">Wings</span>
      </span>
    </Link>
  );
}

export default function Shell() {
  const { pathname } = useLocation();
  const push = useToast();
  const greeted = useRef(false);
  const [warpOpen, setWarpOpen] = useState(false);
  const fullBleed = pathname.startsWith('/sky');
  const chat = pathname.startsWith('/chat/');

  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    const id = setTimeout(
      () =>
        push({
          icon: <Pigeon size={36} skin="lavender" personality="chaotic" />,
          ...pigeonHomeToast('Kevin', 'Alex', true, '3 hours ago'),
          tone: 'mint',
        }),
      2500,
    );
    return () => clearTimeout(id);
  }, [push]);

  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* compact side rail (md to 2xl) */}
      <aside className="hidden w-20 shrink-0 flex-col items-center gap-5 border-r-2 border-ink bg-paper-2/60 py-4 md:flex 2xl:hidden">
        <Link to="/" title="Back to the design index" aria-label="Back to the design index">
          <Pigeon size={44} skin="classic" personality="showoff" />
        </Link>
        <nav className="flex flex-col gap-2">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              title={t.label}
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
          <span className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-sun-soft px-2 py-0.5 font-display text-sm font-semibold tabular-nums" title={`${SEEDS} seeds`}>
            <Icon name="grain" size={14} /> {SEEDS}
          </span>
          <button
            className="flex flex-col items-center rounded-2xl border-2 border-transparent px-1 py-1 text-xs hover:border-ink hover:bg-white"
            onClick={() => setWarpOpen((o) => !o)}
            aria-expanded={warpOpen}
            aria-label="Clock and time warp"
            title="Clock and time warp"
          >
            <Icon name="clock" size={18} />
            <ClockTime />
          </button>
          {warpOpen && (
            <div className="animate-float-up absolute bottom-0 left-[calc(100%+12px)] z-40 w-max rounded-2xl border-2 border-ink bg-paper p-3 shadow-sticker">
              <SkyClock className="mb-2 !flex text-sm" />
              <WarpControl />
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
          <SeedPill seeds={SEEDS} />
          <SkyClock className="!flex text-sm" />
          <WarpControl />
          <p className="text-xs text-ink-soft">Pretend sky. The clock resets every 9 hours.</p>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* top bar (mobile) */}
        {!chat && (
          <header className="flex items-center gap-2 border-b-2 border-ink bg-paper px-4 py-2 md:hidden">
            <Logo />
            <span className="ml-auto" />
            <SeedPill seeds={SEEDS} />
          </header>
        )}
        <main className={cx('min-h-0 flex-1', fullBleed ? 'overflow-hidden' : 'overflow-y-auto')}>
          <Outlet />
        </main>
        {/* tab bar (mobile) */}
        {!chat && (
          <nav className="grid grid-cols-4 border-t-2 border-ink bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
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
