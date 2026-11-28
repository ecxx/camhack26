import { Link, useNavigate } from "react-router-dom";
import {
  useConversations,
  useSeedBalance,
  useSession,
  type ConversationSummary,
} from "../api/contract";
import ConversationListItem from "../components/chat/ConversationListItem";

function titleOf(c: ConversationSummary, myId: string | null): string {
  if (c.conversation.title) return c.conversation.title;
  const others = c.members.filter((m) => m.id !== myId).map((m) => m.username);
  return others.length ? others.join(", ") : "Just you";
}

function previewOf(c: ConversationSummary, myId: string | null): string | null {
  const others = c.members.filter((m) => m.id !== myId).map((m) => m.username);
  if (c.lastMessageAt == null) return null;
  return c.conversation.is_group
    ? `With ${others.join(", ")}`
    : "Open the chat";
}

export default function Inbox() {
  const session = useSession();
  const navigate = useNavigate();
  const convs = useConversations();
  const seeds = useSeedBalance();
  const myId = session.userId;
  const sorted = [...convs.data].sort(
    (a, b) =>
      (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0) ||
      b.conversation.created_at.localeCompare(a.conversation.created_at),
  );

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Inbox</h1>
        <Link
          to="/new"
          className="rounded bg-sky-600 px-3 py-2 text-sm text-white"
        >
          New chat
        </Link>
      </div>

      <div className="flex items-center justify-between rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        <span>
          🌾 {seeds.loading ? "…" : seeds.data} seeds in the pigeon loft
        </span>
        <Link to="/pigeons" className="underline">
          Your pigeons
        </Link>
      </div>

      {convs.error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
          Could not load your chats. {convs.error.message}
        </p>
      )}
      {convs.loading && <p className="text-sm text-slate-500">Loading…</p>}
      {!convs.loading && !convs.error && sorted.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
          No chats yet. Find a friend and send your first pigeon.
        </p>
      )}
      <ul className="divide-y divide-slate-100">
        {sorted.map((c) => (
          <li key={c.conversation.id}>
            <ConversationListItem
              title={titleOf(c, myId)}
              isGroup={c.conversation.is_group}
              preview={previewOf(c, myId)}
              lastAt={c.lastMessageAt}
              onOpen={() => navigate(`/c/${c.conversation.id}`)}
            />
          </li>
        ))}
      </ul>
    </main>
  );
}
