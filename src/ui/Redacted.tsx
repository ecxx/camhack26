import { cx } from './kit';

/**
 * A redaction bar. The real text is never in the DOM: the bar holds block characters of about the same
 * length, so a copy and paste gives nothing. Hover or focus shows a small joke in place of the secret.
 */
export function Redacted({ text, min = 3, max = 14, peek = 'nice try', className }: { text?: string | null; min?: number; max?: number; peek?: string; className?: string }) {
  const n = Math.max(min, Math.min(max, (text ?? '').length || min + 3));
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label="Redacted"
      data-tip="Need-to-know basis"
      className={cx('group relative inline-block cursor-help rounded-[2px] bg-black leading-none text-black ring-1 ring-paper/25 select-none', className)}
    >
      <span aria-hidden className="font-mono">{'█'.repeat(n)}</span>
      <span aria-hidden className="absolute inset-0 grid place-items-center font-mono text-[10px] font-bold tracking-wider text-mint uppercase opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
        {peek}
      </span>
    </span>
  );
}
