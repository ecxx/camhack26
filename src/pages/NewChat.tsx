import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  MAX_GROUP_MEMBERS,
  createGroup,
  findOrCreateDirect,
  searchUsers,
  useSession,
  type UserRow,
} from "../api/contract";

const MAX_PICKED = MAX_GROUP_MEMBERS - 1;

export default function NewChat() {
  const navigate = useNavigate();
  const session = useSession();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserRow[]>([]);
  const [picked, setPicked] = useState<UserRow[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    let live = true;
    const id = setTimeout(() => {
      searchUsers(q)
        .then(
          (r) => live && setResults(r.filter((u) => u.id !== session.userId)),
        )
        .catch(
          (e: unknown) =>
            live && setError(e instanceof Error ? e.message : "Search failed"),
        );
    }, 250);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [query, session.userId]);

  const toggle = (u: UserRow) => {
    setError(null);
    setPicked((p) => {
      if (p.some((x) => x.id === u.id)) return p.filter((x) => x.id !== u.id);
      if (p.length >= MAX_PICKED) return p;
      return [...p, u];
    });
  };

  const canStart =
    picked.length === 1 || (picked.length >= 2 && title.trim().length > 0);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const conv =
        picked.length === 1
          ? await findOrCreateDirect(picked[0].id)
          : await createGroup({
              title: title.trim(),
              memberIds: picked.map((u) => u.id),
            });
      navigate(`/c/${conv.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the chat");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">New chat</h1>
        <Link to="/inbox" className="text-sm text-sky-700 underline">
          Back to inbox
        </Link>
      </div>

      <label className="block text-sm">
        <span className="mb-1 block text-slate-600">
          Find a friend by username
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Start typing…"
          className="w-full rounded border border-slate-300 p-2"
          autoFocus
        />
      </label>

      {results.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded border border-slate-200">
          {results.map((u) => {
            const on = picked.some((x) => x.id === u.id);
            return (
              <li key={u.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(u)}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left ${on ? "bg-sky-50" : "hover:bg-slate-50"}`}
                >
                  <span>
                    <span className="font-medium">{u.username}</span>
                    <span className="ml-2 text-xs text-slate-500">
                      {u.home_label}
                    </span>
                  </span>
                  <span className="text-xs text-sky-700">
                    {on ? "Picked" : "Pick"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {query.trim() && results.length === 0 && (
        <p className="text-sm text-slate-500">
          No pigeon fanciers found with that name.
        </p>
      )}

      {picked.length > 0 && (
        <section className="space-y-2 rounded-lg bg-slate-50 p-3">
          <p className="text-sm">
            Chatting with:{" "}
            <strong>{picked.map((u) => u.username).join(", ")}</strong>
            <span className="ml-2 text-xs text-slate-500">
              (up to {MAX_PICKED})
            </span>
          </p>
          {picked.length >= 2 && (
            <label className="block text-sm">
              <span className="mb-1 block text-slate-600">Group name</span>
              <input
                value={title}
                maxLength={60}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Saturday plans"
                className="w-full rounded border border-slate-300 p-2"
              />
            </label>
          )}
          <button
            type="button"
            disabled={!canStart || busy}
            onClick={() => void start()}
            className="rounded bg-sky-600 px-4 py-2 text-white disabled:opacity-40"
          >
            {picked.length === 1 ? "Open chat" : "Create group"}
          </button>
        </section>
      )}
      {error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
          {error}
        </p>
      )}
    </main>
  );
}
