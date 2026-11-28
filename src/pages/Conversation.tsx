import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ContractError,
  ensureReturnFlight,
  markRead,
  retryDeliveries,
  sendMessage,
  sendTypingPing,
  unsendMessage,
  useConversation,
  useConversationFlights,
  useMessages,
  usePigeonStatuses,
  useSession,
  useTypingIndicator,
  type FlightRec,
  type PigeonWithStatus,
  type UserRow,
} from "../api/contract";
import { useInterceptTeasers } from "../api/messages";
import { getPlanners } from "../api/planFallback";
import { useNow } from "../clock";
import { haversineKm } from "../engine";
import MessageList from "../components/chat/MessageList";
import TypingIndicator from "../components/chat/TypingIndicator";
import ComposeBox from "../components/compose/ComposeBox";
import PigeonPicker from "../components/pigeons/PigeonPicker";


/** The messageId that a failed send keeps in `cause` (string, or an object with messageId). */
function messageIdFromCause(e: unknown): string | null {
  if (!(e instanceof ContractError) || e.cause == null) return null;
  const c = e.cause;
  if (typeof c === "string") return c;
  if (
    typeof c === "object" &&
    "messageId" in c &&
    typeof (c as { messageId: unknown }).messageId === "string"
  ) {
    return (c as { messageId: string }).messageId;
  }
  return null;
}

interface InAir {
  messageId: string;
  body: string;
  /** Delivery flights that an unsend can still chase. */
  targets: { flightId: string; toUser: string }[];
}

function UnsendPanel({
  items,
  names,
  isGroup,
  homePigeons,
  onDone,
}: {
  items: InAir[];
  names: Record<string, string>;
  isGroup: boolean;
  homePigeons: PigeonWithStatus[];
  onDone: (msg: string | null) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  if (items.length === 0) return null;

  const go = async (item: InAir) => {
    const flights = item.targets.filter(
      (t) => !isGroup || chosen.has(t.flightId),
    );
    // Fastest free pigeons first: a faster pigeon catches the first one.
    const free = [...homePigeons].sort(
      (a, b) => b.pigeon.base_speed_kmh - a.pigeon.base_speed_kmh,
    );
    if (flights.length === 0) return onDone("Pick at least one recipient.");
    if (free.length < flights.length)
      return onDone(
        `You need ${flights.length} free pigeon${flights.length === 1 ? "" : "s"}. Scatter some breadcrumbs?`,
      );
    setBusy(true);
    try {
      await unsendMessage({
        messageId: item.messageId,
        targets: flights.map((t, i) => ({
          deliveryFlightId: t.flightId,
          pigeonId: free[i].pigeon.id,
        })),
      });
      setOpen(null);
      onDone(null);
    } catch (e) {
      onDone(
        e instanceof Error
          ? `The unsend failed: ${e.message}`
          : "The unsend failed",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm">
      <h2 className="font-semibold">Still in the air</h2>
      {items.map((item) => (
        <div key={item.messageId} className="space-y-1">
          <p className="truncate text-slate-700">“{item.body}”</p>
          {open === item.messageId ? (
            <div className="space-y-1">
              {isGroup &&
                item.targets.map((t) => (
                  <label key={t.flightId} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={chosen.has(t.flightId)}
                      onChange={() =>
                        setChosen((s) => {
                          const n = new Set(s);
                          if (n.has(t.flightId)) n.delete(t.flightId);
                          else n.add(t.flightId);
                          return n;
                        })
                      }
                    />
                    Chase the pigeon to {names[t.toUser] ?? "someone"}
                  </label>
                ))}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void go(item)}
                  className="rounded bg-sky-600 px-3 py-1 text-white disabled:opacity-40"
                >
                  Send the faster pigeon
                </button>
                <button
                  type="button"
                  className="text-slate-600 underline"
                  onClick={() => setOpen(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="text-sky-700 underline"
              onClick={() => {
                setChosen(new Set(item.targets.map((t) => t.flightId)));
                setOpen(item.messageId);
              }}
            >
              Unsend (send a faster pigeon)
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

export default function Conversation() {
  const { conversationId = "" } = useParams();
  const session = useSession();
  const myId = session.userId;
  const nowMs = useNow(1000);

  const conv = useConversation(conversationId);
  const messages = useMessages(conversationId);
  const flights = useConversationFlights(conversationId);
  const teasers = useInterceptTeasers(conversationId);
  const typing = useTypingIndicator(conversationId);
  const pigeons = usePigeonStatuses();

  const [picked, setPicked] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState<{
    messageId: string;
    picks: Record<string, string>;
  } | null>(null);
  const [sending, setSending] = useState(false);

  const members: UserRow[] = useMemo(
    () => conv.data?.members ?? [],
    [conv.data],
  );
  const others = useMemo(
    () => members.filter((m) => m.id !== myId),
    [members, myId],
  );
  const me = members.find((m) => m.id === myId) ?? session.profile;
  const isGroup = conv.data?.conversation.is_group ?? false;
  const names = useMemo(() => {
    const n: Record<string, string> = {};
    for (const m of members) n[m.id] = m.id === myId ? "You" : m.username;
    return n;
  }, [members, myId]);

  // Mark each received message as read once, then ask for the return flight.
  const handled = useRef(new Set<string>());
  useEffect(() => {
    for (const item of messages.data) {
      if (
        item.direction !== "received" ||
        item.message.is_system ||
        !item.flight
      )
        continue;
      const fid = item.flight.flight.id;
      if (handled.current.has(fid)) continue;
      handled.current.add(fid);
      markRead(fid)
        .then(() => ensureReturnFlight(fid))
        .catch((e: unknown) =>
          console.warn("markRead/ensureReturnFlight failed", e),
        );
    }
  }, [messages.data]);

  // My sent messages whose delivery is still in the air and can be chased.
  const inAir: InAir[] = useMemo(() => {
    const chased = new Set(
      flights.data
        .filter((r) => r.flight.kind === "intercept")
        .map((r) => r.flight.parentFlightId),
    );
    const out: InAir[] = [];
    for (const item of messages.data) {
      if (item.direction !== "sent" || item.message.is_system) continue;
      const targets = flights.data
        .filter(
          (r: FlightRec) =>
            r.meta.messageId === item.message.id &&
            r.flight.kind === "delivery" &&
            r.meta.fromUser === myId &&
            getPlanners().canIntercept(r.flight, nowMs) &&
            !chased.has(r.flight.id),
        )
        .map((r) => ({ flightId: r.flight.id, toUser: r.meta.toUser ?? "" }));
      if (targets.length)
        out.push({
          messageId: item.message.id,
          body: item.message.body,
          targets,
        });
    }
    return out;
  }, [messages.data, flights.data, myId, nowMs]);

  const distanceKm = useMemo(() => {
    if (!me || others.length === 0) return 0;
    const target = others.find((o) => picked[o.id]) ?? others[0];
    return haversineKm(
      [me.home_lng, me.home_lat],
      [target.home_lng, target.home_lat],
    );
  }, [me, others, picked]);

  const firstPicked =
    pigeons.data.find((p) => p.pigeon.id === picked[others[0]?.id ?? ""])
      ?.pigeon ?? null;
  const homePigeons = pigeons.data.filter((p) => p.status === "home");

  const send = async (body: string, picks: Record<string, string>) => {
    setSending(true);
    setNotice(null);
    setRetry(null);
    try {
      await sendMessage({ conversationId, body, pigeonByRecipient: picks });
      setPicked({});
      void pigeons.refetch();
    } catch (e) {
      if (e instanceof ContractError && e.code === "not_enough_pigeons") {
        setNotice(
          `You need ${others.length} free pigeon${others.length === 1 ? "" : "s"}. Scatter some breadcrumbs?`,
        );
        return;
      }
      const messageId = messageIdFromCause(e);
      if (messageId) {
        setRetry({ messageId, picks });
        setNotice("Your message is written, but the pigeons did not take off.");
      } else {
        setNotice(
          e instanceof Error
            ? `Could not send: ${e.message}`
            : "Could not send",
        );
      }
    } finally {
      setSending(false);
    }
  };

  const doRetry = async () => {
    if (!retry) return;
    setSending(true);
    try {
      await retryDeliveries(retry.messageId, retry.picks);
      setRetry(null);
      setNotice(null);
      setPicked({});
    } catch (e) {
      setNotice(
        e instanceof Error ? `Retry failed: ${e.message}` : "Retry failed",
      );
    } finally {
      setSending(false);
    }
  };

  const title =
    conv.data?.conversation.title ??
    (others.map((o) => o.username).join(", ") || "Conversation");

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 p-4">
      <header className="space-y-0.5">
        <div className="flex items-center gap-2">
          <Link to="/inbox" aria-label="Back to inbox" className="text-sky-700">
            ←
          </Link>
          <h1 className="truncate text-lg font-semibold">{title}</h1>
        </div>
        {isGroup && (
          <p className="text-xs text-slate-500">
            {members.map((m) => names[m.id]).join(", ")}
          </p>
        )}
        {others.length > 0 && !isGroup && (
          <p className="text-xs text-slate-500">Home: {others[0].home_label}</p>
        )}
      </header>

      {conv.error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
          {conv.error.message}
        </p>
      )}
      {messages.error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
          {messages.error.message}
        </p>
      )}
      {messages.loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <MessageList
          items={messages.data}
          teasers={teasers}
          names={names}
          isGroup={isGroup}
        />
      )}

      <TypingIndicator typing={typing.data} />

      <UnsendPanel
        items={inAir}
        names={names}
        isGroup={isGroup}
        homePigeons={homePigeons}
        onDone={(m) => setNotice(m)}
      />

      {notice && (
        <div
          role="alert"
          className="rounded bg-amber-50 p-2 text-sm text-amber-900"
        >
          {notice}
          {retry && (
            <button
              type="button"
              disabled={sending}
              onClick={() => void doRetry()}
              className="ml-2 underline disabled:opacity-40"
            >
              Retry
            </button>
          )}
        </div>
      )}

      <ComposeBox
        distanceKm={distanceKm}
        selectedPigeon={
          firstPicked && {
            baseSpeedKmh: firstPicked.base_speed_kmh,
            fedAt: firstPicked.fed_at,
            personality: firstPicked.personality,
          }
        }
        nowMs={nowMs}
        recipientIds={others.map((o) => o.id)}
        pigeonByRecipient={picked}
        pigeonPicker={
          <PigeonPicker
            pigeons={pigeons.data}
            recipients={others.map((o) => ({ id: o.id, name: o.username }))}
            value={picked}
            onChange={setPicked}
            nowMs={nowMs}
          />
        }
        onTyping={() =>
          void sendTypingPing(conversationId).catch(() => undefined)
        }
        onSend={(body, picks) => void send(body, picks)}
        disabled={sending || others.length === 0}
      />
    </main>
  );
}
