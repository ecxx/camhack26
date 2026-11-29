import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import type { Tone } from './meta';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export const TONE_BG: Record<Tone, string> = {
  sun: 'bg-sun text-ink',
  sky: 'bg-sky text-ink',
  coral: 'bg-coral text-white',
  mint: 'bg-mint text-ink',
  lilac: 'bg-lilac text-white',
  bubblegum: 'bg-bubblegum text-ink',
  paper: 'bg-white text-ink',
  ink: 'bg-ink text-paper',
};

export const TONE_SOFT: Record<Tone, string> = {
  sun: 'bg-sun-soft',
  sky: 'bg-sky-soft',
  coral: 'bg-coral-soft',
  mint: 'bg-mint-soft',
  lilac: 'bg-lilac-soft',
  bubblegum: 'bg-bubblegum-soft',
  paper: 'bg-white',
  ink: 'bg-ink text-paper',
};

const SIZE = {
  sm: 'px-3 py-1 text-sm',
  md: 'px-4 py-2 text-base',
  lg: 'px-6 py-3 text-lg',
};

const btnBase =
  'inline-flex items-center justify-center gap-2 rounded-full border-2 border-ink font-display font-semibold shadow-sticker transition-transform duration-100 hover:-translate-y-0.5 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:pointer-events-none disabled:opacity-45 select-none';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: keyof typeof SIZE };

export function Button({ tone = 'sun', size = 'md', className, type = 'button', ...rest }: BtnProps) {
  return <button type={type} className={cx(btnBase, TONE_BG[tone], SIZE[size], className)} {...rest} />;
}

export function LinkButton({ to, tone = 'sun', size = 'md', className, children, newTab }: { to: string; tone?: Tone; size?: keyof typeof SIZE; className?: string; children: ReactNode; newTab?: boolean }) {
  return (
    <Link to={to} className={cx(btnBase, TONE_BG[tone], SIZE[size], className)} {...(newTab && { target: '_blank', rel: 'noopener noreferrer' })}>
      {children}
    </Link>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      className={cx(
        'grid size-10 place-items-center rounded-full border-2 border-ink bg-white text-lg shadow-sticker-sm transition-transform hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ tone = 'paper', className, children, as: As = 'div' }: { tone?: Tone; className?: string; children: ReactNode; as?: 'div' | 'section' | 'li' | 'article' }) {
  return <As className={cx('rounded-3xl border-2 border-ink shadow-sticker', TONE_SOFT[tone], className)}>{children}</As>;
}

export function Chip({ tone = 'paper', className, children, title }: { tone?: Tone; className?: string; children: ReactNode; title?: string }) {
  return (
    <span
      data-tip={title}
      className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full border-2 border-ink px-2 py-0.5 text-xs font-bold', TONE_SOFT[tone], className)}
    >
      {children}
    </span>
  );
}

/** Round avatar. Pass an initial (text) or an <Icon />. */
export function Avatar({ children, tone = 'sun', size = 44, className, ring }: { children: ReactNode; tone?: Tone; size?: number; className?: string; ring?: boolean }) {
  return (
    <span
      className={cx('grid shrink-0 place-items-center rounded-full border-2 border-ink font-display font-bold', TONE_BG[tone], ring && 'ring-4 ring-sun', className)}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {children}
    </span>
  );
}

/** Chunky progress bar. Optional riding emoji. */
export function Meter({ value, tone = 'sky', rider, className, label }: { value: number; tone?: Tone; rider?: ReactNode; className?: string; label?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className={cx('relative h-4 rounded-full border-2 border-ink bg-white', className)} role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cx('h-full rounded-full', TONE_BG[tone])} style={{ width: `${pct}%` }} />
      {rider && (
        <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${pct}%` }}>
          {rider}
        </div>
      )}
    </div>
  );
}

export function SectionTitle({ children, aside, className }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-3 flex items-end justify-between gap-2', className)}>
      <h2 className="text-lg font-semibold">{children}</h2>
      {aside}
    </div>
  );
}

export function SeedPill({ seeds, className }: { seeds: number; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full border-2 border-ink bg-sun px-3 py-1 font-display text-sm font-semibold shadow-sticker-sm', className)} data-tip="Seeds in the jar">
      <Icon name="grain" size={16} /> {seeds}
    </span>
  );
}

/** Wobbly hand-drawn underline for headings. */
export function Squiggle({ className, color = 'var(--color-coral)' }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 120 10" className={cx('h-2.5 w-28', className)} aria-hidden preserveAspectRatio="none">
      <path d="M2 6 Q12 1 22 6 T42 6 T62 6 T82 6 T102 6 T118 6" fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

export function Cloud({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 100 50" className={className} style={style} aria-hidden>
      <path
        d="M20 42 Q4 42 8 30 Q4 18 20 20 Q24 6 42 10 Q54 0 66 12 Q84 8 84 24 Q98 28 90 40 Q86 44 78 42 Z"
        fill="#fff"
        stroke="#2d2552"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
