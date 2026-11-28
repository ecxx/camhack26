import type { PigeonWithStatus } from '../../api/contract';
import PigeonBadge from './PigeonBadge';

export interface PigeonPickerProps {
  pigeons: readonly PigeonWithStatus[];
  /** The other members of the conversation, one pigeon each. */
  recipients: readonly { id: string; name: string }[];
  /** recipient id -> pigeon id. */
  value: Readonly<Record<string, string>>;
  onChange: (next: Record<string, string>) => void;
  nowMs: number;
}

export default function PigeonPicker({ pigeons, recipients, value, onChange, nowMs }: PigeonPickerProps) {
  const free = pigeons.filter((p) => p.status === 'home');
  const missing = recipients.length - free.length;
  const usedBy = (pigeonId: string) => Object.entries(value).find(([, id]) => id === pigeonId)?.[0];

  const pick = (recipientId: string, pigeonId: string) => {
    const next = { ...value };
    for (const [r, id] of Object.entries(next)) if (id === pigeonId) delete next[r];
    if (value[recipientId] === pigeonId) delete next[recipientId];
    else next[recipientId] = pigeonId;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {missing > 0 && (
        <p role="alert" className="rounded bg-amber-50 p-2 text-sm text-amber-900">
          You need {recipients.length} free pigeon{recipients.length === 1 ? '' : 's'}. Scatter some breadcrumbs?
        </p>
      )}
      {recipients.map((r) => (
        <fieldset key={r.id} className="rounded border border-slate-200 p-2">
          <legend className="px-1 text-xs text-slate-500">Pigeon to {r.name}</legend>
          <ul className="space-y-1">
            {pigeons.map((p) => {
              const selectable = p.status === 'home';
              const other = usedBy(p.pigeon.id);
              const taken = other != null && other !== r.id;
              const selected = value[r.id] === p.pigeon.id;
              return (
                <li key={p.pigeon.id}>
                  <button
                    type="button"
                    disabled={!selectable || taken}
                    aria-pressed={selected}
                    onClick={() => pick(r.id, p.pigeon.id)}
                    className={`w-full rounded px-2 py-1 text-left ${
                      selected ? 'bg-sky-100 ring-2 ring-sky-500' : 'hover:bg-slate-50'
                    } disabled:cursor-not-allowed disabled:opacity-40`}
                  >
                    <PigeonBadge pigeon={p.pigeon} status={p.status} nowMs={nowMs} />
                  </button>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}
