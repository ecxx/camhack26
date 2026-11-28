import { Link } from 'react-router-dom';
import { minsOf, useNow } from '../mock/clock';
import { MY_FLIGHTS, PIGEONS, positionAt } from '../mock/data';
import Icon from '../ui/Icon';
import { AirCard } from '../ui/LettersLayout';
import Pigeon from '../ui/Pigeon';
import SkyMap from '../ui/SkyMap';
import { Card, Squiggle, SectionTitle } from '../ui/kit';

/** The /inbox right pane on desktop. Below lg the layout hides it and shows the list page. */
export default function Inbox() {
  const nowMin = minsOf(useNow(1000));
  const out = MY_FLIGHTS.filter((f) => {
    const s = positionAt(f, nowMin).state;
    return s === 'flying' || s === 'stalled';
  });
  const home = PIGEONS.filter((p) => p.status === 'home').length;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-6 xl:px-10">
      <header>
        <h1 className="text-3xl font-bold">Your pigeons</h1>
        <Squiggle />
        <p className="mt-2 text-ink-soft">
          {out.length} out · {home} at home
        </p>
      </header>

      <section>
        <SectionTitle aside={<Link to="/sky" className="text-sm font-bold text-sky-deep underline decoration-2 underline-offset-2">Open the sky →</Link>}>
          Up in the air
        </SectionTitle>
        {out.length === 0 ? (
          <p className="text-ink-soft">Nobody out there. Quiet skies.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
            {out.map((f) => (
              <AirCard key={f.id} f={f} nowMin={nowMin} />
            ))}
          </div>
        )}
      </section>

      <div className="grid items-stretch gap-6 xl:grid-cols-[3fr_2fr]">
        <Card className="overflow-hidden !p-0">
          <SkyMap flights={out} compact nowMin={nowMin} clouds={false} className="aspect-[16/10] w-full" />
        </Card>
        <Card tone="sun" className="flex flex-col items-center justify-center gap-2 p-6 text-center">
          <Pigeon size={96} skin="classic" personality="loyal" />
          <p className="font-display text-2xl font-bold">Pick a letter</p>
          <p className="text-ink-soft">Or write a new one.</p>
          <p className="inline-flex items-center gap-1 text-sm font-bold text-ink-soft">
            <Icon name="bird" size={14} /> They get there when they get there.
          </p>
        </Card>
      </div>
    </div>
  );
}
