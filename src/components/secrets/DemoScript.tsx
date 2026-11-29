import { useState } from 'react';
import Icon from '../../ui/Icon';
import { cx } from '../../ui/kit';

// Static content: a short card for the presenter. The full text is in docs/DEMO.md.
// Every beat happens live: the director page forces the events, so no reseed is necessary.
const SETUP = [
  'Laptop: alice (Cambridge). Second screen: adrian (Edinburgh).',
  'Arm "Flew into Max" and "Next unsend always catches". Clock 1x.',
  'adrian starts to type in the chat with alice and does not send (stale typing).',
];

const BEATS = [
  { t: '0:00', beat: 'Hook', line: 'Every messaging app is racing to be instant. We went the other way.' },
  { t: '0:15', beat: 'Send live', line: 'Type a long message to adrian: the ETA grows while you type. Show the tracker QR.' },
  { t: '0:45', beat: 'Time warp', line: '600x: chaos events, Flew into Max early. Back to 1x after the beat. adrian opens the message when it lands.' },
  { t: '1:15', beat: 'Unsend', line: 'Send "Wrong chat, ignore this". Warp a few seconds, then Unsend. The race shows on the map: Caught.' },
  {
    t: '1:45',
    beat: 'Out of sync',
    line: 'adrian sends a long message, then "Eight is perfect!". Warp: the short one lands first. Lake District group: a different order on each screen. The first pigeon lands home with "Seen". "Adrian was typing… (6 hours ago)".',
  },
  { t: '2:25', beat: 'Marriage', line: 'Arm "Marriage", send to adrian, warp. "lost (eloped)", the married card, an egg in the loft.' },
  { t: '2:40', beat: 'Drone', line: 'On adrian: buy the mystery upgrade (first run) or use the drone pigeon (later runs). Send: classified tracker. "Birds aren\'t real."' },
  { t: 'Spare', beat: 'Hawk loss', line: 'Arm "Hawk loss" and send: the pigeon is lost to a hawk early in the flight.' },
];

const BETWEEN = 'Between runs: "Bring all pigeons home", feed the hungry pigeons in the loft, clock 1x, arm again.';

export default function DemoScript() {
  const [done, setDone] = useState<number[]>([]);
  return (
    <section className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-5">
      <h2 className="mb-1 text-xl font-semibold">Demo script</h2>
      <p className="mb-3 text-xs text-paper/60">See docs/DEMO.md.</p>
      <div className="mb-3 rounded-2xl border-2 border-sun/60 bg-sun/10 p-3 text-sm">
        <p className="font-display font-semibold">Before the run</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-paper/80">
          {SETUP.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      <ol className="space-y-2">
        {BEATS.map((b, i) => {
          const on = done.includes(i);
          return (
            <li key={b.beat}>
              <button
                type="button"
                onClick={() => setDone((d) => (on ? d.filter((x) => x !== i) : [...d, i]))}
                className={cx('flex w-full gap-3 rounded-2xl border-2 p-3 text-left transition', on ? 'border-mint bg-mint/15 opacity-60' : 'border-paper/20 hover:border-paper/60')}
              >
                <span className={cx('grid size-7 shrink-0 place-items-center rounded-full border-2 font-display text-sm font-bold', on ? 'border-mint bg-mint text-ink' : 'border-paper/50')}>
                  {on ? <Icon name="check" size={14} stroke={2.8} /> : i + 1}
                </span>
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
      <p className="mt-3 flex items-center gap-2 text-sm text-paper/80">
        <Icon name="replay" size={16} /> {BETWEEN}
      </p>
    </section>
  );
}
