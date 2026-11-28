import { Link } from 'react-router-dom';
import type { FlightRec, PigeonRow, UserRow } from '../../api/contract';
import { hasDrone, positionAt } from '../../engine';
import Pigeon from '../../ui/Pigeon';
import { Avatar, Meter } from '../../ui/kit';
import { FLIGHT_LABEL, flightColorKey, skinOf } from '../../ui/meta';
import { toneOf } from '../../ui/LettersLayout';
import { durText } from '../../ui/time';

export interface InfoRailProps {
  others: readonly UserRow[];
  /** km from me to each other member, by user id. */
  kmByUser: Readonly<Record<string, number>>;
  /** My flights of this conversation that are in the air. */
  flights: readonly FlightRec[];
  pigeonById: ReadonlyMap<string, PigeonRow>;
  nowMs: number;
}

/** The third pane on wide screens: the people in the chat and my pigeons that are out for it. */
export default function InfoRail({ others, kmByUser, flights, pigeonById, nowMs }: InfoRailProps) {
  return (
    <aside className="hidden h-full w-[300px] shrink-0 flex-col gap-5 overflow-y-auto border-l-2 border-ink bg-paper-2/60 p-4 xl:flex">
      <section>
        <h2 className="mb-2 font-display text-sm font-bold tracking-wide text-ink-soft uppercase">Who’s on the perch</h2>
        <ul className="space-y-2">
          {others.map((u) => {
            const km = kmByUser[u.id];
            return (
              <li key={u.id} className="flex items-center gap-3 rounded-2xl border-2 border-ink bg-white p-2 shadow-sticker-sm">
                <Avatar tone={toneOf(u.id)} size={40}>
                  {u.username[0].toUpperCase()}
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate font-display leading-tight font-semibold">{u.username}</p>
                  <p className="text-xs text-ink-soft">
                    {u.home_label}
                    {km != null && ` · ${km.toLocaleString('en-GB')} km · ~${durText((km / 80) * 60)} by pigeon`}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-display text-sm font-bold tracking-wide text-ink-soft uppercase">Your pigeons on the job</h2>
        {flights.length === 0 ? (
          <p className="rounded-2xl border-2 border-dashed border-ink/30 p-3 text-sm text-ink-soft">None of yours are out. All tucked up at home.</p>
        ) : (
          <ul className="space-y-2">
            {flights.map((r) => {
              const f = r.flight;
              const p = positionAt(f, nowMs);
              const pigeon = f.pigeonId ? pigeonById.get(f.pigeonId) : undefined;
              const frac = f.distanceKm > 0 ? p.km / f.distanceKm : 0;
              return (
                <li key={f.id}>
                  <Link to={`/sky?flight=${f.id}`} className="block rounded-2xl border-2 border-ink bg-white p-2.5 shadow-sticker-sm transition hover:-translate-y-0.5">
                    <div className="flex items-center gap-2">
                      <Pigeon size={32} skin={pigeon ? skinOf(pigeon) : undefined} personality={pigeon?.personality} flying={p.state === 'flying'} drone={hasDrone(f)} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display leading-tight font-semibold">{pigeon?.name ?? 'A pigeon'}</p>
                        <p className="truncate text-xs font-bold text-ink-soft">
                          {FLIGHT_LABEL[flightColorKey(f.kind, true)]}
                          {p.state === 'stalled' || p.state === 'detour' ? ` · ${p.label ?? 'stopped'}` : ''}
                        </p>
                      </div>
                    </div>
                    <Meter value={frac} tone="sky" label="Progress" className="mt-2" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {/* TODO(port): the design draws a small crop map here. Add MultiFlightMap once the map agent offers a compact mode. */}
      </section>
    </aside>
  );
}
