import { useState } from 'react';
import { ContractError } from '../../api/contract';
import { signInWithUsername, signOut, useSession } from '../../api/auth';
import { Link } from 'react-router-dom';
import StaffFrame from '../../components/secrets/StaffFrame';
import { Button, Card, LinkButton, cx } from '../../ui/kit';

/**
 * Demo accounts from scripts/seed.ts (scripts/lib/demo.ts). `harriet` (the director) uses DEMO_PASSWORD
 * (not in the repo). The other accounts use their username as the password. The first 4 are the stage
 * accounts (cam, edi, bri and nyc before); the others are background users.
 */
const DEMO_ACCOUNTS = [
  { username: 'harriet', needsDemoPassword: true },
  { username: 'callum', needsDemoPassword: false },
  { username: 'jess', needsDemoPassword: false },
  { username: 'marcus', needsDemoPassword: false },
  { username: 'priya', needsDemoPassword: false },
  { username: 'tom', needsDemoPassword: false },
  { username: 'aisha', needsDemoPassword: false },
  { username: 'zara', needsDemoPassword: false },
  { username: 'owen', needsDemoPassword: false },
  { username: 'freddie', needsDemoPassword: false },
  { username: 'niamh', needsDemoPassword: false },
  { username: 'lena', needsDemoPassword: false },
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

  const switchTo = async (account: (typeof DEMO_ACCOUNTS)[number]) => {
    if (account.needsDemoPassword && !password) {
      setError(`Enter the demo password for @${account.username} first.`);
      return;
    }
    setBusy(account.username);
    setError(null);
    try {
      if (account.needsDemoPassword) writePw(password);
      await signInWithUsername(account.username, account.needsDemoPassword ? password : account.username);
    } catch (e) {
      setError(e instanceof ContractError && e.code === 'forbidden' ? 'Wrong password. The loft door stays shut.' : 'Sign-in failed. The pigeon dropped the key.');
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
      setError('Sign-out failed. The loft door is stuck.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <StaffFrame title="Demo users" note="Sign in as a demo account on this laptop. Only @harriet needs the demo password.">
      <Card className="space-y-3 p-4">
        <p className="text-sm text-ink-soft">
          Now: {session.profile ? `@${session.profile.username}` : session.userId ? 'no profile yet' : 'signed out'}
        </p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Demo password (for @harriet)"
          autoComplete="off"
          className="w-full rounded-2xl border-2 border-ink bg-white px-3 py-2"
        />
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((a) => (
            <Button
              key={a.username}
              tone="sky"
              disabled={busy !== null || session.profile?.username === a.username}
              onClick={() => void switchTo(a)}
            >
              {busy === a.username ? '...' : `@${a.username}`}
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
          Off to Letters
        </LinkButton>
        <Link to="/secrets/director" className="self-center text-sm font-bold underline">
          Director
        </Link>
      </div>
    </StaffFrame>
  );
}
