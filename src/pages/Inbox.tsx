import { Link } from "react-router-dom";
import { useSeedBalance } from "../api/contract";
import Icon from "../ui/Icon";
import { AirCard, useAirFlights } from "../ui/LettersLayout";
import Pigeon from "../ui/Pigeon";
import { Card, SectionTitle, SeedPill, Squiggle } from "../ui/kit";

/** The /inbox right pane on desktop. Below lg the layout hides it and shows the list page. */
export default function Inbox() {
  const { nowMs, out, pigeonById, placeOf, home } = useAirFlights();
  const seeds = useSeedBalance();

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-6 xl:px-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Your pigeons</h1>
          <Squiggle />
          <p className="mt-2 text-ink-soft">
            {out.length} out · {home} at home
          </p>
        </div>
        {!seeds.loading && <SeedPill seeds={seeds.data} />}
      </header>

      <section>
        <SectionTitle
          aside={
            <Link to="/sky" className="text-sm font-bold text-sky-deep underline decoration-2 underline-offset-2">
              Open the sky →
            </Link>
          }
        >
          Up in the air
        </SectionTitle>
        {out.length === 0 ? (
          <p className="text-ink-soft">Nobody out there. Quiet skies.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
            {out.map((r) => (
              <AirCard
                key={r.flight.id}
                rec={r}
                pigeon={r.flight.pigeonId ? pigeonById.get(r.flight.pigeonId) : undefined}
                nowMs={nowMs}
                fromLabel={placeOf(r.meta.fromUser)}
                toLabel={placeOf(r.meta.toUser)}
              />
            ))}
          </div>
        )}
      </section>

      {/* TODO(port): the design shows a small sky map here. Add MultiFlightMap when the map agent confirms a compact mode. */}
      <Card tone="sun" className="flex flex-col items-center justify-center gap-2 p-6 text-center">
        <Pigeon size={96} skin="classic" personality="loyal" />
        <p className="font-display text-2xl font-bold">Pick a letter</p>
        <p className="text-ink-soft">Or write a new one.</p>
        <p className="inline-flex items-center gap-1 text-sm font-bold text-ink-soft">
          <Icon name="bird" size={14} /> They get there when they get there.
        </p>
      </Card>
    </div>
  );
}
