import { useState } from 'react';
import { Link } from 'react-router-dom';
import { clockText, dayText, jumpTo, useClockState, useNow } from '../mock/clock';
import { DEMO_BEATS } from '../mock/data';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { WarpControl } from '../ui/Shell';
import SkyMap from '../ui/SkyMap';
import { FLIGHTS } from '../mock/data';
import { Button, cx } from '../ui/kit';

const WORLDS = [
  { id: 'main', label: 'main', note: 'The pre-sent flights live here. Leave it at 1× until the pitch.', locked: true },
  { id: 'rehearsal-3', label: 'rehearsal-3', note: 'Throwaway world. Warp it as much as you like.', locked: false },
];

export default function Director() {
  const now = useNow(200);
  const { mult, paused } = useClockState();
  const [world, setWorld] = useState('rehearsal-3');
  const [done, setDone] = useState<number[]>([]);
  const w = WORLDS.find((x) => x.id === world)!;

  return (
    <div className="min-h-full bg-ink text-paper">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8">
        <header className="flex flex-wrap items-center gap-3">
          <Pigeon size={44} skin="night" personality="showoff" />
          <div>
            <h1 className="text-3xl font-bold">Director’s booth</h1>
            <p className="text-sm text-paper/70">Whatever you do here moves the clock on every screen in this world.</p>
          </div>
          <Link to="/" className="ml-auto text-sm font-bold text-sun underline">
            design index
          </Link>
        </header>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Clock world">
          {WORLDS.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={world === x.id}
              onClick={() => setWorld(x.id)}
              className={cx('inline-flex items-center gap-1.5 rounded-full border-2 px-4 py-1.5 font-display font-semibold', world === x.id ? 'border-sun bg-sun text-ink' : 'border-paper/30 hover:border-paper')}
            >
              <Icon name={x.locked ? 'lock' : 'flask'} size={16} />
              {x.label}
            </button>
          ))}
        </div>
        <p className={cx('flex items-center gap-2 rounded-2xl border-2 px-4 py-2 text-sm font-semibold', w.locked ? 'border-coral bg-coral/20' : 'border-mint bg-mint/15')}>
          {w.locked && <Icon name="warning" size={18} className="text-coral" />}
          {w.note}
        </p>

        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            <div className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-6 text-center">
              <p className="text-sm font-bold tracking-widest text-paper/60 uppercase">Pigeon time · {world}</p>
              <p className="font-display text-6xl font-bold tabular-nums md:text-8xl">{clockText(now)}</p>
              <p className="font-display text-xl text-paper/70">
                {dayText(now)} · {paused ? 'paused' : `${mult}× speed`}
              </p>
              <div className="mt-5 flex justify-center text-ink">
                <WarpControl big />
              </div>
              <div className="mt-4 flex flex-wrap justify-center gap-2 text-ink">
                <Button tone="paper" size="sm" onClick={() => jumpTo(0)} disabled={w.locked}>
                  <Icon name="replay" size={16} /> Reset to 14:00
                </Button>
                <Button tone="coral" size="sm" disabled={w.locked} title="Time goes backwards. Re-seed the data afterwards.">
                  Reset to real time
                </Button>
              </div>
              <p className="mt-3 text-xs text-paper/60">Keep the chase at 600× or slower, or the audience will blink and miss it.</p>
            </div>
            <div className="overflow-hidden rounded-[2rem] border-2 border-paper/30">
              <p className="bg-paper/10 px-4 py-2 text-sm font-bold tracking-wide text-paper/80 uppercase">Director view: every pigeon in this world (players never see this)</p>
              <SkyMap flights={FLIGHTS} crop className="h-[420px] xl:h-[480px]" />
            </div>
          </div>

          <section className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-5">
            <h2 className="mb-3 text-xl font-semibold">Demo script</h2>
            <ol className="space-y-2">
              {DEMO_BEATS.map((b, i) => {
                const on = done.includes(i);
                return (
                  <li key={i}>
                    <button
                      onClick={() => setDone((d) => (on ? d.filter((x) => x !== i) : [...d, i]))}
                      className={cx('flex w-full gap-3 rounded-2xl border-2 p-3 text-left transition', on ? 'border-mint bg-mint/15 opacity-60' : 'border-paper/20 hover:border-paper/60')}
                    >
                      <span className={cx('grid size-7 shrink-0 place-items-center rounded-full border-2 font-display text-sm font-bold', on ? 'border-mint bg-mint text-ink' : 'border-paper/50')}>{on ? <Icon name="check" size={14} stroke={2.8} /> : i + 1}</span>
                      <span>
                        <span className="font-display font-semibold">
                          {b.beat} <span className="text-xs text-paper/50">{b.t}</span>
                        </span>
                        <span className="block text-sm text-paper/70">{b.line}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
