import { useState } from "react";
import {
  FEED_COST_SEEDS,
  ContractError,
  feedPigeon,
  renamePigeon,
  usePigeonStatuses,
  type PigeonWithStatus,
} from "../api/contract";
import { useNow } from "../clock";
import PigeonBadge from "../components/pigeons/PigeonBadge";

function Row({
  item,
  nowMs,
  onChanged,
}: {
  item: PigeonWithStatus;
  nowMs: number;
  onChanged: () => void;
}) {
  const { pigeon } = item;
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setMsg(
        e instanceof ContractError && e.code === "invalid"
          ? "Not enough seeds. Wait for a pigeon to bring some home."
          : e instanceof Error
            ? e.message
            : "Something went wrong",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="space-y-2 rounded-lg border border-slate-200 p-3">
      <PigeonBadge pigeon={pigeon} status={item.status} nowMs={nowMs} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => feedPigeon(pigeon.id))}
          className="rounded bg-amber-500 px-3 py-1 text-sm text-white disabled:opacity-40"
        >
          Feed ({FEED_COST_SEEDS} 🌾)
        </button>
        {name === null ? (
          <button
            type="button"
            className="text-sm text-sky-700 underline"
            onClick={() => setName(pigeon.name)}
          >
            Rename
          </button>
        ) : (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const n = name.trim();
              if (!n) return;
              void run(() => renamePigeon(pigeon.id, n)).then(() =>
                setName(null),
              );
            }}
          >
            <input
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              className="w-32 rounded border border-slate-300 px-2 py-1 text-sm"
              aria-label="New name"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded border px-2 py-1 text-sm"
            >
              Save
            </button>
            <button
              type="button"
              className="text-sm text-slate-500"
              onClick={() => setName(null)}
            >
              Cancel
            </button>
          </form>
        )}
      </div>
      {msg && (
        <p role="alert" className="text-sm text-red-700">
          {msg}
        </p>
      )}
    </li>
  );
}

export default function Pigeons() {
  const pigeons = usePigeonStatuses();
  const nowMs = useNow(1000);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Your pigeons</h1>
      <p className="text-sm text-slate-600">
        A hungry pigeon flies slower. Feed it before a long flight.
      </p>
      {pigeons.error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
          {pigeons.error.message}
        </p>
      )}
      {pigeons.loading && <p className="text-sm text-slate-500">Loading…</p>}
      <ul className="space-y-2">
        {pigeons.data.map((p) => (
          <Row
            key={p.pigeon.id}
            item={p}
            nowMs={nowMs}
            onChanged={() => void pigeons.refetch()}
          />
        ))}
      </ul>
    </main>
  );
}
