import { useState } from 'react';
import { Link } from 'react-router-dom';
import { now } from '../clock';
import { DirectorPanel, MultiFlightMap } from '../map';
import { buildDemoWorld } from '../map/demoFlights';

export default function Director() {
  // Demo data until useMyFlights() (U2) exists. Built once so departures stay fixed.
  const [world] = useState(() => buildDemoWorld(now()));
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative h-[60%] md:h-full md:flex-1">
        <MultiFlightMap
          flights={world.flights}
          pigeonsById={world.pigeonsById}
          usersById={world.usersById}
          selectedFlightId={selected}
          onSelectFlight={setSelected}
        />
      </div>
      <aside className="flex h-[40%] flex-col gap-3 overflow-y-auto p-4 md:h-full md:w-96">
        <h1 className="text-xl font-semibold">Director</h1>
        <DirectorPanel />
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Demo flights</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {world.flights.map(({ flight }) => (
              <li key={flight.id}>
                <button
                  onClick={() => setSelected(flight.id === selected ? null : flight.id)}
                  className={`w-full rounded border px-2 py-1 text-left ${flight.id === selected ? 'bg-slate-900 text-white' : 'bg-white'}`}
                >
                  {flight.kind}: {flight.id.replace('demo-', '')}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">Try 3600x. Select demo-target to watch the race.</p>
        </section>
        <Link className="mt-auto text-sm text-sky-700 underline" to="/">
          Home
        </Link>
      </aside>
    </div>
  );
}
