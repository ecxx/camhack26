import { useEffect, useState, type FormEvent } from 'react';
import { ContractError } from '../api/contract';
import { geocodePlaceWithTz, signUpAnonymous, USERNAME_MAX, USERNAME_MIN, type GeoPlaceWithTz } from '../api/auth';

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
        return 'That name is taken. Try another one.';
      case 'invalid':
        return e.message;
      case 'offline':
        return 'The app has no server connection.';
      case 'forbidden':
        return 'The server refused the request.';
      default:
        return 'Something went wrong. Check the connection and try again.';
    }
  }
  return 'Something went wrong. Try again.';
};

/** Sign-up: a username and a home loft. Calls signUpAnonymous (which also hatches 2 starter pigeons). */
export default function Onboarding() {
  const [username, setUsername] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoPlaceWithTz[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [place, setPlace] = useState<GeoPlaceWithTz | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
          if (!ctrl.signal.aborted) setSearchError('Place search failed. Try again.');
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
  const nameOk = name.length >= USERNAME_MIN && name.length <= USERNAME_MAX;
  const canSubmit = nameOk && place !== null && !submitting;

  const pick = (p: GeoPlaceWithTz) => {
    setPlace(p);
    setQuery(p.label);
    setResults([]);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !place) return;
    setSubmitting(true);
    setError(null);
    try {
      await signUpAnonymous({
        username: name,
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

  return (
    <div className="flex min-h-full items-start justify-center bg-slate-50 px-4 py-10 sm:items-center">
      <form onSubmit={onSubmit} className="w-full max-w-md space-y-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold">PigeonPost</h1>
          <p className="text-sm text-slate-600">Messaging at the speed of carrier pigeons. Pick a name and a home loft.</p>
        </header>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Username</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={USERNAME_MAX}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="e.g. cam"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-slate-900"
          />
          <span className={`text-xs ${username && !nameOk ? 'text-red-600' : 'text-slate-500'}`}>
            {USERNAME_MIN} to {USERNAME_MAX} characters.
          </span>
        </label>

        <div className="space-y-1">
          <label className="block space-y-1">
            <span className="text-sm font-medium">Home loft</span>
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (place && e.target.value !== place.label) setPlace(null);
              }}
              autoComplete="off"
              placeholder="Search a town or city"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-slate-900"
            />
          </label>
          {searching && <p className="text-xs text-slate-500">Searching...</p>}
          {searchError && <p className="text-xs text-red-600">{searchError}</p>}
          {results.length > 0 && (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
              {results.map((r) => (
                <li key={`${r.lat},${r.lng},${r.label}`}>
                  <button
                    type="button"
                    onClick={() => pick(r)}
                    className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                  >
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!searching && query.trim().length >= 2 && !place && results.length === 0 && !searchError && (
            <p className="text-xs text-slate-500">No place found yet.</p>
          )}
          {place && (
            <p className="text-xs text-slate-600">
              Loft at {place.lat.toFixed(3)}, {place.lng.toFixed(3)} &middot; time zone {place.tz ?? browserTz()}
            </p>
          )}
        </div>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-base font-medium text-white disabled:opacity-40"
        >
          {submitting ? 'Hatching your pigeons...' : 'Start'}
        </button>
        <p className="text-xs text-slate-500">You get 2 starter pigeons. Place search: Open-Meteo.</p>
      </form>
    </div>
  );
}
