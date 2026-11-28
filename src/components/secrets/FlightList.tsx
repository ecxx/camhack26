import { useMemo } from 'react';
import type { FlightRec, PigeonRow, UserRow } from '../../api/contract';
import { useNow } from '../../clock';
import { flightEndInfos } from '../../map/MultiFlightMap';
import { Chip, cx } from '../../ui/kit';
import type { Tone } from '../../ui/meta';

type Status = 'waiting' | 'in the air' | 'landed' | 'lost' | 'caught';
const STATUS_TONE: Record<Status, Tone> = { waiting: 'paper', 'in the air': 'sky', landed: 'mint', lost: 'coral', caught: 'lilac' };

/** Status at virtual time t. Reveals an outcome only after its time has passed. */
function statusAt(rec: FlightRec, endAt: number | undefined, how: string | undefined, t: number): Status {
  if (t < rec.flight.departsAt) return 'waiting';
  const end = endAt ?? rec.flight.arrivesAt;
  if (t < end) return 'in the air';
  if (how === 'lost') return 'lost';
  if (how === 'intercepted' || how === 'caught') return 'caught';
  return 'landed';
}

export interface FlightListProps {
  flights: readonly FlightRec[];
  usersById: ReadonlyMap<string, UserRow>;
  pigeonsById: ReadonlyMap<string, PigeonRow>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  title: string;
  loading: boolean;
  error: string | null;
  emptyText: string;
  onRetry?: () => void;
}

/** Staff list of flights. Dark surface. */
export default function FlightList({ flights, usersById, pigeonsById, selected, onSelect, title, loading, error, emptyText, onRetry }: FlightListProps) {
  const t = useNow(1000);
  const infos = useMemo(() => flightEndInfos(flights), [flights]);
  const name = (id: string | null) => (id ? (usersById.get(id)?.username ?? id.slice(0, 6)) : '?');
  return (
    <section className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-5">
      <h2 className="mb-3 text-xl font-semibold">
        {title} ({flights.length})
      </h2>
      {loading && <p className="text-sm text-paper/70">Counting pigeons...</p>}
      {error && (
        <p className="rounded-2xl bg-coral/20 p-2 text-sm font-semibold">
          {error}{' '}
          {onRetry && (
            <button type="button" className="underline" onClick={onRetry}>
              Retry
            </button>
          )}
        </p>
      )}
      {!loading && !error && flights.length === 0 && <p className="text-sm text-paper/70">{emptyText}</p>}
      <ul className="space-y-2 text-sm">
        {flights.map((rec) => {
          const { flight, meta } = rec;
          const info = infos.get(flight.id);
          const status = statusAt(rec, info?.atMs, info?.how, t);
          const pigeon = flight.pigeonId ? pigeonsById.get(flight.pigeonId)?.name : null;
          return (
            <li key={flight.id}>
              <button
                type="button"
                onClick={() => onSelect(flight.id === selected ? null : flight.id)}
                className={cx('flex w-full items-center gap-2 rounded-2xl border-2 px-3 py-2 text-left', flight.id === selected ? 'border-sun bg-sun text-ink' : 'border-paper/20 hover:border-paper/60')}
              >
                <span className="min-w-0 flex-1">
                  <span className="font-display font-semibold">{flight.kind}</span>
                  {pigeon && <span className="opacity-70"> · {pigeon}</span>}
                  <span className="block truncate opacity-80">
                    {name(meta.fromUser)} {'→'} {name(meta.toUser)}
                  </span>
                </span>
                <Chip tone={STATUS_TONE[status]} className="text-ink">
                  {status}
                </Chip>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
