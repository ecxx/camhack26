import { useState } from 'react';
import { clockWorld, resetClock, setClockMult, useClock, useNow } from '../clock';
import { supabase } from '../api/supabase';

const PRESETS = [1, 60, 600, 3600];

/** Director controls: time-warp presets and reset. Server-side when Supabase exists, local otherwise. */
export function DirectorPanel() {
  const { mult } = useClock();
  const t = useNow(500);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  // Default to a local preview: the server clock is the shared 'main' world (TECH 2.3: keep it at 1x until the pitch).
  const [useServer, setUseServer] = useState(false);
  const sb = useServer ? supabase : null;
  const world = clockWorld();
  const dangerous = !!sb && world === 'main';

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e);
      setError(/forbidden/i.test(msg) ? 'Forbidden: only a director can change the clock.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 text-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Director clock</h2>
      <p>
        Clock: <b>{sb ? `shared server clock (${world})` : 'local preview (this tab only)'}</b>
      </p>
      <p>
        World: <b className="font-mono">{world}</b>
        {world === 'main' && <span className="text-slate-500"> (default; use ?world=rehearsal for a throwaway clock)</span>}
      </p>
      {dangerous && (
        <p className="rounded border-2 border-red-600 bg-red-50 p-2 font-semibold text-red-800">
          Warning: you change the shared main clock. Every client will jump. Add ?world=rehearsal to the URL to practice.
        </p>
      )}
      {supabase && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={useServer} onChange={(e) => setUseServer(e.target.checked)} />
          Change the server clock (directors only, affects every client)
        </label>
      )}
      <p>
        Speed <b>{mult}x</b> &middot; virtual time <span className="font-mono">{new Date(t).toISOString().replace('T', ' ').slice(0, 19)}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((m) => (
          <button
            key={m}
            disabled={busy}
            onClick={() => void run(() => setClockMult(sb, m))}
            className={`rounded border px-3 py-1 ${mult === m ? 'bg-slate-900 text-white' : 'bg-white'}`}
          >
            {m}x
          </button>
        ))}
        <button disabled={busy} onClick={() => setConfirmReset(true)} className="ml-auto rounded border px-3 py-1">
          Reset
        </button>
      </div>
      {confirmReset && (
        <div className="rounded border border-amber-400 bg-amber-50 p-2">
          <p>Reset moves time backwards. Reseed the flights after you reset.</p>
          <div className="mt-2 flex gap-2">
            <button
              disabled={busy}
              onClick={() => {
                setConfirmReset(false);
                void run(() => resetClock(sb));
              }}
              className="rounded border bg-amber-600 px-3 py-1 text-white"
            >
              Reset to real time
            </button>
            <button onClick={() => setConfirmReset(false)} className="rounded border bg-white px-3 py-1">
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p className="rounded bg-red-50 p-2 text-red-700">{error}</p>}
    </section>
  );
}
