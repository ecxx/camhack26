import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { now, useNow } from '../clock';
import { hasBackend, useSession, useUsers } from '../api/auth';
import { useMyFlights } from '../api/flights';
import { usePigeons } from '../api/pigeons';
import type { FlightRec, PigeonRow, UserRow } from '../api/contract';
import DevUserSwitch from '../app/DevUserSwitch';
import { DirectorPanel, MultiFlightMap } from '../map';
import { buildDemoWorld } from '../map/demoFlights';
import { flightEndInfos } from '../map/MultiFlightMap';

type Source = 'live' | 'demo';
type Status = 'waiting' | 'in the air' | 'landed' | 'lost' | 'caught';

const toMap = <T extends { id: string }>(rows: readonly T[]): Map<string, T> => new Map(rows.map((r) => [r.id, r]));

/** Status at virtual time t. Reveals an outcome only after its time has passed. */
function statusAt(rec: FlightRec, endAt: number | undefined, how: string | undefined, t: number): Status {
  if (t < rec.flight.departsAt) return 'waiting';
  const end = endAt ?? rec.flight.arrivesAt;
  if (t < end) return 'in the air';
  if (how === 'lost') return 'lost';
  if (how === 'intercepted' || how === 'caught') return 'caught';
  return 'landed';
}

export default function Director() {
  const session = useSession();
  const online = hasBackend();
  const [choice, setChoice] = useState<Source | null>(null);
  const source: Source = !online ? 'demo' : (choice ?? (session.profile ? 'live' : 'demo'));
  const [selected, setSelected] = useState<string | null>(null);

  // Built once so demo departures stay fixed.
  const [world] = useState(() => buildDemoWorld(now()));

  const liveFlights = useMyFlights();
  const myPigeons = usePigeons();
  const liveIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of liveFlights.data) {
      if (r.meta.fromUser) ids.add(r.meta.fromUser);
      if (r.meta.toUser) ids.add(r.meta.toUser);
    }
    return [...ids].sort();
  }, [liveFlights.data]);
  const liveUsers = useUsers(liveIds);

  const live = source === 'live';
  const flights: readonly FlightRec[] = live ? liveFlights.data : world.flights;
  const liveUsersById = useMemo(() => toMap<UserRow>(liveUsers.data), [liveUsers.data]);
  const livePigeonsById = useMemo(() => toMap<PigeonRow>(myPigeons.data), [myPigeons.data]);
  const usersById = live ? liveUsersById : world.usersById;
  const pigeonsById = live ? livePigeonsById : world.pigeonsById;

  const pickSource = (s: Source) => {
    setChoice(s);
    setSelected(null);
  };

  const loading = live && (liveFlights.loading || (liveIds.length > 0 && liveUsers.loading));
  const error = live ? (liveFlights.error ?? liveUsers.error) : null;

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative h-[60%] md:h-full md:flex-1">
        <MultiFlightMap
          flights={flights}
          pigeonsById={pigeonsById}
          usersById={usersById}
          selectedFlightId={selected}
          onSelectFlight={setSelected}
        />
      </div>
      <aside className="flex h-[40%] flex-col gap-3 overflow-y-auto p-4 md:h-full md:w-96">
        <h1 className="text-xl font-semibold">Director</h1>
        <section className="space-y-1 text-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Source</h2>
          <div className="flex gap-2">
            {(['live', 'demo'] as const).map((s) => (
              <button
                key={s}
                disabled={s === 'live' && !online}
                onClick={() => pickSource(s)}
                className={`rounded border px-3 py-1 disabled:opacity-40 ${source === s ? 'bg-slate-900 text-white' : 'bg-white'}`}
              >
                {s === 'live' ? 'Live' : 'Demo'}
              </button>
            ))}
          </div>
          {live && !session.profile && !session.loading && (
            <p className="text-slate-500">Not signed in. Use the switch at the bottom left to sign in.</p>
          )}
          {!online && <p className="text-slate-500">Offline: no Supabase client. Demo flights only.</p>}
        </section>
        <DirectorPanel />
        <FlightList
          flights={flights}
          usersById={usersById}
          selected={selected}
          onSelect={setSelected}
          title={live ? 'Live flights' : 'Demo flights'}
          loading={loading}
          error={error ? `${error.code}: ${error.message}` : null}
          emptyText={live ? 'No flights visible to this account.' : 'No demo flights.'}
          onRetry={live ? () => void liveFlights.refetch() : undefined}
        />
        {!live && <p className="text-xs text-slate-500">Try 3600x. Select demo-target to watch the race.</p>}
        <Link className="mt-auto text-sm text-sky-700 underline" to="/">
          Home
        </Link>
      </aside>
      {online && <DevUserSwitch />}
    </div>
  );
}

interface FlightListProps {
  flights: readonly FlightRec[];
  usersById: ReadonlyMap<string, UserRow>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  title: string;
  loading: boolean;
  error: string | null;
  emptyText: string;
  onRetry?: () => void;
}

function FlightList({ flights, usersById, selected, onSelect, title, loading, error, emptyText, onRetry }: FlightListProps) {
  const t = useNow(1000);
  const infos = useMemo(() => flightEndInfos(flights), [flights]);
  const name = (id: string | null) => (id ? (usersById.get(id)?.username ?? id.slice(0, 6)) : '?');
  return (
    <section>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title} ({flights.length})
      </h2>
      {loading && <p className="mt-1 text-sm text-slate-500">Loading...</p>}
      {error && (
        <p className="mt-1 rounded bg-red-50 p-2 text-sm text-red-700">
          {error}{' '}
          {onRetry && (
            <button className="underline" onClick={onRetry}>
              Retry
            </button>
          )}
        </p>
      )}
      {!loading && !error && flights.length === 0 && <p className="mt-1 text-sm text-slate-500">{emptyText}</p>}
      <ul className="mt-1 space-y-1 text-sm">
        {flights.map((rec) => {
          const { flight, meta } = rec;
          const info = infos.get(flight.id);
          const status = statusAt(rec, info?.atMs, info?.how, t);
          return (
            <li key={flight.id}>
              <button
                onClick={() => onSelect(flight.id === selected ? null : flight.id)}
                className={`w-full rounded border px-2 py-1 text-left ${flight.id === selected ? 'bg-slate-900 text-white' : 'bg-white'}`}
              >
                <span className="font-medium">{flight.kind}</span> {name(meta.fromUser)} &rarr; {name(meta.toUser)}
                <span className="float-right text-xs opacity-80">{status}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
