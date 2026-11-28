import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  MAX_GROUP_MEMBERS,
  createGroup,
  findOrCreateDirect,
  searchUsers,
  usePigeonStatuses,
  useSession,
  type UserRow,
} from "../api/contract";
import { haversineKm } from "../engine";
import Icon from "../ui/Icon";
import { toneOf } from "../ui/LettersLayout";
import { Avatar, Button, Card, Squiggle, cx } from "../ui/kit";
import { durText } from "../ui/time";

const MAX_PICKED = MAX_GROUP_MEMBERS - 1;
/** Base pigeon speed for the "one way" hint, as in the design. */
const HINT_KMH = 80;

export default function NewChat() {
  const navigate = useNavigate();
  const session = useSession();
  const statuses = usePigeonStatuses();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserRow[]>([]);
  const [picked, setPicked] = useState<UserRow[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = session.profile;
  const free = statuses.data.filter((p) => p.status === "home").length;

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
            live && setError(e instanceof Error ? e.message : "The search got lost in the fog. Try again."),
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

  const kmTo = (u: UserRow) =>
    me
      ? Math.round(haversineKm([me.home_lng, me.home_lat], [u.home_lng, u.home_lat]))
      : null;

  const canStart =
    picked.length === 1 || (picked.length >= 2 && title.trim().length > 0);
  // One pigeon for each person. The chat page needs it to send, so warn early.
  const short = picked.length > free && !statuses.loading;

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
      navigate(`/chat/${conv.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The ink ran dry. Could not start the chat, so try again.");
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-6 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-3xl font-bold">New letter</h1>
        <Squiggle color="var(--color-sky-deep)" />
        <p className="mt-2 text-ink-soft">
          Pick up to {MAX_PICKED} friends. Everyone gets their own pigeon.
        </p>
      </div>

      <div className="relative">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-full border-2 border-ink bg-white py-3 pr-4 pl-11 shadow-sticker-sm outline-none"
          placeholder="Search the flock by username"
          aria-label="Find a friend by username"
          autoFocus
        />
        <Icon name="search" size={18} className="absolute top-1/2 left-4 -translate-y-1/2" />
      </div>

      {results.length > 0 && (
        <ul className="space-y-3">
          {results.map((u) => {
            const on = picked.some((x) => x.id === u.id);
            const km = kmTo(u);
            return (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => toggle(u)}
                  aria-pressed={on}
                  className={cx(
                    "flex w-full items-center gap-3 rounded-3xl border-2 border-ink p-3 text-left transition",
                    on ? "bg-sun-soft shadow-sticker" : "bg-white shadow-sticker-sm hover:-translate-y-0.5",
                  )}
                >
                  <Avatar tone={toneOf(u.id)} size={48}>
                    {u.username[0].toUpperCase()}
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-lg font-semibold">{u.username}</span>
                    <span className="block text-sm text-ink-soft">
                      {u.home_label}
                      {km != null && ` · ${km.toLocaleString("en-GB")} km · ~${durText((km / HINT_KMH) * 60)} one way`}
                    </span>
                  </span>
                  <span className={cx("grid size-8 place-items-center rounded-full border-2 border-ink", on ? "bg-coral text-white" : "bg-white")}>
                    <Icon name={on ? "check" : "plus"} size={16} stroke={2.6} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {query.trim() && results.length === 0 && (
        <p className="text-ink-soft">No pigeon fanciers found with that name.</p>
      )}

      {error && (
        <p role="alert" className="rounded-2xl border-2 border-ink bg-coral-soft p-3 text-sm">
          {error}
        </p>
      )}

      <Card tone={short ? "coral" : "mint"} className="sticky bottom-4 mt-auto space-y-3 p-4">
        <div>
          <p className="font-display font-semibold">
            {picked.length === 0
              ? "Who’s it for?"
              : picked.length === 1
                ? `A letter to ${picked[0].username}`
                : `A flock of ${picked.length + 1}`}
          </p>
          {picked.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {picked.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggle(u)}
                  aria-label={`Remove ${u.username}`}
                  className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-sm font-semibold"
                >
                  {u.username} <Icon name="close" size={12} stroke={2.6} />
                </button>
              ))}
            </div>
          )}
          <p className="mt-1 text-sm text-ink-soft">
            {short
              ? `You need ${picked.length} pigeons at home and only have ${free}. Try breadcrumbs?`
              : `One pigeon each · ${free} at home`}
          </p>
        </div>
        {picked.length >= 2 && (
          <input
            value={title}
            maxLength={60}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Name your flock"
            aria-label="Group name"
            className="w-full rounded-full border-2 border-ink bg-white px-4 py-2 outline-none"
          />
        )}
        <Button tone="coral" disabled={!canStart || busy} onClick={() => void start()}>
          <Icon name="pen" size={18} /> {picked.length >= 2 ? "Start the flock" : "Write it"}
        </Button>
      </Card>
    </div>
  );
}
