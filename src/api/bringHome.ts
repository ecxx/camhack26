// Demo only (director page): "Bring all pigeons home". When is every pigeon that the director can see
// home (my pigeons, and the pigeons of the other side of my conversations: RLS shows the flights that I
// am a party of, for example adrian's deliveries to me and their returns), and every egg of my loft
// hatched? The director then warps the clock to just after that time (warpClockTo).
// A flight of another user that I am not a party of is not visible, so it cannot count.
// The pigeon status comes from pigeonStatuses and the return timing from returnTiming, as in the app.
// A return that does not exist yet is planned here (the same inputs as ensureReturnFlight), only to
// know when it lands. Nothing is written.

import { useEffect, useMemo, useRef, useState } from 'react';
import { now } from '../clock';
import { effectiveEnd, flightEndInfo, isMarried, type Flight } from '../engine';
import {
  EGG_HATCH_MS,
  EGG_MILESTONE_DELIVERIES,
  MARRIAGE_EGG_MILESTONE,
  pigeonSpecFromRow,
  planReturnFlight,
  newId,
  type EggRow,
  type FlightReadRow,
  type FlightRec,
  type PigeonRow,
  type PigeonStatus,
} from './contract';
import { deliveryCounts, unhatchedEggs, useEggs } from './eggs';
import { useMyFlights } from './flights';
import { requireClient, unwrap, useSessionState } from './internal';
import { pigeonJetLagged } from './jetlag';
import { pigeonStatuses, usePigeons, usePigeonsByIds } from './pigeons';
import { returnTiming, type ReturnDecision } from './receipts';

/** The jump goes this far past the last landing or hatch (virtual ms), so the sweepers see it as done. */
export const BRING_HOME_MARGIN_MS = 2 * 60_000;

export interface AwayItem {
  kind: 'pigeon' | 'egg' | 'wild';
  /** Pigeon id, egg id (or `next:<pigeon id>` for an egg that is not laid yet) or wild flight id. */
  id: string;
  name: string;
  /** Pigeon status, or 'egg'. */
  status: PigeonStatus | 'egg';
  /** Virtual ms when it is home (pigeon, wild) or hatched (egg). */
  doneAt: number;
}

export interface PendingReturn {
  parent: FlightRec;
  pigeon: PigeonRow;
  decision: ReturnDecision;
}

export interface BringHomeInput {
  myId: string;
  /** My pigeons and the pigeons of the visible flights (any owner). Eggs count for my pigeons only. */
  pigeons: readonly PigeonRow[];
  recs: readonly FlightRec[];
  reads: readonly FlightReadRow[];
  eggs: readonly EggRow[];
  nowMs: number;
  /** Arrival (virtual ms) of a planned return, by parent flight id. A missing one is estimated. */
  returnArrivals?: ReadonlyMap<string, number>;
}

const byParent = (flights: readonly Flight[], kind: Flight['kind']) => {
  const m = new Map<string, Flight>();
  for (const f of flights) if (f.kind === kind && f.parentFlightId) m.set(f.parentFlightId, f);
  return m;
};

/** The deciding flight of each away pigeon (any owner, visible flights), and the return it still needs (null: no return, or it exists). */
function awayPigeons(input: BringHomeInput) {
  const flights = input.recs.map((r) => r.flight);
  const recById = new Map(input.recs.map((r) => [r.flight.id, r]));
  const returns = byParent(flights, 'return');
  const chasers = new Map<string, Flight>();
  for (const f of flights) if (f.kind === 'intercept' && f.parentFlightId && f.caughtAt != null) chasers.set(f.parentFlightId, f);
  const readAt = new Map(input.reads.map((r) => [r.flight_id, Number(r.read_at)]));
  const out: { pigeon: PigeonRow; status: PigeonStatus; rec: FlightRec | null; ret: Flight | null; decision: ReturnDecision | null }[] = [];
  for (const s of pigeonStatuses(input.pigeons, flights, input.nowMs)) {
    if (s.status === 'home' || s.status === 'retired') continue;
    const rec = s.flightId ? (recById.get(s.flightId) ?? null) : null;
    const f = rec?.flight ?? null;
    const ret = f ? (returns.get(f.id) ?? null) : null;
    const decision =
      f && !ret && (s.status === 'outbound' || s.status === 'waiting')
        ? returnTiming({ parent: f, readAt: readAt.get(f.id) ?? null, interceptChild: chasers.get(f.id) ?? null })
        : null;
    out.push({ pigeon: s.pigeon, status: s.status, rec, ret, decision });
  }
  return out;
}

/** Pure. The returns that will fly but are not in the DB yet (the pigeon is out, or waits for a read or the timeout). */
export function pendingReturns(input: BringHomeInput): PendingReturn[] {
  return awayPigeons(input).flatMap((a) => (a.rec && a.decision ? [{ parent: a.rec, pigeon: a.pigeon, decision: a.decision }] : []));
}

/**
 * Pure. A rough landing time of a return that is not planned: the km home at the mean ground speed of
 * the parent flight (half for a limping pigeon), plus 25%.
 */
export function estimateReturnArrival(parent: Flight, d: ReturnDecision): number {
  const km = d.fromKm ?? parent.distanceKm;
  const hours = Math.max(1, parent.arrivesAt - parent.departsAt) / 3_600_000;
  const kmh = Math.max(1, parent.distanceKm / hours) * (d.limping ? 0.5 : 1);
  return d.departsAt + Math.round((km / kmh) * 3_600_000 * 1.25);
}

/**
 * Pure. Eggs that are not laid yet but will be: a marriage egg for a married delivery (it lands later,
 * or the sweeper has not laid it yet), and a milestone egg at each 5 delivered deliveries. Each one is
 * laid at about max(landing, now) and hatches EGG_HATCH_MS later.
 */
export function futureEggs(input: BringHomeInput): AwayItem[] {
  const mine = input.pigeons.filter((p) => p.owner_id === input.myId);
  const flights = input.recs.map((r) => r.flight);
  const out: AwayItem[] = [];
  const children = new Map<string, Flight[]>();
  for (const f of flights) {
    if (!f.parentFlightId) continue;
    children.set(f.parentFlightId, [...(children.get(f.parentFlightId) ?? []), f]);
  }
  const counts = deliveryCounts(input.recs, mine.map((p) => p.id), input.nowMs);
  for (const p of mine) {
    const eggs = input.eggs.filter((e) => e.parent_pigeon_id === p.id);
    const own = flights.filter((f) => f.kind === 'delivery' && f.pigeonId === p.id);
    // Marriage egg.
    if (!eggs.some((e) => e.milestone === MARRIAGE_EGG_MILESTONE)) {
      const wed = own.find((f) => isMarried(f) && effectiveEnd(f, children.get(f.id) ?? []) >= f.arrivesAt);
      if (wed) {
        out.push({ kind: 'egg', id: `next:${p.id}:wed`, name: `${p.name} (wedding egg)`, status: 'egg', doneAt: Math.max(wed.arrivesAt, input.nowMs) + EGG_HATCH_MS });
      }
    }
    // Milestone eggs: count the landings to come, in order.
    let laid = Math.max(0, ...eggs.filter((e) => e.milestone !== MARRIAGE_EGG_MILESTONE).map((e) => e.milestone));
    let count = counts.get(p.id) ?? 0;
    const due = (at: number) => {
      const m = Math.floor(count / EGG_MILESTONE_DELIVERIES);
      if (m >= 1 && m > laid) {
        laid = m;
        out.push({ kind: 'egg', id: `next:${p.id}:${m}`, name: `${p.name} (egg ${m})`, status: 'egg', doneAt: Math.max(at, input.nowMs) + EGG_HATCH_MS });
      }
    };
    due(input.nowMs);
    const landings = own
      .map((f) => flightEndInfo(f, children.get(f.id) ?? []))
      .filter((e) => e.how === 'delivered' && e.atMs > input.nowMs)
      .map((e) => e.atMs)
      .sort((a, b) => a - b);
    for (const at of landings) {
      count += 1;
      due(at);
    }
  }
  return out;
}

/**
 * Pure. Every visible pigeon that is not home (any owner), every egg of my loft that is not hatched, and
 * the virtual time just after the last one is done (null when everything is home). Statuses come from pigeonStatuses and the returns from
 * returnTiming: an unread delivery returns at the 2 h timeout.
 */
export function bringHomePlan(input: BringHomeInput): { targetMs: number | null; away: AwayItem[] } {
  const flights = input.recs.map((r) => r.flight);
  const away: AwayItem[] = [];
  for (const a of awayPigeons(input)) {
    let doneAt: number;
    if (a.ret) doneAt = effectiveEnd(a.ret, flights);
    else if (a.decision && a.rec) doneAt = input.returnArrivals?.get(a.rec.flight.id) ?? estimateReturnArrival(a.rec.flight, a.decision);
    else if (a.rec) doneAt = effectiveEnd(a.rec.flight, flights);
    else continue;
    away.push({ kind: 'pigeon', id: a.pigeon.id, name: a.pigeon.name, status: a.status, doneAt });
  }
  // A wild pigeon on its way to my loft (a lure): it joins when it lands.
  for (const r of input.recs) {
    const f = r.flight;
    if (f.kind !== 'wild' || r.meta.toUser !== input.myId || f.outcome !== 'delivered' || f.arrivesAt <= input.nowMs) continue;
    away.push({ kind: 'wild', id: f.id, name: 'Wild pigeon', status: 'incoming', doneAt: f.arrivesAt });
  }
  for (const e of unhatchedEggs(input.eggs, input.pigeons)) {
    // An egg that is due hatches when the egg sweeper of a player tab runs: time does not need to move.
    if (e.owner_id !== input.myId || e.hatch_at <= input.nowMs) continue;
    away.push({ kind: 'egg', id: e.id, name: 'Egg', status: 'egg', doneAt: e.hatch_at });
  }
  away.push(...futureEggs(input));
  away.sort((x, y) => x.doneAt - y.doneAt);
  if (away.length === 0) return { targetMs: null, away };
  return { targetMs: Math.max(...away.map((x) => x.doneAt)) + BRING_HOME_MARGIN_MS, away };
}

/** Plan a missing return exactly as ensureReturnFlight will (weather, jet lag, upgrades of the parent). */
async function plannedReturnArrival(p: PendingReturn): Promise<number> {
  const jetLagged = await pigeonJetLagged(p.pigeon.id, p.decision.departsAt, [p.parent]);
  const f = await planReturnFlight({
    id: newId(),
    parent: p.parent.flight,
    pigeon: pigeonSpecFromRow(p.pigeon),
    departsAt: p.decision.departsAt,
    fromKm: p.decision.fromKm,
    limping: p.decision.limping,
    jetLagged,
    upgrades: p.parent.flight.upgrades,
  });
  return f.arrivesAt;
}

export interface BringHome {
  /** Virtual ms to warp to, or null when everything is home. */
  targetMs: number | null;
  away: AwayItem[];
  loading: boolean;
  error: string | null;
  /** Load the reads and plan the returns again. */
  refresh: () => void;
}

/** The bring-home plan of every pigeon the signed-in user can see, and the eggs of my loft. Planned again when the pigeons, flights or eggs change. */
export function useBringHome(): BringHome {
  const myId = useSessionState().userId;
  const own = usePigeons();
  const flights = useMyFlights();
  // The pigeons of every visible flight: also the pigeons of the other side of my conversations.
  const flightPigeonIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of flights.data) if (r.flight.pigeonId) ids.add(r.flight.pigeonId);
    return [...ids].sort();
  }, [flights.data]);
  const others = usePigeonsByIds(flightPigeonIds);
  const pigeons = useMemo(() => {
    const byId = new Map<string, PigeonRow>();
    for (const p of [...others.data, ...own.data]) byId.set(p.id, p);
    return { data: [...byId.values()], loading: own.loading || others.loading, error: own.error ?? others.error };
  }, [own.data, own.loading, own.error, others.data, others.loading, others.error]);
  const eggs = useEggs();
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ targetMs: number | null; away: AwayItem[]; error: string | null; loading: boolean }>({
    targetMs: null,
    away: [],
    error: null,
    loading: true,
  });
  // Planned return arrivals by `${parent id}:${departsAt}:${fromKm}` (the inputs that decide it).
  const cache = useRef(new Map<string, number>());
  const sourceLoading = pigeons.loading || flights.loading || eggs.loading;

  useEffect(() => {
    if (!myId || sourceLoading) return;
    let disposed = false;
    void (async () => {
      setState((s) => ({ ...s, loading: true }));
      try {
        const res = await requireClient().from('flight_reads').select('*');
        const reads = (unwrap(res, 'load reads') as FlightReadRow[] | null) ?? [];
        const base = { myId, pigeons: pigeons.data, recs: flights.data, reads, eggs: eggs.data, nowMs: now() };
        const arrivals = new Map<string, number>();
        await Promise.all(
          pendingReturns(base).map(async (p) => {
            const key = `${p.parent.flight.id}:${p.decision.departsAt}:${p.decision.fromKm ?? ''}`;
            let at = cache.current.get(key);
            if (at == null) {
              try {
                at = await plannedReturnArrival(p);
                cache.current.set(key, at);
              } catch (e) {
                console.warn('bring home: return plan failed; estimate', e);
                return;
              }
            }
            arrivals.set(p.parent.flight.id, at);
          }),
        );
        if (disposed) return;
        const plan = bringHomePlan({ ...base, returnArrivals: arrivals });
        setState({ ...plan, error: null, loading: false });
      } catch (e) {
        if (!disposed) setState({ targetMs: null, away: [], error: e instanceof Error ? e.message : String(e), loading: false });
      }
    })();
    return () => {
      disposed = true;
    };
  }, [myId, sourceLoading, pigeons.data, flights.data, eggs.data, tick]);

  const refresh = useMemo(() => () => setTick((t) => t + 1), []);
  const error = pigeons.error?.message ?? eggs.error?.message ?? state.error;
  return { ...state, loading: state.loading || sourceLoading, error: myId ? error : 'not signed in', refresh };
}

/** Pure. "+7 h 12 min", "+45 min", "+2 d 3 h" for a jump of `ms` virtual ms (rounded up to the minute). */
export function jumpText(ms: number): string {
  const mins = Math.max(0, Math.ceil(ms / 60_000));
  if (mins < 60) return `+${mins} min`;
  const h = Math.floor(mins / 60);
  if (h >= 24) return `+${Math.floor(h / 24)} d ${h % 24} h`;
  return `+${h} h ${mins % 60} min`;
}
