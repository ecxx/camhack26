import {
  FORCE_CATCH_LAST_KEY,
  FORCE_EVENT_LAST_KEY,
  useForceCatch,
  useForceRecord,
  useForcedEvent,
  writeForceCatch,
  writeForcedEvent,
  type ForcedEvent,
  type ForceRecord,
} from '../../api/forceEvent';
import { MARRIAGE_MIN_PIGEONS } from '../../api/contract';
import Icon, { type IconName } from '../../ui/Icon';
import { cx } from '../../ui/kit';

const OPTIONS: readonly { id: ForcedEvent | null; label: string; icon: IconName }[] = [
  { id: null, label: 'None', icon: 'close' },
  { id: 'max', label: 'Flew into Max', icon: 'bandage' },
  { id: 'married', label: 'Marriage', icon: 'heart' },
  { id: 'lost', label: 'Hawk loss', icon: 'hawk' },
];

const labelOf = (e: ForceRecord['event']) => (e === 'catch' ? 'Catch' : (OPTIONS.find((o) => o.id === e)?.label ?? e));

/** Pure. The line about the last forced send or unsend. `armed`: the key still holds the same choice. */
export function lastText(what: 'send' | 'unsend', rec: ForceRecord | null, armed: boolean): string | null {
  if (!rec) return null;
  const still = armed ? ', still armed' : '';
  const tries = rec.tries != null ? ` (${rec.tries} tries, ${rec.ms ?? 0} ms)` : '';
  const head = `Last ${what} (${labelOf(rec.event)}):`;
  switch (rec.reason) {
    case 'done':
      return `${head} done${tries}.`;
    case 'late':
      return what === 'send' ? `${head} done, but late in the flight${tries}.` : `${head} caught, but soon after the launch${tries}.`;
    case 'not_found':
      return what === 'send' ? `${head} not found${still}${tries}.` : `${head} no catch possible${still}${tries}.`;
    case 'no_slot':
      return `${head} skipped, the loft has fewer than ${MARRIAGE_MIN_PIGEONS} pigeons${still}.`;
    case 'error':
      return `${head} hunt failed${still}.`;
    case 'insert_failed':
      return `${head} the insert failed${still}.`;
  }
}

function Last({ text, ok }: { text: string | null; ok: boolean }) {
  if (!text) return null;
  return (
    <p className={cx('mt-2 flex items-center gap-1.5 text-xs font-semibold', ok ? 'text-mint' : 'text-coral')}>
      <Icon name={ok ? 'check' : 'warning'} size={14} /> {text}
    </p>
  );
}

/** Demo only: arm one event for the next send, and a catch for the next unsend, of this browser (live, any tab). */
export default function ForceEvent() {
  const armed = useForcedEvent();
  const catchOn = useForceCatch();
  const lastSend = useForceRecord(FORCE_EVENT_LAST_KEY);
  const lastUnsend = useForceRecord(FORCE_CATCH_LAST_KEY);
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
      <Last text={lastText('send', lastSend, !!lastSend && lastSend.event === armed)} ok={!!lastSend?.ok} />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={catchOn}
          onClick={() => writeForceCatch(!catchOn)}
          className={cx(
            'inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-sm font-bold',
            catchOn ? 'border-sun bg-sun text-ink' : 'border-paper/30 hover:border-paper',
          )}
        >
          <Icon name="target" size={14} /> Next unsend always catches
        </button>
        <span className="text-xs text-paper/70">{catchOn ? 'Armed: the first chaser of the next unsend catches its target.' : 'Off: the next unsend flies as normal.'}</span>
      </div>
      <Last text={lastText('unsend', lastUnsend, catchOn)} ok={!!lastUnsend?.ok} />

      <p className="mt-3 text-xs text-paper/60">
        Marriage needs {MARRIAGE_MIN_PIGEONS} or more pigeons in the loft of the sender. Each choice clears itself after one send or unsend that gets it. When the hunt finds nothing, it stays armed.
      </p>
    </section>
  );
}
