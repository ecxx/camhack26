import { useId, useMemo, useState } from 'react';
import {
  BREADCRUMB_COST_SEEDS,
  ContractError,
  EGG_MILESTONE_DELIVERIES,
  FEED_COST_SEEDS,
  deliveryCounts,
  feedPigeon,
  isPigeonJetLagged,
  lureState,
  renamePigeon,
  scatterBreadcrumbs,
  unhatchedEggs,
  useEggs,
  useLures,
  useMyFlights,
  useSeedBalance,
  useSession,
  usePigeonStatuses,
  useUsers,
} from '../api/contract';
import { usePigeonUpgrades, droneRevealed as isDroneRevealed } from '../api/upgrades';
import { useNow } from '../clock';
import DroneReveal from '../components/loft/DroneReveal';
import UpgradeSheet from '../components/loft/UpgradeSheet';
import { droneRevealSeen } from '../components/loft/revealState';
import { EggCard } from '../components/loft/EggCard';
import { LureCard } from '../components/loft/LureCard';
import { PigeonCard, type CardStatus } from '../components/loft/PigeonCard';
import { breadcrumbsToast, fedToast, loftTitle } from '../copy/templates';
import { hungry } from '../engine';
import Icon from '../ui/Icon';
import { useToast } from '../ui/Shell';
import { Button, Card, SectionTitle, Squiggle, cx } from '../ui/kit';

/** A lost lure stays on /loft for this long (virtual ms) after its flight ended. */
const LOST_LURE_SHOWN_MS = 24 * 3_600_000;

function errorText(e: unknown): string {
  if (e instanceof ContractError && e.code === 'invalid') return 'Not enough seeds. Wait for a pigeon to bring some home.';
  return e instanceof Error ? e.message : 'Something ruffled the loft. Try again.';
}

/** The seed balance. Hover or tap it for a bubble that says how pigeons earn seeds. */
function SeedJar({ seeds, className }: { seeds: number; className?: string }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  return (
    <div
      className={cx('relative', className)}
      // Hover is for a mouse only. A tap also fires pointerenter, and the click toggle would then close the bubble again.
      onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="flex w-full items-center gap-3 rounded-3xl border-2 border-ink bg-sun-soft px-4 py-3 text-left shadow-sticker transition hover:-translate-y-0.5 xl:gap-4 xl:px-5 xl:py-4"
      >
        <Icon name="grain" size={32} />
        <div className="flex-1">
          <p className="font-display text-2xl leading-none font-bold">{seeds}</p>
          <p className="text-xs font-bold text-ink-soft">seeds in the jar</p>
        </div>
        <Icon name="question" size={16} stroke={2.4} className="text-ink-soft" />
      </button>
      {open && (
        <div
          id={tipId}
          role="tooltip"
          className="absolute top-full right-0 z-20 mt-3 w-64 rounded-2xl border-2 border-ink bg-white p-3 text-sm shadow-sticker-sm"
        >
          <span aria-hidden className="absolute -top-[9px] right-8 h-4 w-4 rotate-45 border-t-2 border-l-2 border-ink bg-white" />
          Pigeons earn seeds when they get home. Longer trips pay more. Nobody has told the union.
        </div>
      )}
    </div>
  );
}

/** /loft: my pigeons, their hunger and status, and the seed jar. */
export default function Pigeons() {
  const push = useToast();
  const session = useSession();
  const pigeons = usePigeonStatuses();
  const flights = useMyFlights();
  const balance = useSeedBalance();
  const lures = useLures();
  const eggs = useEggs();
  const upgrades = usePigeonUpgrades();
  const t = useNow(1000);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [revealDismissed, setRevealDismissed] = useState<Set<string>>(() => new Set());
  const [revealing, setRevealing] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recById = useMemo(() => new Map(flights.data.map((r) => [r.flight.id, r])), [flights.data]);

  // The users at each end of my flights: their time zones decide the jet lag.
  const userIds = useMemo(() => {
    const ids = new Set<string>();
    if (session.userId) ids.add(session.userId);
    for (const r of flights.data) {
      if (r.meta.fromUser) ids.add(r.meta.fromUser);
      if (r.meta.toUser) ids.add(r.meta.toUser);
    }
    return [...ids].sort();
  }, [flights.data, session.userId]);
  const users = useUsers(userIds);
  const tzByUser = useMemo(() => Object.fromEntries(users.data.map((u) => [u.id, u.tz])), [users.data]);

  // The egg rule count (TECH 8.6): delivered deliveries that no interceptor caught.
  const counts = useMemo(
    () => deliveryCounts(flights.data, pigeons.data.map((i) => i.pigeon.id), t),
    [flights.data, pigeons.data, t],
  );

  const items = useMemo(
    () =>
      pigeons.data.map((item) => {
        const { pigeon } = item;
        const rec = item.flightId ? recById.get(item.flightId) : undefined;
        const parent = rec?.flight.parentFlightId ? recById.get(rec.flight.parentFlightId) : undefined;
        // A pigeon that flies home after a lost delivery is limping.
        const lost = item.status === 'returning' && parent?.flight.outcome === 'lost' && t >= parent.flight.arrivesAt;
        const status: CardStatus = lost ? 'limping' : item.status;
        const jetlag = isPigeonJetLagged(pigeon.id, flights.data, tzByUser, t);
        const deliveries = counts.get(pigeon.id) ?? 0;
        return { item, status, jetlag, deliveries, hunger: hungry(t, pigeon.fed_at) };
      })
      // Retired pigeons go to the end of the flock.
      .sort((a, b) => Number(a.status === 'retired') - Number(b.status === 'retired')),
    [pigeons.data, recById, flights.data, tzByUser, t, counts],
  );

  // Lures in the air, and lost lures of the last day. A lure that arrived is a pigeon now.
  const lureCards = lures.data.filter((v) => {
    const state = lureState(v.flight?.flight ?? null, t);
    if (state === 'out') return true;
    return state === 'lost' && v.flight != null && t - v.flight.flight.arrivesAt < LOST_LURE_SHOWN_MS;
  });
  const pigeonById = useMemo(() => new Map(pigeons.data.map((i) => [i.pigeon.id, i.pigeon])), [pigeons.data]);
  const eggCards = useMemo(() => unhatchedEggs(eggs.data, pigeons.data.map((i) => i.pigeon)), [eggs.data, pigeons.data]);

  const myFlights = useMemo(() => flights.data.map((r) => r.flight), [flights.data]);
  const revealedIds = useMemo(
    () => pigeons.data.filter((i) => isDroneRevealed(i.pigeon.id, myFlights, t)).map((i) => i.pigeon.id),
    [pigeons.data, myFlights, t],
  );
  // Rule 5: the drone is revealed and the reveal did not play on this device (second device, closed tab).
  const candidate = revealedIds.find((id) => !revealDismissed.has(id) && !droneRevealSeen(id)) ?? null;
  // Latch it: the sheet sets the key when it opens, so `candidate` is null from the next render on.
  if (!revealing && candidate) setRevealing(candidate);
  const pendingReveal = revealing;
  const sheetPigeon = sheetFor ? pigeonById.get(sheetFor) : undefined;

  // UI only: one batch of crumbs at a time. The API does not enforce this.
  const crumbsOut = lures.data.some((v) => lureState(v.flight?.flight ?? null, t) === 'out');
  const profile = session.profile;
  const seeds = balance.data;

  const run = async (id: string, fn: () => Promise<unknown>, after?: () => void) => {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      after?.();
      void pigeons.refetch();
      void balance.refetch();
    } catch (e) {
      setError(errorText(e));
      throw e;
    } finally {
      setBusyId(null);
    }
  };


  return (
    <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 xl:max-w-[1500px] xl:px-10">
      <header className="mb-8 flex flex-wrap items-end gap-6">
        <div className="flex-1">
          <h1 className="text-3xl font-bold md:text-4xl">{profile ? loftTitle(profile.username) : 'Your loft'}</h1>
          <Squiggle color="var(--color-mint)" />
        </div>
        <SeedJar seeds={seeds} className="xl:hidden" />
      </header>

      {(pigeons.error || error) && (
        <p role="alert" className="mb-4 rounded-2xl border-2 border-ink bg-coral-soft p-3 text-sm">
          {error ?? pigeons.error?.message}
        </p>
      )}

      <div className="space-y-10 xl:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start xl:gap-8 xl:space-y-0">
        <section>
          <SectionTitle>The flock</SectionTitle>
          {pigeons.loading && items.length === 0 && <p className="text-sm text-ink-soft">Counting the pigeons…</p>}
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {lureCards.map((v) => (
              <LureCard key={v.lure.id} view={v} nowMs={t} />
            ))}
            {items.map(({ item, status, jetlag, deliveries, hunger }) => (
              <PigeonCard
                key={item.pigeon.id}
                pigeon={item.pigeon}
                status={status}
                hunger={hunger}
                jetlag={jetlag}
                deliveries={deliveries}
                busy={busyId === item.pigeon.id}
                canFeed={status !== 'retired' && seeds >= FEED_COST_SEEDS}
                onFeed={() =>
                  void run(item.pigeon.id, () => feedPigeon(item.pigeon.id), () =>
                    push({ icon: <Icon name="grain" size={26} />, ...fedToast(item.pigeon.name, FEED_COST_SEEDS), tone: 'sun' }),
                  ).catch(() => undefined)
                }
                onRename={(name) => run(item.pigeon.id, () => renamePigeon(item.pigeon.id, name))}
                upgrades={upgrades.data[item.pigeon.id] ?? []}
                droneRevealed={revealedIds.includes(item.pigeon.id)}
                onUpgrades={() => setSheetFor(item.pigeon.id)}
              />
            ))}
          </ul>
        </section>

        <div className="space-y-10 xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:space-y-6 xl:overflow-y-auto xl:p-1">
          <SeedJar seeds={seeds} className="hidden xl:block" />

          <section>
            <SectionTitle>Get more pigeons</SectionTitle>
            <div className="grid gap-5 md:grid-cols-3 xl:grid-cols-1 xl:gap-4">
              <Card tone="bubblegum" className="flex flex-col gap-3 p-5 xl:p-4">
                <Icon name="bread" size={44} stroke={1.8} />
                <h3 className="text-xl font-semibold">Scatter breadcrumbs</h3>
                <p className="text-sm text-ink-soft">Leave some crumbs out. A wild pigeon might turn up in a few hours, with opinions.</p>
                <Button
                  tone="coral"
                  className="mt-auto"
                  disabled={crumbsOut || seeds < BREADCRUMB_COST_SEEDS || busyId === 'breadcrumbs'}
                  onClick={() =>
                    void run('breadcrumbs', () => scatterBreadcrumbs(), () =>
                      push({ icon: <Icon name="bread" size={26} />, ...breadcrumbsToast(), tone: 'lilac' }),
                    )
                      .then(() => lures.refetch())
                      .catch(() => undefined)
                  }
                >
                  {busyId === 'breadcrumbs' ? 'Scattering…' : crumbsOut ? 'Crumbs are out' : `Scatter for ${BREADCRUMB_COST_SEEDS} seeds`}
                </Button>
              </Card>
              {eggCards.map((egg) => (
                <EggCard
                  key={egg.id}
                  egg={egg}
                  parent={pigeonById.get(egg.parent_pigeon_id)}
                  deliveries={egg.milestone * EGG_MILESTONE_DELIVERIES}
                  nowMs={t}
                />
              ))}
            </div>
          </section>

          {/* TODO(port): the seed jar ledger needs a hook that lists seed_spend rows. None exists, so only the balance shows. */}
        </div>
      </div>
      {sheetPigeon && (
        <UpgradeSheet
          pigeonId={sheetPigeon.id}
          pigeonName={sheetPigeon.name}
          owned={upgrades.data[sheetPigeon.id] ?? []}
          droneRevealed={revealedIds.includes(sheetPigeon.id)}
          balance={seeds}
          onClose={() => setSheetFor(null)}
          onBought={() => {
            void upgrades.refetch();
            void balance.refetch();
          }}
        />
      )}
      {pendingReveal && (
        <DroneReveal
          pigeonId={pendingReveal}
          onClose={() => {
            setRevealDismissed((s) => new Set(s).add(pendingReveal));
            setRevealing(null);
          }}
        />
      )}
    </div>
  );
}
