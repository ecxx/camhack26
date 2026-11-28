import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { FlightRec, TrackerPayload } from '../api/contract';
import towns from '../../fixtures/towns.json';
import { flightEndInfo, kmAt, pathLengthKm, positionAt, type Flight } from '../engine';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { Button, Card, Meter, cx } from '../ui/kit';
import { PERSONALITY, skinOf } from '../ui/meta';
import { clockText, dayText, durText } from '../ui/time';
import { buildMilestones, computeEta, progressFraction, type Milestone } from './milestones';

const MultiFlightMap = lazy(() => import('../map/MultiFlightMap').then((m) => ({ default: m.MultiFlightMap })));

export const fmtTime = clockText;

type Headline = { text: string; tone: string };

function toRec(f: Flight): FlightRec {
  const first = f.path[0];
  const last = f.path[f.path.length - 1];
  return {
    flight: f,
    meta: { conversationId: null, messageId: null, fromUser: null, toUser: null, createdBy: '', origin: first, dest: last },
  };
}

/** Headline from the engine state. The outcome shows only after the end time has passed. */
export function headlineOf(f: Flight, children: readonly Flight[], now: number): Headline {
  const end = flightEndInfo(f, children);
  if (now >= end.atMs) {
    if (end.how === 'lost') return { text: 'Lost on the way', tone: 'bg-coral text-white' };
    if (end.how === 'intercepted') return { text: 'Intercepted. Sorry about that', tone: 'bg-lilac text-white' };
    return { text: 'Delivered!', tone: 'bg-mint' };
  }
  switch (positionAt(f, now, null).state) {
    case 'waiting':
      return { text: 'Waiting for take-off', tone: 'bg-paper-2' };
    case 'stalled':
      return { text: 'Slight delay. Probably fine.', tone: 'bg-sun' };
    case 'detour':
      return { text: 'Taking a little detour', tone: 'bg-lilac text-white' };
    default:
      return { text: 'Your scroll is on its way', tone: 'bg-sky' };
  }
}

function iconOf(m: Milestone): IconName {
  switch (m.kind) {
    case 'collected':
      return 'box';
    case 'departed':
      return 'send';
    case 'passing':
      return 'pin';
    case 'out_for_delivery':
      return 'envelope';
    case 'end':
      return /lost|hawk/i.test(m.label) ? 'hawk' : /intercept|caught/i.test(m.label) ? 'target' : 'check';
    default:
      return /wind/i.test(m.label) ? 'wind' : /rain/i.test(m.label) ? 'rain' : 'warning';
  }
}

export default function TrackerView({ data, now }: { data: TrackerPayload; now: number }) {
  const { flight: f, children } = data;
  const [showMap, setShowMap] = useState(false);
  const milestones = useMemo(
    () => buildMilestones({ flight: f, children, now, towns, fromLabel: data.fromLabel }),
    [f, children, now, data.fromLabel],
  );
  const end = flightEndInfo(f, children);
  const ended = now >= end.atMs;
  const eta = ended ? null : computeEta(f, now, children);
  const progress = progressFraction(f, now, children);
  const head = headlineOf(f, children, now);
  const flying = !ended && positionAt(f, now, null).state === 'flying';
  const remainingKm = Math.max(0, Math.round(pathLengthKm(f.path) - kmAt(f, now, ended ? end.atMs : null).km));
  const swapShown = data.swap && data.swap.at <= now;
  const recs = useMemo(() => [f, ...children].map(toRec), [f, children]);
  const url = typeof location !== 'undefined' ? location.href.split('#')[0] : '';
  const code = `CW-${f.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  const per = data.pigeon ? PERSONALITY[data.pigeon.personality] : null;
  const list = [...milestones].reverse();

  return (
    <div className="min-h-full bg-paper">
      <header className="border-b-2 border-ink bg-sun">
        <div className="mx-auto flex max-w-4xl items-center gap-2 px-4 py-3">
          <Pigeon size={36} skin="golden" personality="showoff" />
          <div className="leading-tight">
            <p className="font-display text-lg font-bold">
              Crossed Wings <span className="italic text-coral">Airmail</span>
            </p>
            <p className="text-[11px] font-bold tracking-widest text-ink/70 uppercase">Parcel tracking · arrives eventually</p>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-4xl gap-6 px-4 py-6 md:grid-cols-[1fr_260px]">
        <div className="min-w-0 space-y-5">
          <div>
            <p className="text-xs font-bold tracking-wider text-ink-soft uppercase">Tracking number (very official)</p>
            <p className="font-mono text-lg font-bold">{code}</p>
          </div>

          <Card className="overflow-hidden">
            <div className={cx('border-b-2 border-ink px-5 py-4', head.tone)}>
              <p className="font-display text-3xl font-bold md:text-4xl" data-testid="status">
                {head.text}
              </p>
            </div>
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-2 font-display font-semibold">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Icon name="pin" size={18} /> <span className="truncate">{data.fromLabel ?? 'A secret loft'}</span>
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{data.toLabel ?? 'A secret loft'}</span> <Icon name="home" size={18} />
                </span>
              </div>
              <div role="progressbar" aria-label="Delivery progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                <Meter
                  value={progress}
                  tone="sky"
                  rider={<Pigeon size={34} skin={skinOf({ id: f.id, skin: null })} personality={data.pigeon?.personality} flying={flying} />}
                  className="mx-3 !h-5"
                />
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs font-bold text-ink-soft uppercase">Est. arrival</p>
                  <p className="font-display text-xl font-semibold tabular-nums">{eta ? `${dayText(eta.etaMs)} ${clockText(eta.etaMs)}` : '—'}</p>
                  {eta && <p className="text-xs italic text-ink-soft">(unless hawks)</p>}
                </div>
                <div>
                  <p className="text-xs font-bold text-ink-soft uppercase">Still to flap</p>
                  <p className="font-display text-xl font-semibold tabular-nums">{remainingKm} km</p>
                  <p className="text-xs text-ink-soft">{Math.round(progress * 100)}% of the route</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-ink-soft uppercase">Courier</p>
                  <p className="font-display text-xl font-semibold">{data.pigeon ? data.pigeon.name : 'A nameless hero'}</p>
                  {per && (
                    <p className="flex items-center gap-1 text-xs text-ink-soft">
                      <Icon name={per.icon} size={13} /> {per.label}
                    </p>
                  )}
                </div>
              </div>
              {eta && <p className="text-xs text-ink-soft">About {durText((eta.etaMs - now) / 60000)} to go, if nothing goes wrong.</p>}
              <p className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Icon name="envelope" size={14} /> Contents: one scroll, sealed.
              </p>
            </div>
          </Card>

          {swapShown && data.swap && (
            <p className="flex items-center gap-2 rounded-2xl border-2 border-ink bg-lilac-soft px-4 py-2 text-sm font-semibold">
              <Icon name="swap" size={18} /> Swapped scrolls with another pigeon near {data.swap.nearLabel}
            </p>
          )}

          <div>
            <Button tone={showMap ? 'ink' : 'paper'} size="sm" onClick={() => setShowMap((s) => !s)}>
              <Icon name="map" size={16} /> {showMap ? 'Fold the map away' : 'Where is it now?'}
            </Button>
          </div>
          {showMap && (
            <Card className="overflow-hidden">
              <div className="h-80">
                <MapBoundary>
                  <Suspense fallback={<p className="p-3 text-sm text-ink-soft">Unfolding the map...</p>}>
                    <MultiFlightMap flights={recs} selectedFlightId={f.id} hideFlightPanel />
                  </Suspense>
                </MapBoundary>
              </div>
            </Card>
          )}

          <section>
            <h2 className="mb-3 text-xl font-semibold">Journey so far</h2>
            <ol className="space-y-0" aria-label="Milestones">
              {list.map((m, i) => {
                const warn = m.kind === 'event' || (m.kind === 'end' && /lost|hawk/i.test(m.label));
                return (
                  <li key={`${m.atMs}-${m.kind}-${i}`} className="relative flex gap-3 pb-4">
                    {i < list.length - 1 && <span className="absolute top-8 left-[15px] h-[calc(100%-1.5rem)] w-0.5 bg-ink/20" />}
                    <span className={cx('grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink text-sm', warn ? 'bg-coral-soft text-coral' : i === 0 ? 'bg-sun' : 'bg-white')}>
                      <Icon name={iconOf(m)} size={15} stroke={2.2} />
                    </span>
                    <div className="min-w-0 pt-1">
                      <p className={cx('font-semibold leading-tight', warn && 'text-coral')}>{m.label}</p>
                      <p className="text-xs text-ink-soft tabular-nums">
                        {dayText(m.atMs)} {clockText(m.atMs)}
                      </p>
                    </div>
                  </li>
                );
              })}
              {list.length === 0 && <li className="text-sm text-ink-soft">Not collected yet. The pigeon is still on the perch.</li>}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          <Card tone="lilac" className="p-4 text-center" as="section">
            <p className="font-display font-semibold">Take it with you</p>
            <div className="mx-auto mt-3 w-fit rounded-2xl border-2 border-ink bg-white p-3">
              <QRCodeSVG value={url} size={150} fgColor="#2d2552" />
            </div>
            <p className="mt-2 text-xs text-ink-soft">No sign-in. We will not read your scroll.</p>
          </Card>
          <Card tone="sun" className="p-4 text-sm" as="section">
            <p className="font-display font-semibold">The small print</p>
            <p className="text-ink-soft">Crossed Wings Airmail accepts no responsibility for hawks, falconers, wind turbines, sudden drizzle or toddlers with a bag of chips.</p>
          </Card>
        </aside>
      </main>
    </div>
  );
}

/** WebGL can fail: show a message and keep the rest of the page. */
class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p className="p-3 text-sm text-ink-soft">The map will not unfold on this device.</p> : this.props.children;
  }
}
