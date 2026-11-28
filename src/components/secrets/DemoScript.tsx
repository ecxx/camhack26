import { useState } from 'react';
import Icon from '../../ui/Icon';
import { cx } from '../../ui/kit';

// Static content: the beats of docs/IDEA.md section 6.
const BEATS = [
  { t: '0:00', beat: 'Hook', line: 'Every messaging app is racing to be instant. We went the other way.' },
  { t: '0:15', beat: 'Send live', line: 'Type a message. The ETA grows. Show the QR code for the tracker.' },
  { t: '0:35', beat: 'Time warp', line: '600x. Headwind over the Pennines. Greggs event.' },
  { t: '1:05', beat: 'Unsend', line: 'Launch the interceptor. Two pigeons race. Caught mid-Greggs.' },
  { t: '1:35', beat: 'Group desync', line: 'Open the group chat on two screens. Each person reads a different order.' },
  { t: '2:15', beat: 'Receipts', line: 'A pigeon lands with a Seen receipt.' },
  { t: '2:30', beat: 'Close', line: 'The pre-sent message lands live on stage.' },
];

export default function DemoScript() {
  const [done, setDone] = useState<number[]>([]);
  return (
    <section className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-5">
      <h2 className="mb-3 text-xl font-semibold">Demo script</h2>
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
    </section>
  );
}
