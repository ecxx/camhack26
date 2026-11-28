import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ContractError, PASSWORD_MIN, USERNAME_PATTERN } from '../api/contract';
import { signupCopy } from '../copy/templates';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { Button, Card, Cloud, cx } from '../ui/kit';
import { geocodePlaceWithTz, isUsernameAvailable, signInWithUsername, signUpWithPassword, USERNAME_MAX, USERNAME_MIN, type GeoPlaceWithTz } from '../api/auth';
import { canLeaveNameStep, createUsernameChecker, type UsernameChecker, type UsernameCheckState } from './usernameCheck';

const browserTz = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

const errorText = (e: unknown): string => {
  if (e instanceof ContractError) {
    switch (e.code) {
      case 'username_taken':
        return 'That name is taken. Another pigeon fancier got there first, so try another one.';
      case 'invalid':
        return `The loft clerk says: ${e.message.replace(/\.$/, '')}.`;
      case 'offline':
        return 'The pigeons cannot find the server. This app has no server connection.';
      case 'forbidden':
        return 'The server shooed us away. Try again in a moment.';
      default:
        return 'A feather got stuck in the works. Check the connection and try again.';
    }
  }
  return 'Something ruffled our feathers. Try again.';
};

const signInErrorText = (e: unknown): string => {
  if (e instanceof ContractError) {
    if (e.code === 'forbidden') return 'Coo? No loft answers to that name and password. Check them and try again.';
    if (e.code === 'offline') return 'The pigeons cannot find the server. They are not good with wifi.';
  }
  return 'A gust of wind blew your sign-in off course. Try again.';
};

/**
 * Sign-up: a username, a password and a home loft. Calls signUpWithPassword (which also hatches 2 starter pigeons).
 * Sign-in: a username and a password. Calls signInWithUsername (every account has a password, except old anonymous accounts).
 */
export default function Onboarding() {
  const [mode, setMode] = useState<'signup' | 'signin'>('signup');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoPlaceWithTz[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [place, setPlace] = useState<GeoPlaceWithTz | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  // Debounced place search.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || (place && q === place.label)) {
      setResults([]);
      setSearching(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      geocodePlaceWithTz(q, ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted) setResults(r);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setSearchError('The map blew away mid-search. Try again.');
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setSearching(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, place]);

  const name = username.trim();
  const nameOk = name.length >= USERNAME_MIN && name.length <= USERNAME_MAX && USERNAME_PATTERN.test(name);
  const passwordOk = password.length >= PASSWORD_MIN;
  const canSubmit = nameOk && passwordOk && place !== null && !submitting;

  // Debounced check that the name is free (task 1b). signUpWithPassword still throws username_taken on a race.
  const [nameCheck, setNameCheck] = useState<UsernameCheckState>('idle');
  const checkerRef = useRef<UsernameChecker | null>(null);
  useEffect(() => {
    const checker = createUsernameChecker(isUsernameAvailable, setNameCheck);
    checkerRef.current = checker;
    return () => {
      checker.dispose();
      checkerRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (mode === 'signup') checkerRef.current?.update(name, nameOk);
  }, [mode, name, nameOk]);
  const nameStepOk = nameOk && canLeaveNameStep(nameCheck);

  const pick = (p: GeoPlaceWithTz) => {
    setPlace(p);
    setQuery(p.label);
    setResults([]);
  };

  const canSignIn = name.length > 0 && password.length > 0 && !submitting;

  const switchMode = (next: 'signup' | 'signin') => {
    setMode(next);
    setStep(0);
    setError(null);
    setPassword('');
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'signin') {
      if (!canSignIn) return;
      setSubmitting(true);
      setError(null);
      try {
        await signInWithUsername(name, password);
        // The session store now has the profile: the gate shows the app.
      } catch (err) {
        setError(signInErrorText(err));
        setSubmitting(false);
      }
      return;
    }
    if (step === 0) {
      if (nameStepOk) setStep(1);
      return;
    }
    if (step === 1) {
      if (passwordOk) setStep(2);
      return;
    }
    if (!canSubmit || !place) return;
    setSubmitting(true);
    setError(null);
    try {
      await signUpWithPassword({
        username: name,
        password,
        homeLat: place.lat,
        homeLng: place.lng,
        homeLabel: place.label,
        tz: place.tz ?? browserTz(),
      });
      // The session store now has the profile: the gate shows the app.
    } catch (err) {
      setError(errorText(err));
      setSubmitting(false);
    }
  };

  const STEPS = ['Name', 'Password', 'Loft'];

  return (
    <div className="relative min-h-full overflow-hidden bg-sky-soft lg:grid lg:grid-cols-2 lg:bg-paper">
      <div className="pointer-events-none absolute inset-0 lg:hidden" aria-hidden>
        <Cloud className="animate-drift absolute top-[6%] w-32" style={{ animationDuration: '80s' }} />
        <Cloud className="animate-drift absolute top-[55%] w-24 opacity-80" style={{ animationDuration: '100s', animationDelay: '-50s' }} />
      </div>

      <div className="relative hidden overflow-hidden border-r-2 border-ink bg-sky-soft lg:flex lg:flex-col lg:items-center lg:justify-center lg:gap-6 lg:p-10" aria-hidden>
        <Cloud className="animate-drift absolute top-[6%] w-40" style={{ animationDuration: '80s' }} />
        <Cloud className="animate-drift absolute top-[60%] w-28 opacity-80" style={{ animationDuration: '100s', animationDelay: '-50s' }} />
        <div className="relative animate-bob">
          <Pigeon size={260} skin="classic" personality="showoff" flying />
        </div>
        <div className="relative max-w-md text-center">
          <p className="font-display text-5xl leading-none font-bold">
            Crossed<span className="text-coral">Wings</span>
          </p>
          <p className="mt-3 text-lg text-ink-soft">Messages at the speed of a pigeon. They will turn up late, out of order, or not at all.</p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="relative mx-auto flex min-h-full w-full max-w-xl flex-col px-5 py-8 lg:max-w-lg lg:justify-center lg:px-10">
        <div className="mb-8 flex items-center justify-between lg:mb-10">
          <p className="font-display text-xl font-bold lg:invisible">
            Crossed<span className="text-coral">Wings</span>
          </p>
          <ol className={cx('flex items-center gap-2', mode === 'signin' && 'invisible')} aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s} className={cx('h-3 rounded-full border-2 border-ink transition-all', i === step ? 'w-10 bg-coral' : i < step ? 'w-3 bg-ink' : 'w-3 bg-white')} aria-current={i === step ? 'step' : undefined}>
                <span className="sr-only">{s}</span>
              </li>
            ))}
          </ol>
        </div>

        {mode === 'signin' && (
          <section className="animate-float-up flex flex-1 flex-col gap-6 lg:flex-none">
            <div className="mx-auto animate-bob">
              <Pigeon size={150} skin="classic" personality="showoff" />
            </div>
            <div className="text-center">
              <h1 className="text-4xl font-bold">Welcome back!</h1>
              <p className="mt-2 text-ink-soft">Sign in to your loft. Your pigeons missed you (they will not admit it).</p>
            </div>
            <div className="space-y-3">
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={USERNAME_MAX}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Your name"
                aria-label="Username"
                className="w-full rounded-full border-2 border-ink bg-white px-5 py-3 text-center font-display text-2xl shadow-sticker outline-none focus:bg-sun-soft"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Password (shh)"
                aria-label="Password"
                className="w-full rounded-full border-2 border-ink bg-white px-5 py-3 text-center font-display text-2xl shadow-sticker outline-none focus:bg-sun-soft"
              />
            </div>
          </section>
        )}

        {mode === 'signup' && step === 0 && (
          <section className="animate-float-up flex flex-1 flex-col gap-6 lg:flex-none">
            <div className="mx-auto animate-bob">
              <Pigeon size={150} skin="classic" personality="showoff" />
            </div>
            <div className="text-center">
              <h1 className="text-4xl font-bold">Hello! Coo are you?</h1>
              <p className="mt-2 text-ink-soft">Pick a name. Your friends see it when one of your pigeons arrives at their window.</p>
            </div>
            <div>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={USERNAME_MAX}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Your name"
                aria-label="Username"
                className="w-full rounded-full border-2 border-ink bg-white px-5 py-3 text-center font-display text-2xl shadow-sticker outline-none focus:bg-sun-soft"
              />
              <p className={cx('mt-2 text-center text-xs', username && !nameOk ? 'font-bold text-coral' : 'text-ink-soft')}>
                {signupCopy.nameHint(USERNAME_MIN, USERNAME_MAX)}
              </p>
              {nameCheck !== 'idle' && (
                <p
                  aria-live="polite"
                  className={cx(
                    'mt-1 text-center text-sm',
                    nameCheck === 'taken' ? 'font-bold text-coral' : nameCheck === 'free' ? 'font-bold text-ink' : 'text-ink-soft',
                  )}
                >
                  {nameCheck === 'checking' && signupCopy.nameChecking}
                  {nameCheck === 'free' && signupCopy.nameFree(name)}
                  {nameCheck === 'taken' && signupCopy.nameTaken(name)}
                  {nameCheck === 'unknown' && signupCopy.nameUnknown}
                </p>
              )}
            </div>
          </section>
        )}

        {mode === 'signup' && step === 1 && (
          <section className="animate-float-up flex flex-1 flex-col gap-6 lg:flex-none">
            <div className="mx-auto animate-bob">
              <Pigeon size={150} skin="classic" personality="showoff" />
            </div>
            <div className="text-center">
              <h1 className="text-4xl font-bold">{signupCopy.passwordTitle}</h1>
              <p className="mt-2 text-ink-soft">{signupCopy.passwordIntro(name)}</p>
            </div>
            <div>
              {/* For password managers: they save the password under this username. */}
              <input type="text" value={name} readOnly autoComplete="username" tabIndex={-1} aria-hidden className="sr-only" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                autoFocus
                placeholder={signupCopy.passwordPlaceholder}
                aria-label={signupCopy.passwordLabel}
                className="w-full rounded-full border-2 border-ink bg-white px-5 py-3 text-center font-display text-2xl shadow-sticker outline-none focus:bg-sun-soft"
              />
              <p className={cx('mt-2 text-center text-xs', password && !passwordOk ? 'font-bold text-coral' : 'text-ink-soft')}>
                {signupCopy.passwordHint(PASSWORD_MIN)}
              </p>
            </div>
          </section>
        )}

        {mode === 'signup' && step === 2 && (
          <section className="animate-float-up flex flex-1 flex-col gap-4 lg:flex-none">
            <div>
              <h1 className="text-4xl font-bold">Where do you roost?</h1>
              <p className="mt-2 text-ink-soft">Your pigeons fly home here. The distances are real, and so are the hills.</p>
            </div>
            <div className="relative">
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (place && e.target.value !== place.label) setPlace(null);
                }}
                autoComplete="off"
                autoFocus
                className="w-full rounded-full border-2 border-ink bg-white py-3 pr-4 pl-11 text-lg shadow-sticker outline-none"
                placeholder="Search for a town, any town"
                aria-label="Home loft"
              />
              <Icon name="search" size={20} className="absolute top-1/2 left-4 -translate-y-1/2" />
            </div>
            {searching && <p className="text-xs text-ink-soft">Unfolding the map...</p>}
            {searchError && <p className="text-xs font-bold text-coral">{searchError}</p>}
            {results.length > 0 && (
              <ul className="overflow-hidden rounded-3xl border-2 border-ink bg-white shadow-sticker-sm">
                {results.map((r) => (
                  <li key={`${r.lat},${r.lng},${r.label}`} className="border-b-2 border-ink/10 last:border-0">
                    <button type="button" onClick={() => pick(r)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-paper">
                      <Icon name="home" size={20} className="text-ink-soft" />
                      <span className="font-display font-semibold">{r.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!searching && query.trim().length >= 2 && !place && results.length === 0 && !searchError && <p className="text-xs text-ink-soft">No such place on the pigeon map yet. Check the spelling.</p>}
            {place && (
              <Card tone="sun" className="flex items-center gap-3 p-3">
                <Icon name="pin" size={22} className="text-coral" />
                <div>
                  <p className="font-display font-semibold">{place.label}</p>
                  <p className="text-xs text-ink-soft">Time zone {place.tz ?? browserTz()}. Your pigeons will set their body clocks to it.</p>
                </div>
              </Card>
            )}
            {/* TODO(port): the design picks the loft on an SVG map and shows the two starter pigeons in a third step. signUpWithPassword creates the flock in the same call, so there is no flock to show before sign-up. */}
            <p className="text-center text-xs text-ink-soft">You get two starter pigeons. We keep the town and the time zone, nothing more.</p>
          </section>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-2xl border-2 border-ink bg-coral-soft px-4 py-2 text-sm font-bold">
            {error}
          </p>
        )}

        <div className="mt-8 flex gap-3 lg:mt-10">
          {mode === 'signin' ? (
            <Button type="submit" tone="coral" size="lg" className="flex-1" disabled={!canSignIn}>
              {submitting ? 'Opening your loft...' : 'Open my loft'}
            </Button>
          ) : (
            <>
            {step > 0 && (
              <Button tone="paper" size="lg" aria-label="Back a step" onClick={() => setStep(step - 1)} disabled={submitting}>
                <Icon name="return" size={20} />
              </Button>
            )}
            {step < 2 ? (
              <Button tone="coral" size="lg" className="flex-1" disabled={step === 0 ? !nameStepOk : !passwordOk} onClick={() => setStep(step + 1)}>
                Onwards
              </Button>
            ) : (
              <Button type="submit" tone="coral" size="lg" className="flex-1" disabled={!canSubmit}>
                {submitting ? (
                  'Hatching your pigeons...'
                ) : (
                  <>
                    Let us fly <Icon name="send" size={20} />
                  </>
                )}
              </Button>
            )}
            </>
          )}
        </div>

        {step === 0 && (
          <p className="mt-4 text-center text-sm text-ink-soft">
            {mode === 'signup' ? 'Already have a loft? ' : 'New to the flock? '}
            <button
              type="button"
              onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}
              disabled={submitting}
              className="font-bold text-ink underline"
            >
              {mode === 'signup' ? 'Sign in' : 'Make a loft'}
            </button>
          </p>
        )}
      </form>
    </div>
  );
}
