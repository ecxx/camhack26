import { useState } from 'react';
import { ContractError } from '../../api/contract';
import { signInWithPassword, signOut, useSession } from '../../api/auth';
import { Link } from 'react-router-dom';
import StaffFrame from '../../components/secrets/StaffFrame';
import { Button, Card, LinkButton, cx } from '../../ui/kit';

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

/** Staff page (/secrets/users): sign in as a demo account on one laptop (TECH.md §9). */
export default function SecretsUsers() {
  const session = useSession();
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
    } catch {
      setError('Sign-out failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <StaffFrame title="Demo users" note="Sign in as a demo account on this laptop.">
      <Card className="space-y-3 p-4">
        <p className="text-sm text-ink-soft">
          Now: {session.profile ? `@${session.profile.username}` : session.userId ? 'no profile yet' : 'signed out'}
        </p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Demo password"
          autoComplete="off"
          className="w-full rounded-2xl border-2 border-ink bg-white px-3 py-2"
        />
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((a) => (
            <Button
              key={a.email}
              tone="sky"
              disabled={busy !== null || session.profile?.username === a.username}
              onClick={() => void switchTo(a.email)}
            >
              {busy === a.email ? '...' : `@${a.username}`}
            </Button>
          ))}
        </div>
        {session.userId && (
          <Button tone="paper" size="sm" disabled={busy !== null} onClick={() => void onSignOut()}>
            Sign out
          </Button>
        )}
        {error && (
          <p role="alert" className={cx('text-sm font-bold text-coral')}>
            {error}
          </p>
        )}
      </Card>
      <div className="flex gap-3">
        <LinkButton to="/inbox" tone="coral">
          Go to Letters
        </LinkButton>
        <Link to="/secrets/director" className="self-center text-sm font-bold underline">
          Director
        </Link>
      </div>
    </StaffFrame>
  );
}
