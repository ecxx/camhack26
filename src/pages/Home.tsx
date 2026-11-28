import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import towns from '../../fixtures/towns.json';
import { fetchWeather, samplePoints } from '../api/openMeteo';
import { now, setLocalMult, useClock, useNow } from '../clock';
import { buildFlight, feedAt, greatCirclePath, type Flight, type Position, type Town } from '../engine';
import { FlightMap } from '../map';

const CAMBRIDGE: [number, number] = [0.1218, 52.2053];
const EDINBURGH: [number, number] = [-3.1883, 55.9533];
const WARPS = [1, 60, 600, 3600];

/** Vertical slice: engine + weather fixture + map + clock, no Supabase. ?live=1 uses real Open-Meteo. */
async function buildDemoFlight(): Promise<Flight> {
  const live = new URLSearchParams(location.search).get('live') === '1';
  const weather = await fetchWeather(samplePoints(greatCirclePath(CAMBRIDGE, EDINBURGH), 5), {
    offline: !live,
    fixture: 'cambridge-edinburgh',
  });
  return buildFlight({
    id: `demo-cambridge-edinburgh-${live ? 'live' : 'fixture'}`,
    seed: 'demo',
    kind: 'delivery',
    pigeon: { id: 'demo-pigeon', personality: 'showoff', baseSpeedKmh: 80, fedAt: now() },
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt: now(),
    chars: 120,
    weather,
    weatherBaseMs: weather[0]?.startMs,
    towns: towns as Town[],
    eventMult: 0.6,
  });
}

const fmtDur = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

export default function Home() {
  const [flight, setFlight] = useState<Flight | null>(null);
  const [pos, setPos] = useState<Position | null>(null);
  const [run, setRun] = useState(0);
  const { mult } = useClock();
  const t = useNow(500);

  useEffect(() => {
    let cancelled = false;
    void buildDemoFlight().then((f) => !cancelled && setFlight(f));
    return () => {
      cancelled = true;
    };
  }, [run]);

  const onFrame = useCallback((p: Position) => setPos(p), []);
  const feed = useMemo(() => (flight ? feedAt(flight, t).reverse() : []), [flight, t]);

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative h-[55%] md:h-full md:flex-1">
        {flight ? <FlightMap flight={flight} onFrame={onFrame} /> : <p className="p-6">Loading weather...</p>}
      </div>
      <aside className="flex h-[45%] flex-col gap-3 overflow-y-auto p-4 md:h-full md:w-96">
        <header>
          <h1 className="text-xl font-semibold">PigeonPost</h1>
          <p className="text-sm text-slate-600">Demo flight: Cambridge to Edinburgh</p>
        </header>

        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Time warp (local only)</h2>
          <div className="mt-1 flex gap-2">
            {WARPS.map((w) => (
              <button
                key={w}
                onClick={() => setLocalMult(w)}
                className={`rounded border px-3 py-1 text-sm ${mult === w ? 'bg-slate-900 text-white' : 'bg-white'}`}
              >
                {w}x
              </button>
            ))}
            <button onClick={() => setRun((r) => r + 1)} className="ml-auto rounded border px-3 py-1 text-sm">
              Relaunch
            </button>
          </div>
        </section>

        {flight && pos && (
          <section className="text-sm">
            <p>
              State: <b>{pos.state}</b> &middot; {pos.km.toFixed(0)} / {flight.distanceKm.toFixed(0)} km
            </p>
            <p>
              Elapsed {fmtDur(t - flight.departsAt)} &middot; true ETA {fmtDur(flight.arrivesAt - t)} (spoiler: tracker
              shows a naive one)
            </p>
            {flight.timeline[pos.segmentIndex]?.windKmh != null && pos.state === 'flying' && (
              <p>
                Wind {flight.timeline[pos.segmentIndex].windKmh} km/h, {(flight.timeline[pos.segmentIndex].tailKmh ?? 0) >= 0 ? 'tail' : 'head'}
                {' '}component {Math.abs(flight.timeline[pos.segmentIndex].tailKmh ?? 0)} km/h
              </p>
            )}
            <p>Rain {flight.rainMm.toFixed(1)} mm &middot; damage {(flight.damage * 100).toFixed(0)}%</p>
          </section>
        )}

        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Event feed</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {feed.length === 0 && <li className="text-slate-500">Nothing yet. Try 3600x.</li>}
            {feed.map((e) => (
              <li key={e.atMs}>
                {fmtDur(e.atMs - (flight?.departsAt ?? 0))} in: {e.segment.label}
              </li>
            ))}
          </ul>
        </section>

        <nav className="mt-auto flex flex-wrap gap-3 text-sm text-sky-700 underline">
          <Link to="/c/demo">Conversation</Link>
          <Link to="/track/demo">Tracker</Link>
          <Link to="/director">Director</Link>
        </nav>
        <p className="text-xs text-slate-500">
          Map: OpenFreeMap &copy; OpenMapTiles, data from OpenStreetMap. Weather: Open-Meteo (CC BY 4.0).
        </p>
      </aside>
    </div>
  );
}
