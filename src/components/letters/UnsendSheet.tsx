import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { FlightRec, PigeonRow, PigeonWithStatus } from '../../api/contract';
import { unsendFailLine, unsendTargetLine } from '../../copy/templates';
import { hasDrone, positionAt, type UpgradeKind } from '../../engine';
import Icon from '../../ui/Icon';
import Pigeon from '../../ui/Pigeon';
import { Button, Card, Chip, cx } from '../../ui/kit';
import { skinOf } from '../../ui/meta';
import { chaseOutlook, chaserKmh, stallOf } from './helpers';
import { droneRevealSeen } from '../loft/revealState';

export interface UnsendTarget {
  rec: FlightRec;
  toName: string;
  /** The pigeon that carries the message. */
  pigeon: PigeonRow | undefined;
}

export interface UnsendSheetProps {
  body: string;
  targets: readonly UnsendTarget[];
  /** My pigeons at home. */
  chasers: readonly PigeonWithStatus[];
  /** The upgrades of my pigeons (usePigeonUpgrades). The drone counts only after its reveal on this device. */
  upgradesById?: Readonly<Record<string, readonly UpgradeKind[]>>;
  nowMs: number;
  onClose: () => void;
  /** Resolve an error text, or null on success. The first pair is the lead chaser. */
  onChase: (pairs: { deliveryFlightId: string; pigeonId: string }[], chaser: PigeonRow, target: UnsendTarget) => Promise<string | null>;
}

/** The confirm sheet of an unsend. You cannot delete a pigeon: you chase it. */
export default function UnsendSheet({ body, targets, chasers, nowMs, upgradesById = {}, onClose, onChase }: UnsendSheetProps) {
  // The real chase speed (hunger, personality, upgrades), so the fastest pigeon is the default pick.
  const seen = (id: string) => (upgradesById[id] ?? []).filter((k) => k !== 'gov_drone' || droneRevealSeen(id));
  const speedOf = new Map(chasers.map((c) => [c.pigeon.id, chaserKmh(c.pigeon, nowMs, seen(c.pigeon.id))]));
  const sorted = [...chasers].sort((a, b) => (speedOf.get(b.pigeon.id) ?? 0) - (speedOf.get(a.pigeon.id) ?? 0));
  const [pick, setPick] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(targets.map((t) => t.rec.flight.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = targets.filter((t) => chosen.has(t.rec.flight.id));
  const lead = active[0];
  const leadChaser = sorted.find((c) => c.pigeon.id === (pick ?? sorted[0]?.pigeon.id));
  const enough = sorted.length >= active.length;

  const pos = lead ? positionAt(lead.rec.flight, nowMs) : null;
  const stall = lead && pos ? stallOf(lead.rec.flight, pos) : null;
  const targetSpeed = lead?.pigeon?.base_speed_kmh ?? 80;
  // The speed that the target showed so far (stalls and weight included). Falls back to the base speed.
  const elapsedH = lead ? (nowMs - lead.rec.flight.departsAt) / 3_600_000 : 0;
  const shownSpeed = pos && elapsedH > 1e-6 && pos.km > 1 ? pos.km / elapsedH : targetSpeed;
  const remainingKm = lead && pos ? lead.rec.flight.distanceKm - pos.km : 0;

  const go = async () => {
    if (!lead || !leadChaser || !enough) return;
    const rest = sorted.filter((c) => c.pigeon.id !== leadChaser.pigeon.id);
    const pairs = active.map((t, i) => ({ deliveryFlightId: t.rec.flight.id, pigeonId: i === 0 ? leadChaser.pigeon.id : rest[i - 1].pigeon.id }));
    setBusy(true);
    setError(null);
    const err = await onChase(pairs, leadChaser.pigeon, lead);
    if (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 p-0 md:items-center md:p-6" onClick={onClose}>
      <div
        className="animate-float-up max-h-full w-full max-w-lg overflow-y-auto rounded-t-[2rem] border-2 border-ink bg-paper p-5 shadow-sticker-lg md:rounded-[2rem]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsend-title"
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-ink/30 md:hidden" />
        <div className="flex items-start gap-3">
          <span className="animate-wiggle grid size-12 shrink-0 place-items-center rounded-full border-2 border-ink bg-coral text-white">
            <Icon name="siren" size={26} />
          </span>
          <div>
            <h2 id="unsend-title" className="text-2xl font-bold">
              Unsend?
            </h2>
            <p className="text-ink-soft">You cannot delete a pigeon. You can chase it.</p>
          </div>
        </div>

        {targets.length > 1 && (
          <div className="mt-4 space-y-1.5">
            <p className="font-display font-semibold">Chase the pigeons headed to</p>
            {targets.map((t) => (
              <label key={t.rec.flight.id} className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={chosen.has(t.rec.flight.id)}
                  onChange={() =>
                    setChosen((s) => {
                      const n = new Set(s);
                      if (n.has(t.rec.flight.id)) n.delete(t.rec.flight.id);
                      else n.add(t.rec.flight.id);
                      return n;
                    })
                  }
                />
                {t.toName}
              </label>
            ))}
          </div>
        )}

        {lead && pos && (
          <Card tone="sky" className="mt-4 p-3">
            <p className="text-xs font-bold tracking-wide text-ink-soft uppercase">Chasing</p>
            <div className="mt-1 flex items-center gap-3">
              <Pigeon size={44} skin={lead.pigeon ? skinOf(lead.pigeon) : undefined} personality={lead.pigeon?.personality} flying={pos.state === 'flying'} drone={hasDrone(lead.rec.flight)} />
              <div className="min-w-0">
                <p className="font-display font-semibold">
                  {lead.pigeon?.name ?? 'Your pigeon'} · {Math.round(targetSpeed)} km/h
                </p>
                <p className="truncate text-sm text-ink-soft">“{body}”</p>
                <p className="flex items-center gap-1 text-xs font-bold text-coral">
                  {stall && <Icon name={stall.icon} size={14} />} {unsendTargetLine(Math.round(pos.km), stall)}
                </p>
              </div>
            </div>
          </Card>
        )}

        <p className="mt-4 mb-2 font-display font-semibold">Send someone faster</p>
        {sorted.length === 0 && <p className="text-sm text-ink-soft">No pigeon is at home to give chase. Everyone is out on a job.</p>}
        <div className="space-y-2">
          {sorted.map(({ pigeon: p }) => {
            const urgent = Math.round(speedOf.get(p.id) ?? 0);
            const outlook = pos ? chaseOutlook(pos.km, remainingKm, shownSpeed, urgent) : 'catch';
            const on = leadChaser?.pigeon.id === p.id;
            return (
              <label
                key={p.id}
                className={cx('flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-2 transition', on ? 'border-ink bg-sun-soft shadow-sticker-sm' : 'border-ink/20 bg-white')}
              >
                <input type="radio" name="chaser" className="sr-only" checked={on} onChange={() => setPick(p.id)} />
                <Pigeon size={36} skin={skinOf(p)} personality={p.personality} />
                <div className="min-w-0 flex-1">
                  <p className="font-display font-semibold">{p.name}</p>
                  <p className="text-xs text-ink-soft">{urgent} km/h when rushed</p>
                </div>
                <Chip tone={outlook === 'catch' ? 'mint' : outlook === 'far' ? 'coral' : 'sun'}>
                  {outlook === 'catch' ? 'can catch up' : outlook === 'far' ? 'too far ahead' : 'only if it stops'}
                </Chip>
              </label>
            );
          })}
        </div>
        {!enough && active.length > 0 && (
          <p role="alert" className="mt-3 rounded-2xl border-2 border-ink bg-sun-soft px-3 py-1.5 text-sm font-semibold">
            You need {active.length} pigeons at home and have {sorted.length}.{' '}
            <Link to="/loft" className="underline">
              Try breadcrumbs?
            </Link>
          </p>
        )}
        {active.length > 0 && <p className="mt-3 text-xs text-ink-soft">{unsendFailLine(active.map((t) => t.toName))}</p>}
        {error && (
          <p role="alert" className="mt-3 rounded-2xl border-2 border-ink bg-coral-soft px-3 py-1.5 text-sm">
            {error}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <Button tone="paper" onClick={onClose} className="flex-1">
            Let it go
          </Button>
          <Button tone="coral" onClick={() => void go()} className="flex-[2]" disabled={busy || !lead || !leadChaser || !enough}>
            <Icon name="send" size={18} /> Chase it
          </Button>
        </div>
      </div>
    </div>
  );
}
