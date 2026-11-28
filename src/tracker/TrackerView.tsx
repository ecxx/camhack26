import { Suspense, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { TrackerPayload } from '../api/contract';
import { hasDrone } from '../engine';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { Button, Card, Meter, cx } from '../ui/kit';
import { PERSONALITY, skinOf } from '../ui/meta';
import { clockText, dayText, durText } from '../ui/time';

import ClassifiedTrackerView from './ClassifiedTrackerView';
import { MapBoundary, MultiFlightMap, iconOf, useTrackerModel, type TrackerModel } from './model';

export const fmtTime = clockText;
export { headlineOf } from './model';

export default function TrackerView({ data, now }: { data: TrackerPayload; now: number }) {
  const model = useTrackerModel(data, now);
  if (hasDrone(model.f)) return <ClassifiedTrackerView data={data} now={now} model={model} />;
  return <PublicTrackerView data={data} now={now} model={model} />;
}

function PublicTrackerView({ data, now, model }: { data: TrackerPayload; now: number; model: TrackerModel }) {
  const { f, eta, progress, head, flying, remainingKm, swapShown, recs, url, code, list } = model;
  const [showMap, setShowMap] = useState(false);
  const per = data.pigeon ? PERSONALITY[data.pigeon.personality] : null;

  return (
    <div className="min-h-full bg-paper">
      <header className="border-b-2 border-ink bg-sun">
        <div className="mx-auto flex max-w-4xl items-center gap-2 px-4 py-3">
          <Pigeon size={36} skin="golden" personality="showoff" />
          <div className="leading-tight">
            <p className="font-display text-lg font-bold">
              CrossedWings <span className="italic text-coral">Express</span>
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
                const warn = m.kind === 'event' || (m.kind === 'end' && m.event === 'lost');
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
          </Card>
          <Card tone="sun" className="p-4 text-sm" as="section">
            <p className="font-display font-semibold">The small print</p>
            <p className="text-ink-soft">CrossedWings Express accepts no responsibility for hawks, falconers, wind turbines, sudden drizzle or toddlers with a bag of chips.</p>
          </Card>
        </aside>
      </main>
    </div>
  );
}
