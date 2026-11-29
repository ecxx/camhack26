import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ContractError,
  canIntercept,
  ensureReturnFlight,
  markRead,
  retryDeliveries,
  sendMessage,
  sendTypingPing,
  unsendMessage,
  useConversation,
  useConversationFlights,
  useMessages,
  useSwaps,
  usePigeonStatuses,
  useSession,
  useTypingIndicator,
  type FlightRec,
  type PigeonRow,
  type UserRow,
} from "../api/contract";
import { useNow } from "../clock";
import { computeEta } from "../tracker/milestones";
import { chaseToast, tookOffToast } from "../copy/templates";
import { haversineKm, hasDrone, positionAt } from "../engine";
import MessageList from "../components/chat/MessageList";
import TypingIndicator from "../components/chat/TypingIndicator";
import type { AirInfo, LostInfo, SentExtras } from "../components/chat/types";
import ComposeBox from "../components/compose/ComposeBox";
import InfoRail from "../components/letters/InfoRail";
import DroneReveal from "../components/loft/DroneReveal";
import { useDroneRevealTrigger } from "../components/loft/revealState";
import { usePigeonUpgrades } from "../api/upgrades";
import UnsendSheet, { type UnsendTarget } from "../components/letters/UnsendSheet";
import { townName } from "../components/letters/helpers";
import Icon from "../ui/Icon";
import { isInAir, toneOf } from "../ui/LettersLayout";
import Pigeon from "../ui/Pigeon";
import { useToast } from "../ui/Shell";
import { Avatar, IconButton } from "../ui/kit";
import { skinOf } from "../ui/meta";
import { durText } from "../ui/time";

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

const NO_MEMBERS: UserRow[] = [];

export default function Conversation() {
  const { id: conversationId = "" } = useParams();
  const navigate = useNavigate();
  const push = useToast();
  const session = useSession();
  const myId = session.userId;
  const nowMs = useNow(1000);

  const conv = useConversation(conversationId);
  const messages = useMessages(conversationId);
  const flights = useConversationFlights(conversationId);
  const flightIds = useMemo(() => flights.data.map((r) => r.flight.id), [flights.data]);
  const swaps = useSwaps(flightIds);
  // A swapped flight cannot be chased (canIntercept checks the time only).
  const swappedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of swaps.data) {
      ids.add(s.flight_a);
      ids.add(s.flight_b);
    }
    return ids;
  }, [swaps.data]);
  const typing = useTypingIndicator(conversationId);
  const pigeons = usePigeonStatuses();

  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState<{
    messageId: string;
    picks: Record<string, string>;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const drone = useDroneRevealTrigger();
  const pigeonUpgrades = usePigeonUpgrades();
  /** Where to go when the reveal sheet closes (an unsend with the drone). */
  const afterReveal = useRef<string | null>(null);

  const members: UserRow[] = useMemo(
    () => conv.data?.members ?? NO_MEMBERS,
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
  const pigeonById = useMemo(
    () => new Map<string, PigeonRow>(pigeons.data.map((p) => [p.pigeon.id, p.pigeon])),
    [pigeons.data],
  );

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

  // Keep the newest message in view.
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.data.length, typing.data?.pingAt]);

  // Per sent message: deliveries in the air, what can be chased, and lost cards.
  const extras = useMemo(() => {
    const map = new Map<string, SentExtras>();
    const children = flights.data.filter((r) => r.flight.kind === "intercept");
    for (const item of messages.data) {
      if (item.direction !== "sent" || item.message.is_system) continue;
      const deliveries = flights.data.filter(
        (r: FlightRec) =>
          r.meta.messageId === item.message.id &&
          r.flight.kind === "delivery" &&
          r.meta.fromUser === myId,
      );
      const air: AirInfo[] = [];
      let canUnsend = false;
      const lost: LostInfo[] = [];
      for (const r of deliveries) {
        const f = r.flight;
        const kids = children.filter((c) => c.flight.parentFlightId === f.id);
        const caught = kids.find((c) => c.flight.caughtAt != null && c.flight.caughtAt <= nowMs);
        const pos = positionAt(f, nowMs, caught?.flight.caughtAt ?? null);
        const toUser = r.meta.toUser ?? "";
        if (isInAir(r, nowMs) && !caught) {
          const p = f.pigeonId ? pigeonById.get(f.pigeonId) : undefined;
          const eta = computeEta(f, nowMs, kids.map((k) => k.flight));
          air.push({
            flightId: f.id,
            toUser,
            pigeonName: p?.name ?? "A pigeon",
            skin: p ? skinOf(p) : undefined,
            personality: p?.personality,
            progress: f.distanceKm > 0 ? Math.min(1, pos.km / f.distanceKm) : 0,
            town: townName(pos.lng, pos.lat),
            // Same ETA as the tracker (computeEta): current ground speed, so hunger, wind and stalls count.
            // Not arrivesAt: for a flight lost to a hawk it is the loss time, which the sender must not see.
            etaText: eta ? `~${durText((eta.etaMs - nowMs) / 60_000)}` : "…",
            flying: pos.state === "flying",
            drone: hasDrone(f),
          });
          if (kids.length === 0 && !swappedIds.has(f.id) && canIntercept(f, nowMs)) canUnsend = true;
        }
        // The sender only learns of a loss when the return pigeon lands (receipt state 'lost').
        // A married pigeon never comes back: the sender learns at the marriage time (receipt state 'married').
        const state = item.receipts[toUser]?.state;
        if (state === "lost" || state === "married") {
          const at = positionAt(f, f.arrivesAt);
          const p = f.pigeonId ? pigeonById.get(f.pigeonId) : undefined;
          const ret = flights.data.find((x) => x.flight.kind === "return" && x.flight.parentFlightId === f.id);
          lost.push({
            key: f.id,
            person: names[toUser] ?? "your friend",
            town: townName(at.lng, at.lat) ?? "the sea",
            pigeon: p?.name ?? "Your pigeon",
            followFlightId: ret?.flight.id ?? null,
            married: state === "married",
          });
        }
      }
      map.set(item.message.id, { air, canUnsend, lost });
    }
    return map;
  }, [messages.data, flights.data, swappedIds, myId, nowMs, pigeonById, names]);

  // Targets of the open unsend sheet (canIntercept checks the UNSEND_CUTOFF_MS window).
  const sheet = useMemo(() => {
    if (!sheetFor) return null;
    const item = messages.data.find((m) => m.direction === "sent" && m.message.id === sheetFor);
    if (!item) return null;
    const targets: UnsendTarget[] = flights.data
      .filter(
        (r) =>
          r.meta.messageId === sheetFor &&
          r.flight.kind === "delivery" &&
          r.meta.fromUser === myId &&
          isInAir(r, nowMs) &&
          !swappedIds.has(r.flight.id) &&
          canIntercept(r.flight, nowMs) &&
          !flights.data.some((c) => c.flight.kind === "intercept" && c.flight.parentFlightId === r.flight.id),
      )
      .map((r) => ({
        rec: r,
        toName: names[r.meta.toUser ?? ""] ?? "someone",
        pigeon: r.flight.pigeonId ? pigeonById.get(r.flight.pigeonId) : undefined,
      }));
    return targets.length ? { body: item.body, targets } : null;
  }, [sheetFor, messages.data, flights.data, swappedIds, myId, nowMs, names, pigeonById]);

  const kmByUser = useMemo(() => {
    const out: Record<string, number> = {};
    if (me)
      for (const o of others)
        out[o.id] = Math.round(haversineKm([me.home_lng, me.home_lat], [o.home_lng, o.home_lat]));
    return out;
  }, [me, others]);
  const maxKm = Math.max(0, ...Object.values(kmByUser));

  const railFlights = useMemo(
    () =>
      flights.data.filter(
        (r) => r.flight.pigeonId != null && pigeonById.has(r.flight.pigeonId) && isInAir(r, nowMs),
      ),
    [flights.data, pigeonById, nowMs],
  );

  const send = async (
    body: string,
    picks: Record<string, string>,
  ): Promise<boolean> => {
    setSending(true);
    setNotice(null);
    setRetry(null);
    try {
      const res = await sendMessage({ conversationId, body, pigeonByRecipient: picks });
      void pigeons.refetch();
      drone.check(res.flights);
      const first = res.flights[0]?.flight;
      const p = first?.pigeonId ? pigeonById.get(first.pigeonId) : undefined;
      if (first && p) {
        push({
          icon: <Pigeon size={34} skin={skinOf(p)} personality={p.personality} flying drone={hasDrone(first)} />,
          ...tookOffToast(p.name, Math.round(first.distanceKm)),
          tone: "sky",
        });
      }
      return true;
    } catch (e) {
      if (e instanceof ContractError && e.code === "not_enough_pigeons") {
        setNotice(
          `You need ${others.length} free pigeon${others.length === 1 ? "" : "s"}. Scatter some breadcrumbs?`,
        );
        return false;
      }
      const messageId = messageIdFromCause(e);
      if (messageId) {
        setRetry({ messageId, picks });
        setNotice("Your message is written, but the pigeons did not take off.");
      } else {
        setNotice(
          e instanceof Error
            ? `The pigeons would not take off: ${e.message}`
            : "The pigeons would not take off. Try again.",
        );
      }
      return false;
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
      void pigeons.refetch();
    } catch (e) {
      setNotice(
        e instanceof Error ? `Still grounded: ${e.message}` : "Still grounded. Try again in a moment.",
      );
    } finally {
      setSending(false);
    }
  };

  const chase = async (
    pairs: { deliveryFlightId: string; pigeonId: string }[],
    chaser: PigeonRow,
    target: UnsendTarget,
  ): Promise<string | null> => {
    if (!sheetFor) return null;
    try {
      const res = await unsendMessage({ messageId: sheetFor, targets: pairs });
      setSheetFor(null);
      void pigeons.refetch();
      // Rule 4: a chase with the drone reveals it. Go to the map after the user closes the sheet.
      const revealed = drone.check(res.intercepts);
      push({
        icon: <Icon name="siren" size={28} />,
        ...chaseToast(chaser.name, target.pigeon?.name ?? "your pigeon"),
        tone: "coral",
      });
      // /sky?race=1 takes the TARGET flight id and finds its interceptor child itself.
      const raceTarget = res.intercepts[0]?.flight.parentFlightId ?? null;
      const to = raceTarget ? `/sky?race=1&flight=${raceTarget}` : `/sky?flight=${target.rec.flight.id}`;
      if (revealed) afterReveal.current = to;
      else navigate(to);
      return null;
    } catch (e) {
      return e instanceof Error ? `The chase never left the loft: ${e.message}` : "The chase never left the loft. Try again.";
    }
  };

  const title =
    conv.data?.conversation.title ??
    (others.map((o) => o.username).join(", ") || "Just you");
  const place = isGroup ? `${members.length} lofts` : (others[0]?.home_label ?? "");
  const homePigeons = pigeons.data.filter((p) => p.status === "home");

  return (
    <div className="flex h-full">
      <div className="flex h-full min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b-2 border-ink bg-paper px-3 py-2 md:px-6">
          <IconButton label="Back to your letters" onClick={() => navigate("/inbox")} className="lg:hidden">
            ←
          </IconButton>
          <Avatar tone={toneOf(conversationId)} size={44}>
            {isGroup ? <Icon name="users" size={22} /> : (others[0]?.username[0]?.toUpperCase() ?? "?")}
          </Avatar>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl leading-tight font-semibold">{title}</h1>
            <p className="truncate text-xs font-semibold text-ink-soft">
              {isGroup
                ? members.map((m) => names[m.id]).join(", ")
                : place}
              {maxKm > 0 && ` · ${maxKm.toLocaleString("en-GB")} km · ~${durText((maxKm / 80) * 60)} by pigeon`}
            </p>
          </div>
          <Link to="/sky" aria-label="Open the sky map" className="grid size-10 place-items-center rounded-full border-2 border-ink bg-white shadow-sticker-sm">
            <Icon name="map" size={20} />
          </Link>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-4 px-3 py-5 md:px-6">
            {(conv.error || messages.error) && (
              <p role="alert" className="rounded-2xl border-2 border-ink bg-coral-soft p-3 text-sm">
                {(conv.error ?? messages.error)?.message}
              </p>
            )}
            {messages.loading ? (
              <p className="text-sm text-ink-soft">Unrolling the scrolls…</p>
            ) : (
              <MessageList
                items={messages.data}
                names={names}
                isGroup={isGroup}
                nowMs={nowMs}
                extras={extras}
                onUnsend={setSheetFor}
              />
            )}
            <TypingIndicator typing={typing.data} />
            {/* TODO(port): jet-lag body-clock stamps, jet-lag return cards and swap cards need the send flow to store them. */}
            <div ref={endRef} />
          </div>
        </div>

        {notice && (
          <div role="alert" className="mx-3 mb-2 rounded-2xl border-2 border-ink bg-sun-soft px-3 py-2 text-sm font-semibold md:mx-6">
            {notice}
            {retry && (
              <button
                type="button"
                disabled={sending}
                onClick={() => void doRetry()}
                className="ml-2 underline disabled:opacity-40"
              >
                Retry the take-off
              </button>
            )}
          </div>
        )}

        <ComposeBox
          me={me}
          others={others}
          pigeons={pigeons.data}
          nowMs={nowMs}
          onTyping={() => void sendTypingPing(conversationId).catch(() => undefined)}
          onSend={send}
          disabled={sending || others.length === 0}
        />

        {sheet && (
          <UnsendSheet
            body={sheet.body}
            targets={sheet.targets}
            chasers={homePigeons}
            upgradesById={pigeonUpgrades.data}
            nowMs={nowMs}
            onClose={() => setSheetFor(null)}
            onChase={chase}
          />
        )}
        {drone.pigeonId && (
          <DroneReveal
            pigeonId={drone.pigeonId}
            onClose={() => {
              drone.close();
              const to = afterReveal.current;
              afterReveal.current = null;
              if (to) navigate(to);
            }}
          />
        )}
      </div>
      <InfoRail others={others} kmByUser={kmByUser} flights={railFlights} pigeonById={pigeonById} nowMs={nowMs} />
    </div>
  );
}
