import { useState, type FormEvent } from 'react';
import { ContractError } from '../api/contract';
import { signInWithPassword, signOut, useSession } from '../api/auth';

/** Demo accounts from scripts/seed.ts. They share the password in DEMO_PASSWORD (not in the repo). */
const DEMO_ACCOUNTS = [
  { username: 'cam', email: 'cam@pigeonpost.test' },
  { username: 'edi', email: 'edi@pigeonpost.test' },
  { username: 'bri', email: 'bri@pigeonpost.test' },
  { username: 'nyc', email: 'nyc@pigeonpost.test' },
] as const;

const PW_KEY = 'pigeonpost.demoPassword';

const readPw = (): string => {
  try {
    return sessionStorage.getItem(PW_KEY) ?? '';
  } catch {
    return '';
  }
};
const writePw = (pw: string) => {
  try {
    sessionStorage.setItem(PW_KEY, pw);
  } catch {
    /* storage blocked: the password is kept in state only */
  }
};

/** Debug menu: switch between the demo accounts on one laptop (TECH.md §9). */
export default function DevUserSwitch() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState(readPw);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const switchTo = async (email: string) => {
    if (!password) {
      setError('Enter the demo password first.');
      return;
    }
    setBusy(email);
    setError(null);
    try {
      writePw(password);
      await signInWithPassword(email, password);
      setOpen(false);
    } catch (e) {
      setError(e instanceof ContractError && e.code === 'forbidden' ? 'Wrong password.' : 'Sign-in failed.');
    } finally {
      setBusy(null);
    }
  };

  const onSignOut = async () => {
    setBusy('signout');
    setError(null);
    try {
      await signOut();
      setOpen(false);
    } catch {
      setError('Sign-out failed.');
    } finally {
      setBusy(null);
    }
  };

  const onSubmit = (e: FormEvent) => e.preventDefault();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-2 left-2 z-50 rounded-full bg-slate-900/70 px-3 py-1 text-xs text-white shadow hover:bg-slate-900"
        title="Switch user (debug)"
      >
        {session.profile ? `@${session.profile.username}` : 'switch user'}
      </button>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      className="fixed bottom-2 left-2 z-50 w-64 space-y-2 rounded-xl bg-white p-3 text-sm shadow-lg ring-1 ring-slate-200"
    >
      <div className="flex items-center justify-between">
        <span className="font-medium">Switch user</span>
        <button type="button" onClick={() => setOpen(false)} className="px-1 text-slate-500" aria-label="Close">
          &times;
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Now: {session.profile ? `@${session.profile.username}` : session.userId ? 'no profile yet' : 'signed out'}
      </p>
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Demo password"
        autoComplete="off"
        className="w-full rounded border border-slate-300 px-2 py-1"
      />
      <div className="grid grid-cols-2 gap-2">
        {DEMO_ACCOUNTS.map((a) => (
          <button
            key={a.email}
            type="button"
            disabled={busy !== null || session.profile?.username === a.username}
            onClick={() => void switchTo(a.email)}
            className="rounded border px-2 py-1 disabled:opacity-40"
          >
            {busy === a.email ? '...' : `@${a.username}`}
          </button>
        ))}
      </div>
      {session.userId && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void onSignOut()}
          className="w-full rounded border px-2 py-1 text-slate-700 disabled:opacity-40"
        >
          {busy === 'signout' ? '...' : 'Sign out'}
        </button>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  );
}
