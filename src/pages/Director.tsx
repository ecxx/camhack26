import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { clockWorld, useClock, useNow } from '../clock';
import { hasBackend, useSession, useUsers } from '../api/auth';
import { useMyFlights } from '../api/flights';
import { usePigeonsByIds } from '../api/pigeons';
import type { FlightRec, PigeonRow, UserRow } from '../api/contract';
import { DirectorPanel, MultiFlightMap } from '../map';
import { useDemoWorld } from '../map/useDemoWorld';
import BringHome from '../components/secrets/BringHome';
import DemoScript from '../components/secrets/DemoScript';
import FlightList from '../components/secrets/FlightList';
import ForceEvent from '../components/secrets/ForceEvent';
import StaffFrame from '../components/secrets/StaffFrame';
import Icon from '../ui/Icon';
import { cx } from '../ui/kit';
import { clockText, dayText } from '../ui/time';
import { supabase } from '../api/supabase';

type Source = 'live' | 'demo';

const toMap = <T extends { id: string }>(rows: readonly T[]): Map<string, T> => new Map(rows.map((r) => [r.id, r]));

const WORLDS = [
  { id: 'main', note: 'DANGER: the shared world. The pre-sent flights live here. Leave it at 1x until the pitch.', locked: true },
  { id: 'rehearsal', note: 'A throwaway world. Warp it as much as you like.', locked: false },
] as const;

/** Who is signed in. The client cannot read the directors table, so director status shows after the first attempt. */
function WhoAmI() {
  const session = useSession();
  const [demoAccount, setDemoAccount] = useState(false);
  useEffect(() => {
    if (!supabase || !session.userId) return;
    void supabase.auth.getUser().then(({ data }) => setDemoAccount(/@pigeonpost\.test$/.test(data.user?.email ?? '')));
  }, [session.userId]);
  let who = 'Not signed in';
  if (session.loading) who = 'Checking who is in the booth...';
  else if (session.userId) who = demoAccount && session.profile ? `@${session.profile.username}` : 'anonymous player';
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <Icon name="users" size={18} />
      <span>
        Signed in as <b>{who}</b>
      </span>
      <Link to="/secrets/users" className="font-display font-semibold text-sun underline">
        Switch demo user
      </Link>
      <span className="text-paper/60">Only directors (for example cam) can change the shared clock.</span>
    </p>
  );
}

export default function Director() {
  const session = useSession();
  const online = hasBackend();
  const t = useNow(200);
  const { mult } = useClock();
  const world = clockWorld();
  // The world is read once per tab from the URL: a missing ?world= needs a full reload into the rehearsal world.
  const needsWorld = !new URLSearchParams(location.search).has('world');
  useEffect(() => {
    if (needsWorld) location.replace('/secrets/director?world=rehearsal');
  }, [needsWorld]);
  const [choice, setChoice] = useState<Source | null>(null);
  const source: Source = !online ? 'demo' : (choice ?? (session.profile ? 'live' : 'demo'));
  const [selected, setSelected] = useState<string | null>(null);

  // Departures stay fixed across speed changes. A clock jump (first sync, Reset) builds the world again.
  const demo = useDemoWorld();

  const liveFlights = useMyFlights();
  const liveUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of liveFlights.data) {
      if (r.meta.fromUser) ids.add(r.meta.fromUser);
      if (r.meta.toUser) ids.add(r.meta.toUser);
    }
    return [...ids].sort();
  }, [liveFlights.data]);
  const livePigeonIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of liveFlights.data) if (r.flight.pigeonId) ids.add(r.flight.pigeonId);
    return [...ids].sort();
  }, [liveFlights.data]);
  const liveUsers = useUsers(liveUserIds);
  const livePigeons = usePigeonsByIds(livePigeonIds);

  const live = source === 'live';
  const flights: readonly FlightRec[] = live ? liveFlights.data : demo.flights;
  const liveUsersById = useMemo(() => toMap<UserRow>(liveUsers.data), [liveUsers.data]);
  const livePigeonsById = useMemo(() => toMap<PigeonRow>(livePigeons.data), [livePigeons.data]);
  const usersById = live ? liveUsersById : demo.usersById;
  const pigeonsById = live ? livePigeonsById : demo.pigeonsById;

  const pickSource = (s: Source) => {
    setChoice(s);
    setSelected(null);
  };

  const loading = live && (liveFlights.loading || (liveUserIds.length > 0 && liveUsers.loading));
  const error = live ? (liveFlights.error ?? liveUsers.error ?? livePigeons.error) : null;
  const w = WORLDS.find((x) => x.id === world) ?? { id: world, note: 'A custom world. Mind how you go.', locked: false };

  if (needsWorld) return null;
  return (
    <StaffFrame dark wide title="Director's booth" note="Whatever you do here moves the clock on every screen in this world.">
      <WhoAmI />
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-sun bg-sun px-4 py-1.5 font-display font-semibold text-ink">
          <Icon name={w.locked ? 'warning' : 'flask'} size={16} /> {world}
        </span>
        {WORLDS.filter((x) => x.id !== world).map((x) => (
          // A plain link: the world is read from the URL when the page loads.
          <a key={x.id} href={`/secrets/director?world=${x.id}`} className={cx('inline-flex items-center gap-1.5 rounded-full border-2 px-4 py-1.5 font-display font-semibold hover:border-paper', x.locked ? 'border-coral text-coral' : 'border-paper/30')}>
            <Icon name={x.locked ? 'warning' : 'flask'} size={16} /> {x.id}
            {x.locked && ' (dangerous)'}
          </a>
        ))}
        <span className="ml-auto flex gap-1 text-sm font-bold">
          {(['live', 'demo'] as const).map((s) => (
            <button
              key={s}
              type="button"
              disabled={s === 'live' && !online}
              onClick={() => pickSource(s)}
              className={cx('rounded-full border-2 px-3 py-1 disabled:opacity-40', source === s ? 'border-sun bg-sun text-ink' : 'border-paper/30 hover:border-paper')}
            >
              {s === 'live' ? 'Live flights' : 'Demo flights'}
            </button>
          ))}
        </span>
      </div>
      <p className={cx('flex items-center gap-2 rounded-2xl border-2 px-4 py-2 text-sm font-semibold', w.locked ? 'border-coral bg-coral/20' : 'border-mint bg-mint/15')}>
        {w.locked && <Icon name="warning" size={18} className="text-coral" />}
        {w.note}
      </p>
      {live && !session.profile && !session.loading && <p className="text-sm text-paper/70">Not signed in. Sign in on the demo users page to see live flights.</p>}
      {!online && <p className="text-sm text-paper/70">Offline: no Supabase client. Demo flights only.</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <div className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-6 text-center">
            <p className="text-sm font-bold tracking-widest text-paper/60 uppercase">Pigeon time · {world}</p>
            <p className="font-display text-6xl font-bold tabular-nums md:text-8xl">{clockText(t)}</p>
            <p className="font-display text-xl text-paper/70">
              {dayText(t)} · {mult}x speed
            </p>
            <div className="mt-5">
              <DirectorPanel big extra={(ctx) => <BringHome {...ctx} />} />
            </div>
          </div>

          <div className="overflow-hidden rounded-[2rem] border-2 border-paper/30">
            <p className="bg-paper/10 px-4 py-2 text-sm font-bold tracking-wide text-paper/80 uppercase">Director view: every pigeon in this world (players never see this)</p>
            <div className="relative h-[420px] xl:h-[480px]">
              <MultiFlightMap flights={flights} pigeonsById={pigeonsById} usersById={usersById} selectedFlightId={selected} onSelectFlight={setSelected} />
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <FlightList
            flights={flights}
            usersById={usersById}
            pigeonsById={pigeonsById}
            selected={selected}
            onSelect={setSelected}
            title={live ? 'Live flights' : 'Demo flights'}
            loading={loading}
            error={error ? `${error.code}: ${error.message}` : null}
            emptyText={live ? 'No flights visible to this account. Quiet skies.' : 'No demo flights. The demo flock is on strike.'}
            onRetry={live ? () => void liveFlights.refetch() : undefined}
          />
          {!live && <p className="text-xs text-paper/60">Try 3600x. Select Sloth (Cambridge to Edinburgh) to watch the race.</p>}
          <ForceEvent />
          <DemoScript />
          {online && (
            <Link to="/secrets/users" className="inline-flex items-center gap-2 font-display font-semibold text-sun underline">
              <Icon name="users" size={18} /> Switch demo user
            </Link>
          )}
        </div>
      </div>
    </StaffFrame>
  );
}
