import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Link } from 'react-router-dom';
import { clockWorld, resetClock, setClockMult, useClock, useNow } from '../clock';
import { supabase } from '../api/supabase';
import Icon from '../ui/Icon';
import { cx } from '../ui/kit';

const PRESETS = [1, 60, 600, 3600];

type Failure = { text: string; denied: boolean };

function describe(e: unknown): Failure {
  const o = (e ?? {}) as { code?: string; message?: string };
  const msg = e instanceof Error ? e.message : (o.message ?? String(e));
  const denied = o.code === '42501' || /forbidden|only directors|permission denied/i.test(msg);
  return { text: msg, denied };
}

const pill = 'rounded-full border-2 px-3 py-1 font-display font-semibold transition-colors disabled:opacity-40';

/** What an extra control under the speed buttons gets: the clock target of the switch, and the busy state. */
export interface DirectorClockContext {
  /** The shared server clock (the switch is on), or null for the local preview. */
  sb: SupabaseClient | null;
  busy: boolean;
  /** Run a clock action: the buttons are disabled while it runs, and a refusal shows inline. */
  run: (fn: () => Promise<void>) => Promise<void>;
}

/**
 * Director clock: the one speed control. It defaults to a local preview (this tab only).
 * A switch moves it to the shared server clock (directors only). The server clock on 'main' needs a confirm.
 * Every refusal shows inline: do not rely on toasts here.
 */
export function DirectorPanel({ big, extra }: { big?: boolean; extra?: (ctx: DirectorClockContext) => ReactNode }) {
  const { mult } = useClock();
  const t = useNow(500);
  const [error, setError] = useState<Failure | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // Default to a local preview: the server clock is the shared 'main' world (TECH 2.3: keep it at 1x until the pitch).
  const [useServer, setUseServer] = useState(false);
  const sb = useServer ? supabase : null;
  const world = clockWorld();
  const dangerous = !!sb && world === 'main';

  useEffect(() => {
    setPending(null);
    setConfirmReset(false);
  }, [useServer]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = (m: number) => {
    if (dangerous && m !== 1 && pending !== m) {
      setPending(m);
      return;
    }
    setPending(null);
    void run(() => setClockMult(sb, m));
  };

  return (
    <section className="space-y-3 text-left text-sm" aria-label="Director clock">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-display text-xs font-bold tracking-widest text-paper/60 uppercase">Speed control</p>
        {supabase && (
          <label className={cx('ml-auto flex cursor-pointer items-center gap-2 rounded-full border-2 px-3 py-1 font-semibold', useServer ? 'border-coral bg-coral/20' : 'border-paper/30')}>
            <input type="checkbox" checked={useServer} onChange={(e) => setUseServer(e.target.checked)} />
            Change the shared server clock
          </label>
        )}
      </div>
      <p className="text-paper/80">
        {sb ? (
          <>
            Acts on the <b>shared server clock</b> of world <b className="font-mono">{world}</b>. Every screen in that world will change. Directors only.
          </>
        ) : (
          <>
            <b>Local preview</b>: only this tab changes. Nobody else sees it.
          </>
        )}
      </p>
      {dangerous && (
        <p className="flex items-center gap-2 rounded-2xl border-2 border-coral bg-coral/25 px-3 py-2 font-semibold">
          <Icon name="warning" size={18} className="text-coral" />
          Warning: this changes the shared main clock. Every client will jump. Open the rehearsal world to practise.
        </p>
      )}
      <div className={cx('flex flex-wrap gap-2', big && 'justify-center')} role="group" aria-label="Time warp">
        {PRESETS.map((m) => (
          <button
            key={m}
            type="button"
            disabled={busy}
            onClick={() => choose(m)}
            aria-pressed={mult === m}
            className={cx(pill, big ? 'px-5 py-2 text-xl' : 'text-base', mult === m ? 'border-sun bg-sun text-ink' : 'border-paper/30 hover:border-paper')}
          >
            {m}×
          </button>
        ))}
        <button type="button" disabled={busy} onClick={() => setConfirmReset(true)} className={cx(pill, 'border-paper/30 hover:border-paper', big ? 'px-5 py-2 text-xl' : 'text-base')}>
          Reset
        </button>
      </div>
      {extra?.({ sb, busy, run })}
      <p className="text-xs text-paper/60">
        Speed {mult}x · virtual time <span className="font-mono">{new Date(t).toISOString().replace('T', ' ').slice(0, 19)}</span>
      </p>
      {pending !== null && (
        <div className="rounded-2xl border-2 border-coral bg-coral/20 p-3">
          <p className="font-semibold">Set the shared main clock to {pending}×? Pre-sent flights live there.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={() => choose(pending)} className={cx(pill, 'border-coral bg-coral text-white')}>
              Yes, change main
            </button>
            <button type="button" onClick={() => setPending(null)} className={cx(pill, 'border-paper/30 hover:border-paper')}>
              Never mind
            </button>
          </div>
        </div>
      )}
      {confirmReset && (
        <div className="rounded-2xl border-2 border-sun bg-sun/15 p-3">
          <p>
            Reset moves time backwards. Reseed the flights after you reset.
            {dangerous && <b> This resets the shared main clock.</b>}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmReset(false);
                void run(() => resetClock(sb));
              }}
              className={cx(pill, 'border-sun bg-sun text-ink')}
            >
              Reset to real time
            </button>
            <button type="button" onClick={() => setConfirmReset(false)} className={cx(pill, 'border-paper/30 hover:border-paper')}>
              Never mind
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-2xl border-2 border-coral bg-coral/20 px-3 py-2 font-semibold">
          {error.denied ? (
            <>
              Only a director can change the clock. Sign in as cam on{' '}
              <Link to="/secrets/users" className="underline">
                /secrets/users
              </Link>
              .
            </>
          ) : (
            error.text
          )}
        </p>
      )}
    </section>
  );
}
