import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { atMin, durText, minsOf, useNow } from '../mock/clock';
import { CHASER, MY_FLIGHTS, PERSONALITY, naiveEtaMin, positionAt, type MockFlight } from '../mock/data';
import { weightFromMult } from '../copy/templates';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import SkyMap from '../ui/SkyMap';
import { Button, Card, Meter, cx } from '../ui/kit';

/** Minute (since T0) at which the flight reached `frac`. */
function minAtFrac(f: MockFlight, frac: number): number | null {
  let acc = f.departsMin;
  let prev = 0;
  for (const s of f.segs) {
    if (s.state === 'flying' && frac >= prev && frac <= s.to && s.to > prev) return acc + (s.min * (frac - prev)) / (s.to - prev);
    acc += s.min;
    prev = s.to;
  }
  return null;
}

interface Milestone {
  min: number;
  icon: IconName;
  text: string;
  warn?: boolean;
}

function milestones(f: MockFlight, nowMin: number): Milestone[] {
  const p = positionAt(f, nowMin);
  const out: Milestone[] = [{ min: f.departsMin - 4, icon: 'box', text: `Scroll collected from the ${f.fromLabel} loft` }];
  if (p.state === 'waiting') return out;
  out.push({ min: f.departsMin, icon: 'send', text: 'Your scroll is on its way' });
  for (const t of f.passing ?? []) {
    const m = minAtFrac(f, t.at);
    if (m != null && m <= nowMin && t.at <= p.frac) out.push({ min: m, icon: 'pin', text: `Flapped past ${t.town}` });
  }
  for (const e of p.past) {
    if (e.seg.state === 'stalled') out.push({ min: e.min, icon: 'warning', text: `Slight delay: ${e.seg.label?.replace(/^Delayed: /, '')}`, warn: true });
    if (e.seg.label?.startsWith('Headwind')) out.push({ min: e.min, icon: 'wind', text: e.seg.label });
    if (e.seg.state === 'lost') out.push({ min: e.min, icon: 'hawk', text: e.seg.label ?? 'Lost', warn: true });
  }
  if (p.frac > 0.95 && p.state !== 'arrived') {
    const m = minAtFrac(f, 0.95);
    if (m != null) out.push({ min: m, icon: 'envelope', text: 'Out for delivery. Nearly there' });
  }
  if (p.state === 'arrived') out.push({ min: nowMin, icon: 'check', text: `Delivered to ${f.toLabel}, by hand (well, by wing)` });
  return out.sort((a, b) => b.min - a.min);
}

function headline(f: MockFlight, nowMin: number) {
  const p = positionAt(f, nowMin);
  if (p.state === 'waiting') return { text: 'Waiting for take-off', tone: 'bg-paper-2' };
  if (p.state === 'arrived') return { text: 'Delivered!', tone: 'bg-mint' };
  if (p.state === 'lost') return { text: 'Lost on the way', tone: 'bg-coral text-white' };
  if (p.state === 'intercepted' || p.state === 'caught') return { text: 'Intercepted. Sorry about that', tone: 'bg-lilac text-white' };
  if (p.state === 'stalled') return { text: 'Slight delay', tone: 'bg-sun' };
  if (p.frac > 0.95) return { text: 'Out for delivery', tone: 'bg-mint' };
  return { text: 'Your scroll is on its way', tone: 'bg-sky' };
}

/** Only your own flights have a tracker on your screen. Other people's pigeons stay hidden. */
export default function Tracker() {
  const { flightId = 'f1' } = useParams();
  const f = [...MY_FLIGHTS, CHASER].find((x) => x.id === flightId);
  if (!f) return <NotYours />;
  return <TrackerView f={f} />;
}

function NotYours() {
  return (
    <div className="grid min-h-full place-items-center bg-paper p-6">
      <Card className="max-w-sm p-6 text-center">
        <Icon name="question" size={40} className="mx-auto" />
        <h1 className="mt-3 text-2xl font-bold">No scroll here</h1>
        <p className="mt-1 text-ink-soft">You can only track pigeons you sent.</p>
        <Link to="/sky" className="mt-4 inline-block rounded-full border-2 border-ink bg-sun px-4 py-1.5 font-display font-semibold shadow-sticker-sm">
          See your pigeons
        </Link>
      </Card>
    </div>
  );
}

function TrackerView({ f }: { f: MockFlight }) {
  const now = useNow(500);
  const nowMin = minsOf(now);
  const p = positionAt(f, nowMin);
  const eta = naiveEtaMin(f, p);
  const h = headline(f, nowMin);
  const list = milestones(f, nowMin);
  const [showMap, setShowMap] = useState(false);
  const code = `CW-${f.id.toUpperCase()}-${f.fromLabel.slice(0, 3).toUpperCase()}-${f.toLabel.slice(0, 3).toUpperCase()}`;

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
          <Link to="/" className="ml-auto text-xs font-bold underline">
            design index
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-4xl gap-6 px-4 py-6 md:grid-cols-[1fr_260px]">
        <div className="space-y-5">
          <div>
            <p className="text-xs font-bold tracking-wider text-ink-soft uppercase">Tracking number</p>
            <p className="font-mono text-lg font-bold">{code}</p>
          </div>

          <Card className="overflow-hidden">
            <div className={cx('border-b-2 border-ink px-5 py-4', h.tone)}>
              <p className="font-display text-3xl font-bold md:text-4xl">{h.text}</p>
              {p.state === 'stalled' && (
                <p className="flex items-center gap-1.5 font-semibold">
                  {p.seg?.icon && <Icon name={p.seg.icon} size={18} />} {p.seg?.label}
                </p>
              )}
            </div>
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-2 font-display font-semibold">
                <span className="flex items-center gap-1.5">
                  <Icon name="pin" size={18} /> {f.fromLabel}
                </span>
                <span className="flex items-center gap-1.5">
                  {f.toLabel} <Icon name="home" size={18} />
                </span>
              </div>
              <Meter value={p.frac} tone="sky" rider={<Pigeon size={34} skin={f.skin} personality={f.personality} flying={p.state === 'flying'} />} className="mx-3 !h-5" label="Delivery progress" />
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs font-bold text-ink-soft uppercase">Est. arrival</p>
                  <p className="font-display text-xl font-semibold">{eta != null ? atMin(nowMin + eta) : '—'}</p>
                  {eta != null && <p className="text-xs italic text-ink-soft">(unless hawks)</p>}
                </div>
                <div>
                  <p className="text-xs font-bold text-ink-soft uppercase">Remaining</p>
                  <p className="font-display text-xl font-semibold">{Math.round((1 - p.frac) * f.distanceKm)} km</p>
                  {eta != null && <p className="text-xs text-ink-soft">~{durText(eta)}</p>}
                </div>
                <div>
                  <p className="text-xs font-bold text-ink-soft uppercase">Courier</p>
                  <p className="font-display text-xl font-semibold">{f.pigeonName}</p>
                  <p className="flex items-center gap-1 text-xs text-ink-soft">
                    <Icon name={PERSONALITY[f.personality].icon} size={13} /> {PERSONALITY[f.personality].label}
                  </p>
                </div>
              </div>
              {p.seg?.wind && p.state === 'flying' && <p className="flex items-center gap-2 rounded-2xl bg-sky-soft px-3 py-2 text-sm font-semibold">
                  <Icon name="wind" size={16} /> {p.seg.wind}
                </p>}
              <p className="flex items-center gap-1.5 text-xs text-ink-soft">
                <Icon name={f.id === 'f1' ? 'box' : 'envelope'} size={14} />
                Contents: one scroll, sealed. Weight: {weightFromMult(f.payloadMult ?? 1).label}.
              </p>
            </div>
          </Card>

          <div className="flex gap-2">
            <Button tone={showMap ? 'ink' : 'paper'} size="sm" onClick={() => setShowMap((s) => !s)}>
              <Icon name="map" size={16} /> {showMap ? 'Hide map' : 'Where is it now?'}
            </Button>
          </div>
          {showMap && (
            <Card className="overflow-hidden">
              <SkyMap flights={[f]} selectedId={f.id} compact className="h-80" />
            </Card>
          )}

          <section>
            <h2 className="mb-3 text-xl font-semibold">Journey so far</h2>
            <ol className="space-y-0">
              {list.map((m, i) => (
                <li key={`${m.min}-${m.text}`} className="relative flex gap-3 pb-4">
                  {i < list.length - 1 && <span className="absolute top-8 left-[15px] h-[calc(100%-1.5rem)] w-0.5 bg-ink/20" />}
                  <span className={cx('grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink text-sm', i === 0 ? 'bg-sun' : 'bg-white', m.warn && 'bg-coral-soft text-coral')}>
                    <Icon name={m.icon} size={15} stroke={2.2} />
                  </span>
                  <div className={cx('pt-1', i === 0 && 'animate-float-up')}>
                    <p className={cx('font-semibold leading-tight', m.warn && 'text-coral')}>{m.text}</p>
                    <p className="text-xs text-ink-soft tabular-nums">{/\s/.test(atMin(m.min)) ? atMin(m.min) : `Today ${atMin(m.min)}`}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          <Card tone="lilac" className="p-4 text-center">
            <p className="font-display font-semibold">Take it with you</p>
            <div className="mx-auto mt-3 w-fit rounded-2xl border-2 border-ink bg-white p-3">
              <QRCodeSVG value={typeof location !== 'undefined' ? location.href : 'crossed-wings'} size={150} fgColor="#2d2552" />
            </div>
            <p className="mt-2 text-xs text-ink-soft">No sign-in. We will not read your scroll.</p>
          </Card>
          <Card tone="sun" className="p-4 text-sm">
            <p className="font-display font-semibold">The small print</p>
            <p className="text-ink-soft">Crossed Wings Airmail accepts no responsibility for hawks, falconers, wind turbines, sudden drizzle, toddlers with a bag of chips, or the roof of York Minster.</p>
          </Card>
        </aside>
      </main>
    </div>
  );
}
