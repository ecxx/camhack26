import { Link } from 'react-router-dom';
import type { FlightRec, PigeonRow, UserRow } from '../../api/contract';
import { feedWithOutcome, haversineKm, type FlightEnd, type FlightEndInfo, type Town } from '../../engine';
import towns from '../../../fixtures/towns.json';
import { chaseStatus, raceText } from '../../copy/templates';
import { stripEmoji, textOfEvent } from '../../map/eventKinds';
import Icon, { type IconName } from '../../ui/Icon';
import Pigeon from '../../ui/Pigeon';
import { IconButton, LinkButton, Meter, cx } from '../../ui/kit';
import { FLIGHT_COLOR, FLIGHT_LABEL, flightColorKey, skinOf, type Tone } from '../../ui/meta';
import { clockText, durText } from '../../ui/time';
import { naiveEtaMin, placeOf, stallOf, viewOf, windOf, type FlightView } from './flightView';

export interface SkyCtx {
  pigeonsById: ReadonlyMap<string, PigeonRow>;
  usersById: ReadonlyMap<string, UserRow>;
  ends: ReadonlyMap<string, FlightEndInfo>;
  all: readonly FlightRec[];
  t: number;
}

const END_TEXT: Record<FlightEnd, string> = { delivered: 'Landed', lost: 'Lost', intercepted: 'Caught', caught: 'Caught up!' };
const STATE_TEXT = { waiting: 'Still on the perch', flying: 'Flying', stalled: 'Having a breather', detour: 'Having a breather', lost: 'Lost', arrived: 'Landed', intercepted: 'Caught' } as const;

const kindTone = (kind: FlightRec['flight']['kind']): Tone => (kind === 'intercept' ? 'coral' : kind === 'return' ? 'mint' : 'sky');
const colorOf = (rec: FlightRec) => FLIGHT_COLOR[flightColorKey(rec.flight.kind, true)];
const labelOf = (rec: FlightRec) => FLIGHT_LABEL[flightColorKey(rec.flight.kind, true)];

export function Legend() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(['delivery', 'return', 'intercept'] as const).map((k) => (
        <span key={k} className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-bold">
          <span className="size-2.5 rounded-full" style={{ background: FLIGHT_COLOR[k] }} />
          {FLIGHT_LABEL[k]}
        </span>
      ))}
    </div>
  );
}

export function FlightRow({ v, ctx, onPick }: { v: FlightView; ctx: SkyCtx; onPick: () => void }) {
  const { flight, meta } = v.rec;
  const pigeon = flight.pigeonId ? ctx.pigeonsById.get(flight.pigeonId) : undefined;
  const col = colorOf(v.rec);
  const stall = stallOf(v);
  const from = placeOf(meta.fromUser, meta.origin, ctx.usersById);
  const to = placeOf(meta.toUser, meta.dest, ctx.usersById);
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex w-full items-center gap-3 rounded-2xl border-2 border-ink bg-white p-2 text-left shadow-sticker-sm transition hover:-translate-y-0.5 hover:bg-sky-soft"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-full border-[3px] bg-paper" style={{ borderColor: col }}>
        <Pigeon size={34} skin={pigeon ? skinOf(pigeon) : 'classic'} personality={pigeon?.personality} flying={!v.over && v.pos.state === 'flying'} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display font-semibold">
          {pigeon?.name ?? 'A pigeon'} <span className="text-xs font-bold" style={{ color: col }}>· {labelOf(v.rec)}</span>
        </span>
        {(from || to) && (
          <span className="block truncate text-xs text-ink-soft">
            {from ?? '…'} → {to ?? '…'}
          </span>
        )}
        <Meter value={v.frac} tone="sky" className="mt-1 !h-2.5" label="Progress" />
      </span>
      {stall && (
        <span className="text-coral" title={stall.text}>
          <Icon name={stall.icon} size={22} />
        </span>
      )}
    </button>
  );
}

export function Detail({ v, ctx, race, onClose }: { v: FlightView; ctx: SkyCtx; race: boolean; onClose: () => void }) {
  const { flight, meta } = v.rec;
  const pigeon = flight.pigeonId ? ctx.pigeonsById.get(flight.pigeonId) : undefined;
  const name = pigeon?.name ?? 'A pigeon';
  const col = colorOf(v.rec);
  const eta = naiveEtaMin(v, pigeon);
  const stall = stallOf(v);
  const wind = windOf(v, pigeon);
  const from = placeOf(meta.fromUser, meta.origin, ctx.usersById);
  const to = placeOf(meta.toUser, meta.dest, ctx.usersById);
  const children = ctx.all.map((r) => r.flight).filter((c) => c.parentFlightId === flight.id);
  const feed = feedWithOutcome(flight, ctx.t, children, towns as Town[]).reverse(); // only entries that started
  const statusText = v.over && v.end ? END_TEXT[v.end.how] : stall ? stall.text : STATE_TEXT[v.pos.state];
  const bad = v.stalled || (v.over && v.end?.how !== 'delivered') || v.pos.state === 'lost';
  const parent = flight.parentFlightId ? ctx.all.find((r) => r.flight.id === flight.parentFlightId) : undefined;
  const targetName = parent?.flight.pigeonId ? ctx.pigeonsById.get(parent.flight.pigeonId)?.name : undefined;
  return (
    <div className="animate-float-up space-y-4">
      <div className="flex items-start gap-3">
        <div className="grid size-16 shrink-0 place-items-center rounded-3xl border-2 border-ink bg-sky-soft shadow-sticker-sm">
          <Pigeon size={54} skin={pigeon ? skinOf(pigeon) : 'classic'} personality={pigeon?.personality} flying={!v.over && v.pos.state === 'flying'} mood={v.over && v.end?.how === 'intercepted' ? 'dizzy' : 'happy'} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight font-bold">{name}</h2>
          <p className="text-sm font-bold" style={{ color: col }}>
            {labelOf(v.rec)}
          </p>
          <p className="text-sm text-ink-soft">
            {from && to ? `${from} → ${to} · ` : ''}
            {Math.round(flight.distanceKm).toLocaleString('en-GB')} km
          </p>
        </div>
        <IconButton label="Close" onClick={onClose}>
          <Icon name="close" size={18} />
        </IconButton>
      </div>

      {/* TODO(port): the design shows what the pigeon carries (message body). The map has no message data here; add it when a hook gives the body of my own flight. */}

      <div className="space-y-2 rounded-3xl border-2 border-ink bg-white p-3 shadow-sticker-sm">
        <div className="flex items-center justify-between">
          <span className={cx('flex items-center gap-1.5 font-display text-lg font-semibold', bad && 'text-coral')}>
            {stall && <Icon name={stall.icon} size={20} />}
            {statusText}
          </span>
          <span className="font-display font-semibold tabular-nums">{Math.round(v.frac * 100)}%</span>
        </div>
        <Meter value={v.frac} tone={kindTone(flight.kind)} rider={<Pigeon size={24} skin={pigeon ? skinOf(pigeon) : 'classic'} flying={!v.over && v.pos.state === 'flying'} />} className="my-2" label="Progress" />
        {wind && (
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Icon name="wind" size={16} /> {wind}
          </p>
        )}
        <p className="text-sm text-ink-soft">
          {flight.kind === 'intercept' && !v.over && v.pos.state !== 'waiting' ? (
            chaseStatus(name, targetName ?? 'the other pigeon')
          ) : eta != null ? (
            <>
              ETA ~<b className="text-ink">{durText(eta)}</b> <i>(unless hawks)</i>
            </>
          ) : v.pos.state === 'waiting' ? (
            'Not off the perch yet.'
          ) : (
            statusText
          )}
        </p>
      </div>

      <div>
        <h3 className="mb-2 font-semibold">Flight log (as told by the pigeon)</h3>
        <ol className="relative space-y-2 border-l-[3px] border-dashed border-ink/25 pl-4">
          {/* The newest entry is at the top, so the unknown next event goes above it. */}
          {!v.over && (
            <li className="relative text-sm text-ink-soft italic">
              <span className="absolute top-0 -left-[29px] grid size-6 place-items-center rounded-full border-2 border-dashed border-ink bg-paper font-display text-xs font-bold not-italic text-ink">
                ?
              </span>
              <span className="mr-2 font-bold not-italic tabular-nums">??:??</span>
              The wind knows. The wind is not telling.
            </li>
          )}
          {feed.map((e, i) => (
            <li key={`${e.atMs}-${i}`} className={cx('relative text-sm', i === 0 && 'animate-float-up')}>
              <span className="absolute top-0 -left-[29px] grid size-6 place-items-center rounded-full border-2 border-ink bg-white">
                <Icon name={feedIcon(e.event)} size={13} stroke={2.4} />
              </span>
              <span className="mr-2 font-bold tabular-nums text-ink-soft">{clockText(e.atMs)}</span>
              {stripEmoji(e.label)}
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-wrap gap-2">
        <LinkButton to={`/track/${flight.id}`} tone="sky" size="sm">
          <Icon name="box" size={16} /> Track it like a parcel
        </LinkButton>
        {meta.conversationId && (
          <LinkButton to={`/chat/${meta.conversationId}`} tone="paper" size="sm">
            <Icon name="chat" size={16} /> Back to the chat
          </LinkButton>
        )}
        {race && (
          <Link to="/sky" className="self-center text-sm font-bold text-sky-deep underline">
            Back to the sky
          </Link>
        )}
      </div>
    </div>
  );
}

function feedIcon(event: string | undefined): IconName {
  if (event === 'delivered') return 'envelope';
  if (event === 'intercepted' || event === 'caught') return 'target';
  if (event === 'lost') return 'hawk';
  if (event === 'greggs' || event === 'bread' || event === 'turbine' || event === 'hawk' || event === 'rival' || event === 'rain' || event === 'storm') return textOfEvent(event).icon;
  return 'pin';
}

/** The interception race: the chaser and its target. Uses only my own flights. */
export function RaceBanner({ target, chaser, ctx }: { target: FlightRec; chaser: FlightRec; ctx: SkyCtx }) {
  const tv = viewOf(target, ctx.ends, ctx.t);
  const cv = viewOf(chaser, ctx.ends, ctx.t);
  const done = chaser.flight.caughtAt != null && ctx.t >= chaser.flight.caughtAt;
  const started = ctx.t >= chaser.flight.departsAt;
  const stallView = done && chaser.flight.caughtAt != null ? viewOf(target, new Map(), chaser.flight.caughtAt) : tv;
  const stallEv = stallView.stalled ? target.flight.timeline[stallView.pos.segmentIndex]?.event : undefined;
  const stall = stallEv ? textOfEvent(stallEv) : null;
  const gapKm = Math.max(0, Math.round(haversineKm([tv.pos.lng, tv.pos.lat], [cv.pos.lng, cv.pos.lat])));
  const chaserName = (chaser.flight.pigeonId && ctx.pigeonsById.get(chaser.flight.pigeonId)?.name) || 'The chaser';
  const targetPigeon = target.flight.pigeonId ? ctx.pigeonsById.get(target.flight.pigeonId) : undefined;
  const chaserPigeon = chaser.flight.pigeonId ? ctx.pigeonsById.get(chaser.flight.pigeonId) : undefined;
  const people = [target.meta.toUser ? ctx.usersById.get(target.meta.toUser)?.username : undefined].filter((n): n is string => !!n);
  const text = raceText({ chaser: chaserName, target: targetPigeon?.name ?? 'the target', gapKm, started, done, targetStall: stall, people });
  const catchKm = chaser.flight.catchKm;
  const progress = done ? 1 : catchKm ? Math.min(1, cv.pos.km / catchKm) : cv.frac;
  return (
    <div className={cx('rounded-3xl border-2 border-ink p-3 shadow-sticker', done ? 'bg-mint-soft' : 'bg-coral-soft')}>
      <p className="flex items-center gap-2 font-display text-lg font-semibold">
        <Icon name={done ? 'sparkle' : 'flag'} size={20} />
        {text.title}
      </p>
      <p className="text-sm">
        {text.line} {stall && !done && <Icon name={stall.icon} size={16} className="align-text-bottom" />}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Pigeon size={30} skin={chaserPigeon ? skinOf(chaserPigeon) : 'classic'} personality={chaserPigeon?.personality} flying={!done} />
        <div className="relative h-3 flex-1 rounded-full border-2 border-ink bg-white">
          <div className="absolute inset-y-0 left-0 rounded-full bg-coral" style={{ width: `${progress * 100}%` }} />
        </div>
        <Pigeon size={30} skin={targetPigeon ? skinOf(targetPigeon) : 'classic'} personality={targetPigeon?.personality} flying={tv.pos.state === 'flying'} mood={done ? 'dizzy' : 'happy'} />
      </div>
    </div>
  );
}

export function EmptySky() {
  return (
    <div className="space-y-3 rounded-3xl border-2 border-dashed border-ink/30 bg-white p-4 text-sm text-ink-soft">
      <p>No pigeons in the air right now. The sky is suspiciously quiet. Write a letter and one will take off.</p>
      <LinkButton to="/new" tone="coral" size="sm">
        <Icon name="send" size={16} /> New letter
      </LinkButton>
    </div>
  );
}
