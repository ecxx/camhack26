import { useMemo, useState } from 'react';
import { estimateEta, useRouteWind, type PigeonWithStatus, type UserRow } from '../../api/contract';
import { weightOf, windLine } from '../../copy/templates';
import { MAX_CHARS, haversineKm } from '../../engine';
import Icon from '../../ui/Icon';
import { Button, Meter, TONE_SOFT, cx } from '../../ui/kit';
import { durText } from '../../ui/time';
import PigeonPicker from '../pigeons/PigeonPicker';

export interface ComposeBoxProps {
  me: UserRow | null;
  /** The other members. One pigeon for each. */
  others: readonly UserRow[];
  pigeons: readonly PigeonWithStatus[];
  nowMs: number;
  /** Resolve true when the message went out: the box clears itself then. */
  onSend: (body: string, pigeonByRecipient: Record<string, string>) => Promise<boolean>;
  onTyping?: () => void;
  disabled?: boolean;
}

export default function ComposeBox({ me, others, pigeons, nowMs, onSend, onTyping, disabled }: ComposeBoxProps) {
  const [body, setBody] = useState('');
  // null = the user did not choose: use the fastest pigeons at home.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const need = others.length;
  const home = useMemo(() => pigeons.filter((p) => p.status === 'home'), [pigeons]);
  const homeIds = new Set(home.map((p) => p.pigeon.id));
  const auto = [...home].sort((a, b) => b.pigeon.base_speed_kmh - a.pigeon.base_speed_kmh).slice(0, need).map((p) => p.pigeon.id);
  const picked = (chosen ?? auto).filter((id) => homeIds.has(id)).slice(0, need);

  const chars = body.length;
  const w = weightOf(chars);
  const lead = pigeons.find((p) => p.pigeon.id === picked[0])?.pigeon ?? null;
  const target = others[0];
  const origin = useMemo(() => (me ? ([me.home_lng, me.home_lat] as [number, number]) : null), [me]);
  const dest = useMemo(() => (target ? ([target.home_lng, target.home_lat] as [number, number]) : null), [target]);
  const wind = useRouteWind(origin, dest);
  const distanceKm = origin && dest ? haversineKm(origin, dest) : 0;
  const eta =
    lead && distanceKm > 0
      ? estimateEta({
          distanceKm,
          chars,
          baseSpeedKmh: lead.base_speed_kmh,
          fedAt: lead.fed_at,
          nowMs,
          personality: lead.personality,
          tailKmh: wind.data,
        })
      : null;

  const ready = chars > 0 && picked.length === need && need > 0 && !disabled && !busy;

  const submit = async () => {
    if (!ready) return;
    const picks: Record<string, string> = {};
    others.forEach((o, i) => (picks[o.id] = picked[i]));
    setBusy(true);
    try {
      if (await onSend(body, picks)) {
        setBody('');
        setChosen(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const tail = Math.round(wind.data);
  const air = eta ? eta.speedKmh - wind.data : 0;
  const windText = eta
    ? windLine(Math.abs(tail) < 3 ? 'calm' : tail > 0 ? 'tail' : 'head', Math.abs(tail), air > 0 ? Math.round((tail / air) * 100) : 0)
    : null;

  return (
    <form
      className="border-t-2 border-ink bg-paper-2/70 p-3 md:p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="mx-auto max-w-3xl space-y-2">
        <PigeonPicker pigeons={pigeons} value={picked} need={need} onChange={setChosen} />
        <div className="flex items-end gap-2">
          <div className="scroll-paper relative flex-1 rounded-3xl border-2 border-ink shadow-sticker-sm">
            <textarea
              value={body}
              maxLength={MAX_CHARS}
              rows={2}
              onChange={(e) => {
                setBody(e.target.value.slice(0, MAX_CHARS));
                onTyping?.();
              }}
              placeholder="Write on the scroll…"
              className="block w-full resize-none bg-transparent px-4 pt-2.5 pb-1 text-[15px] leading-7 outline-none placeholder:text-ink-soft/70"
              aria-label="Your message on the scroll"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2 text-xs font-bold">
              <span className={cx('inline-flex items-center gap-1 rounded-full border-2 border-ink px-2 py-0.5', TONE_SOFT[w.tone])}>
                <Icon name={w.icon} size={13} stroke={2.4} /> {w.label}
              </span>
              <Meter value={chars / MAX_CHARS} tone={w.tone} label="Payload weight" className="!h-2.5 w-16" />
              <span className={cx('tabular-nums', chars >= MAX_CHARS ? 'text-coral' : 'text-ink-soft')}>
                {chars}/{MAX_CHARS}
              </span>
              {chars >= MAX_CHARS && <em className="text-coral">that’s the whole scroll</em>}
              <span className="ml-auto text-ink-soft">
                {eta ? (
                  <>
                    ETA <b className="text-ink tabular-nums">{durText(eta.etaMs / 60_000)}</b> · {Math.round(eta.speedKmh)} km/h (unless hawks)
                  </>
                ) : (
                  'Pick a pigeon to see the ETA'
                )}
              </span>
              {windText && <span className="basis-full text-right font-semibold text-ink-soft">{windText}</span>}
            </div>
          </div>
          <Button type="submit" tone="coral" size="lg" disabled={!ready} className="shrink-0 !px-4" aria-label="Send by pigeon">
            <Icon name="send" size={20} />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>
      </div>
    </form>
  );
}
