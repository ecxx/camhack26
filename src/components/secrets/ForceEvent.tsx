import { writeForcedEvent, useForcedEvent, type ForcedEvent } from '../../api/forceEvent';
import { MARRIAGE_MIN_PIGEONS } from '../../api/contract';
import Icon, { type IconName } from '../../ui/Icon';
import { cx } from '../../ui/kit';

const OPTIONS: readonly { id: ForcedEvent | null; label: string; icon: IconName }[] = [
  { id: null, label: 'None', icon: 'close' },
  { id: 'max', label: 'Flew into Max', icon: 'bandage' },
  { id: 'married', label: 'Marriage', icon: 'heart' },
];

/** Demo only: arm one event for the next send of this browser. The send clears it (live, any tab). */
export default function ForceEvent() {
  const armed = useForcedEvent();
  const on = OPTIONS.find((o) => o.id === armed);
  return (
    <section className="rounded-[2rem] border-2 border-paper/30 bg-white/5 p-5">
      <h2 className="mb-1 text-xl font-semibold">Force the next send</h2>
      <p className="mb-3 text-sm text-paper/70">
        {on?.id ? (
          <>
            Armed: <b className="text-sun">{on.label}</b>. The next message from this browser gets it early in the flight (first recipient only).
          </>
        ) : (
          'Nothing armed. The next send flies as normal.'
        )}
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Force the next send">
        {OPTIONS.map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={armed === o.id}
            onClick={() => writeForcedEvent(o.id)}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-sm font-bold',
              armed === o.id ? 'border-sun bg-sun text-ink' : 'border-paper/30 hover:border-paper',
            )}
          >
            <Icon name={o.icon} size={14} /> {o.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-paper/60">Marriage needs {MARRIAGE_MIN_PIGEONS} or more pigeons in the loft of the sender. It clears itself after one send.</p>
    </section>
  );
}
