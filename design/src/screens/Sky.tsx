import { useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { atMin, durText, jumpTo, minsOf, setMult, setPaused, useNow } from '../mock/clock';
import { CATCH_MIN, CHASER, CONVERSATIONS, ME, MY_FLIGHTS, USERS, flightById, naiveEtaMin, positionAt, type FlightPos, type MockFlight } from '../mock/data';
import { chaseStatus, eventText, raceText } from '../copy/templates';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { SkyClock, WarpControl } from '../ui/Shell';
import SkyMap, { KIND_COLOR, KIND_LABEL, colorKey } from '../ui/SkyMap';
import { Button, Chip, IconButton, LinkButton, Meter, cx } from '../ui/kit';

const STATE_TEXT: Record<FlightPos['state'], string> = {
  waiting: 'Still on the perch',
  flying: 'Flying',
  stalled: 'Having a breather',
  lost: 'Lost',
  arrived: 'Landed',
  intercepted: 'Intercepted',
  caught: 'Caught up!',
};

function Legend() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(['delivery', 'return', 'intercept'] as const).map((k) => (
        <span key={k} className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-bold">
          <span className="size-2.5 rounded-full" style={{ background: KIND_COLOR[k] }} />
          {KIND_LABEL[k]}
        </span>
      ))}
    </div>
  );
}

function FlightRow({ f, nowMin, onPick }: { f: MockFlight; nowMin: number; onPick: () => void }) {
  const p = positionAt(f, nowMin);
  const col = KIND_COLOR[colorKey(f)];
  return (
    <button onClick={onPick} className="flex w-full items-center gap-3 rounded-2xl border-2 border-ink bg-white p-2 text-left shadow-sticker-sm transition hover:-translate-y-0.5 hover:bg-sky-soft">
      <span className="grid size-11 shrink-0 place-items-center rounded-full border-[3px] bg-paper" style={{ borderColor: col }}>
        <Pigeon size={34} skin={f.skin} personality={f.personality} flying={p.state === 'flying'} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display font-semibold">
          {f.pigeonName} <span className="text-xs font-bold" style={{ color: col }}>· {KIND_LABEL[colorKey(f)]}</span>
        </span>
        <span className="block truncate text-xs text-ink-soft">
          {f.fromLabel} → {f.toLabel}
        </span>
        <Meter value={p.frac} tone="sky" className="mt-1 !h-2.5" />
      </span>
      {p.state === 'stalled' && p.seg?.icon && (
        <span className="text-coral" title={p.seg?.label}>
          <Icon name={p.seg.icon} size={22} />
        </span>
      )}
    </button>
  );
}

function Detail({ f, nowMin, onClose, race, onUnsend }: { f: MockFlight; nowMin: number; onClose: () => void; race: boolean; onUnsend: () => void }) {
  const p = positionAt(f, nowMin);
  const eta = naiveEtaMin(f, p);
  const col = KIND_COLOR[colorKey(f)];
  const feed = [...p.past].reverse();
  const canUnsend = f.kind === 'delivery' && !race && (p.state === 'flying' || p.state === 'stalled');
  return (
    <div className="animate-float-up space-y-4">
      <div className="flex items-start gap-3">
        <div className="grid size-16 shrink-0 place-items-center rounded-3xl border-2 border-ink bg-sky-soft shadow-sticker-sm">
          <Pigeon size={54} skin={f.skin} personality={f.personality} flying={p.state === 'flying'} mood={p.state === 'intercepted' ? 'dizzy' : f.hurt ? 'hurt' : 'happy'} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight font-bold">{f.pigeonName}</h2>
          <p className="text-sm font-bold" style={{ color: col }}>
            {KIND_LABEL[colorKey(f)]}
          </p>
          <p className="text-sm text-ink-soft">
            {f.fromLabel} → {f.toLabel} · {f.distanceKm.toLocaleString('en-GB')} km
          </p>
        </div>
        <IconButton label="Close" onClick={onClose}>
          ✕
        </IconButton>
      </div>

      {f.carries && (
        <div className="scroll-paper flex items-start gap-2 rounded-2xl border-2 border-ink px-3 py-2 text-sm leading-7">
          <Icon name="envelope" size={16} className="mt-1.5" />
          <span>
            <span className="font-bold">Carrying:</span> {f.carries}
          </span>
        </div>
      )}

      <div className="space-y-2 rounded-3xl border-2 border-ink bg-white p-3 shadow-sticker-sm">
        <div className="flex items-center justify-between">
          <span className={cx('flex items-center gap-1.5 font-display text-lg font-semibold', (p.state === 'stalled' || p.state === 'lost' || p.state === 'intercepted') && 'text-coral')}>
            {p.state === 'stalled' && p.seg?.icon && <Icon name={p.seg.icon} size={20} />}
            {p.state === 'stalled' ? p.seg?.label : STATE_TEXT[p.state]}
          </span>
          <span className="font-display font-semibold tabular-nums">{Math.round(p.frac * 100)}%</span>
        </div>
        <Meter value={p.frac} tone={f.kind === 'intercept' ? 'coral' : f.kind === 'return' ? 'mint' : 'sky'} rider={<Pigeon size={24} skin={f.skin} flying={p.state === 'flying'} />} className="my-2" />
        {p.seg?.wind && p.state === 'flying' && <p className="flex items-center gap-1.5 text-sm font-semibold"><Icon name="wind" size={16} /> {p.seg.wind}</p>}
        <p className="text-sm text-ink-soft">
          {f.kind === 'intercept' && (p.state === 'flying' || p.state === 'stalled') ? (
            <>{chaseStatus(f.pigeonName, f.toLabel)}</>
          ) : eta != null ? (
            <>
              ETA ~<b className="text-ink">{durText(eta)}</b> <i>(unless hawks)</i>
            </>
          ) : (
            p.state === 'waiting' ? 'Not off the perch yet.' : STATE_TEXT[p.state]
          )}
        </p>
      </div>

      <div>
        <h3 className="mb-2 font-semibold">Flight log</h3>
        <ol className="relative space-y-2 border-l-[3px] border-dashed border-ink/25 pl-4">
          {feed.map((e, i) => (
            <li key={e.min} className={cx('relative text-sm', i === 0 && 'animate-float-up')}>
              <span className="absolute top-0 -left-[29px] grid size-6 place-items-center rounded-full border-2 border-ink bg-white">
                {e.seg.icon ? <Icon name={e.seg.icon} size={13} stroke={2.4} /> : <span className="size-1.5 rounded-full bg-ink" />}
              </span>
              <span className="mr-2 font-bold tabular-nums text-ink-soft">{atMin(e.min)}</span>
              {e.seg.label}
            </li>
          ))}
          <li className="text-xs italic text-ink-soft">Whatever happens next, we’ll find out when you do.</li>
        </ol>
      </div>

      <div className="flex flex-wrap gap-2">
        <LinkButton to={`/track/${f.id}`} tone="sky" size="sm">
          <Icon name="box" size={16} /> Track it
        </LinkButton>
        {canUnsend && (
          <Button tone="coral" size="sm" onClick={onUnsend}>
            <Icon name="siren" size={16} /> Chase it
          </Button>
        )}
        {f.conversationId && (
          <LinkButton to={`/chat/${f.conversationId}`} tone="paper" size="sm">
            <Icon name="chat" size={16} /> Back to chat
          </LinkButton>
        )}
      </div>
    </div>
  );
}

function RaceBanner({ nowMin }: { nowMin: number }) {
  const targetFlight = flightById('f1')!;
  const target = positionAt({ ...targetFlight, caughtMin: CATCH_MIN }, nowMin);
  const chaser = positionAt(CHASER, nowMin);
  const gap = Math.max(0, Math.round((target.frac - chaser.frac) * targetFlight.distanceKm));
  const done = nowMin >= CATCH_MIN;
  const stall = (target.state === 'stalled' || done) && target.seg?.event ? eventText(target.seg.event) : null;
  const conv = CONVERSATIONS.find((c) => c.id === targetFlight.conversationId);
  const people = (conv?.members ?? []).filter((m) => m !== ME).map((m) => USERS[m].name);
  const text = raceText({ chaser: CHASER.pigeonName, target: targetFlight.pigeonName, gapKm: gap, started: chaser.state !== 'waiting', done, targetStall: stall, people });
  const catchFrac = CHASER.segs[0].to;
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
        <Pigeon size={30} skin={CHASER.skin} personality={CHASER.personality} flying={!done} />
        <div className="relative h-3 flex-1 rounded-full border-2 border-ink bg-white">
          <div className="absolute inset-y-0 left-0 rounded-full bg-coral" style={{ width: `${Math.min(1, chaser.frac / catchFrac) * 100}%` }} />
        </div>
        <Pigeon size={30} skin={targetFlight.skin} personality={targetFlight.personality} flying={target.state === 'flying'} mood={done ? 'dizzy' : 'happy'} />
      </div>
    </div>
  );
}

export default function Sky() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('flight');
  const race = params.get('race') === '1';
  const now = useNow(500);
  const nowMin = minsOf(now);
  const started = useRef(false);

  useEffect(() => {
    if (!race) started.current = false;
    if (race && !started.current) {
      started.current = true;
      jumpTo(0);
      setPaused(false);
      setMult(60);
    }
  }, [race]);

  const flights = useMemo(() => (race ? [{ ...MY_FLIGHTS[0], caughtMin: CATCH_MIN }, ...MY_FLIGHTS.slice(1), CHASER] : MY_FLIGHTS), [race]);
  const inAir = flights.filter((f) => ['flying', 'stalled', 'lost', 'intercepted', 'caught'].includes(positionAt(f, nowMin).state));
  const sel = flights.find((f) => f.id === selected) ?? null;
  const pick = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('flight', id);
    else next.delete('flight');
    setParams(next, { replace: true });
  };

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative h-[62%] shrink-0 border-b-2 border-ink md:h-full md:flex-1 md:border-r-2 md:border-b-0">
        <SkyMap flights={flights} selectedId={selected} onSelect={(id) => pick(id === selected ? null : id)} className="h-full" crop />
        <div className="absolute top-3 left-3 flex flex-col items-start gap-2 xl:top-5 xl:left-5">
          <span className="rounded-full border-2 border-ink bg-white px-3 py-1 text-sm shadow-sticker-sm">
            <SkyClock />
          </span>
          <WarpControl />
        </div>
        {race && (
          <div className="absolute right-3 bottom-3 left-3 md:top-3 md:bottom-auto md:left-auto md:w-80 xl:top-5 xl:right-5">
            <RaceBanner nowMin={nowMin} />
          </div>
        )}
      </div>

      <aside className="min-h-0 flex-1 overflow-y-auto bg-paper p-4 md:w-[380px] md:flex-none md:p-5 xl:w-[420px] xl:p-6">
        {sel ? (
          <Detail
            f={sel}
            nowMin={nowMin}
            race={race}
            onClose={() => pick(null)}
            onUnsend={() => {
              const next = new URLSearchParams({ race: '1', flight: 'f7' });
              started.current = false;
              setParams(next);
            }}
          />
        ) : (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold">The sky</h1>
              <p className="text-sm text-ink-soft">Tap a pigeon to see how it’s getting on.</p>
            </div>
            <Legend />
            <div className="space-y-2">
              {inAir.map((f) => (
                <FlightRow key={f.id} f={f} nowMin={nowMin} onPick={() => pick(f.id)} />
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              {!race ? (
                <Button tone="coral" size="sm" onClick={() => setParams(new URLSearchParams({ race: '1', flight: 'f7' }))}>
                  <Icon name="siren" size={16} /> Demo: the chase
                </Button>
              ) : (
                <>
                  <Button tone="sun" size="sm" onClick={() => jumpTo(0)}>
                    <Icon name="replay" size={16} /> Run it again
                  </Button>
                  <Button tone="paper" size="sm" onClick={() => setParams(new URLSearchParams())}>
                    Back to the sky
                  </Button>
                </>
              )}
              <Link to="/director" className="self-center text-sm font-bold text-sky-deep underline">
                Director panel
              </Link>
            </div>
            <Chip tone="sun">
              <Icon name="sparkle" size={14} /> Try 600× and watch the afternoon fly by
            </Chip>
          </div>
        )}
      </aside>
    </div>
  );
}
