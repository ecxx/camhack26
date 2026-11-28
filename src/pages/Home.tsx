import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useMyFlights,
  usePigeons,
  useSession,
  useSwaps,
  useUsers,
  type FlightRec,
  type PigeonRow,
  type UserRow,
} from "../api/contract";
import { getClock, now, useNow } from "../clock";
import {
  Detail,
  EmptySky,
  FlightRow,
  Legend,
  RaceBanner,
  type SkyCtx,
} from "../components/sky/SkyPanels";
import { viewOf } from "../components/sky/flightView";
import { MultiFlightMap, flightEndInfos, graceMs } from "../map";
import { buildDemoWorld } from "../map/demoFlights";
import { SkyClock } from "../ui/Shell";
import { LinkButton } from "../ui/kit";
import Icon from "../ui/Icon";

const toMap = <T extends { id: string }>(rows: readonly T[]): Map<string, T> =>
  new Map(rows.map((r) => [r.id, r]));

/** /sky: a full-bleed map of MY flights, with the list and the log of the selected flight. */
export default function Home() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("flight");
  const raceParam = params.get("race") === "1";

  const session = useSession();
  const offline = session.error?.code === "offline";
  const liveFlights = useMyFlights();
  const myPigeons = usePigeons();
  // Without a backend, show a local set of flights so the map still works. Built once: departures stay fixed.
  const [fallback] = useState(() => buildDemoWorld(now()));
  const localWorld = offline ? fallback : null;

  const myIds = useMemo(
    () => new Set(myPigeons.data.map((p) => p.id)),
    [myPigeons.data],
  );
  // The map shows only my own flights: flights of my pigeons (deliveries, returns, interceptors). No wild flights.
  const recs: readonly FlightRec[] = useMemo(() => {
    if (localWorld)
      return localWorld.flights.filter((r) => r.flight.kind !== "wild");
    return liveFlights.data.filter(
      (r) =>
        r.flight.kind !== "wild" &&
        r.flight.pigeonId != null &&
        myIds.has(r.flight.pigeonId),
    );
  }, [localWorld, liveFlights.data, myIds]);

  const recIds = useMemo(() => recs.map((r) => r.flight.id), [recs]);
  const swaps = useSwaps(recIds);

  const userIds = useMemo(() => {
    const ids = new Set<string>();
    if (session.userId) ids.add(session.userId);
    for (const r of recs) {
      if (r.meta.fromUser) ids.add(r.meta.fromUser);
      if (r.meta.toUser) ids.add(r.meta.toUser);
    }
    return [...ids].sort();
  }, [recs, session.userId]);
  const users = useUsers(userIds);
  const usersById = useMemo(
    () => localWorld?.usersById ?? toMap<UserRow>(users.data),
    [localWorld, users.data],
  );
  const pigeonsById = useMemo(
    () => localWorld?.pigeonsById ?? toMap<PigeonRow>(myPigeons.data),
    [localWorld, myPigeons.data],
  );

  const t = useNow(500);
  const ends = useMemo(() => flightEndInfos(recs), [recs]);
  const ctx: SkyCtx = { pigeonsById, usersById, ends, all: recs, t };

  const grace = graceMs(getClock().mult);
  const inAir = recs
    .filter((r) => {
      const end = ends.get(r.flight.id)?.atMs ?? r.flight.arrivesAt;
      return t >= r.flight.departsAt && t < end + grace;
    })
    .sort((a, b) => b.flight.departsAt - a.flight.departsAt);

  const selRec = recs.find((r) => r.flight.id === selected) ?? null;
  const chaser = selRec
    ? recs.find(
        (r) =>
          r.flight.kind === "intercept" &&
          r.flight.parentFlightId === selRec.flight.id,
      )
    : undefined;
  const race = raceParam && !!selRec && !!chaser;

  const pick = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id && id !== selected) next.set("flight", id);
    else next.delete("flight");
    setParams(next, { replace: true });
  };
  const leaveRace = () => setParams(new URLSearchParams(), { replace: true });

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative h-[62%] shrink-0 border-b-2 border-ink md:h-full md:flex-1 md:border-r-2 md:border-b-0">
        <MultiFlightMap
          flights={recs}
          pigeonsById={pigeonsById}
          usersById={usersById}
          selectedFlightId={selected}
          onSelectFlight={pick}
          swaps={swaps.data}
          myUserId={session.userId}
          labelMode="name"
          hideFlightPanel
          autoFrame
        />
        <div className="pointer-events-none absolute top-3 left-3 flex flex-col items-start gap-2 xl:top-5 xl:left-5">
          <span className="rounded-full border-2 border-ink bg-white px-3 py-1 text-sm shadow-sticker-sm">
            <SkyClock />
          </span>
        </div>
        {race && selRec && chaser && (
          <div className="absolute right-3 bottom-3 left-3 md:top-3 md:right-3 md:bottom-auto md:left-auto md:w-80 xl:top-5 xl:right-5">
            <RaceBanner target={selRec} chaser={chaser} ctx={ctx} />
          </div>
        )}
      </div>

      <aside className="min-h-0 flex-1 overflow-y-auto bg-paper p-4 md:w-[380px] md:flex-none md:p-5 xl:w-[420px] xl:p-6">
        {selRec ? (
          <Detail
            v={viewOf(selRec, ends, t)}
            ctx={ctx}
            race={race}
            onClose={() => (race ? leaveRace() : pick(null))}
          />
        ) : (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold">The sky</h1>
              <p className="text-sm text-ink-soft">
                Tap a pigeon to see how it’s getting on.
              </p>
            </div>
            <Legend />
            {inAir.length === 0 ? (
              <EmptySky />
            ) : (
              <div className="space-y-2">
                {inAir.map((r) => (
                  <FlightRow
                    key={r.flight.id}
                    v={viewOf(r, ends, t)}
                    ctx={ctx}
                    onPick={() => pick(r.flight.id)}
                  />
                ))}
              </div>
            )}
            <LinkButton to="/loft" tone="paper" size="sm">
              <Icon name="home" size={16} /> Back to the loft
            </LinkButton>
          </div>
        )}
      </aside>
    </div>
  );
}
