import { useState, type ReactNode } from 'react';
import { MAX_CHARS } from '../../engine';
import type { Personality } from '../../engine';
import { estimateEta, formatDuration, weightLabel } from '../../api/derive';

export interface ComposeBoxProps {
  distanceKm: number;
  /** The pigeon picked for the first recipient. null when none. Drives the ETA. */
  selectedPigeon: { baseSpeedKmh: number; fedAt: number; personality?: Personality } | null;
  nowMs: number;
  /** Slot for the pigeon picker. */
  pigeonPicker?: ReactNode;
  /** recipient id -> pigeon id. The parent owns it. */
  pigeonByRecipient: Readonly<Record<string, string>>;
  /** recipient ids that need a pigeon. */
  recipientIds: readonly string[];
  onSend: (body: string, pigeonByRecipient: Record<string, string>) => void;
  onTyping?: () => void;
  disabled?: boolean;
}

export default function ComposeBox(p: ComposeBoxProps) {
  const [body, setBody] = useState('');
  const chars = body.length;
  const ready = chars > 0 && p.recipientIds.every((r) => p.pigeonByRecipient[r]) && !p.disabled;
  const eta = p.selectedPigeon
    ? estimateEta({
        distanceKm: p.distanceKm,
        chars,
        baseSpeedKmh: p.selectedPigeon.baseSpeedKmh,
        fedAt: p.selectedPigeon.fedAt,
        nowMs: p.nowMs,
        personality: p.selectedPigeon.personality,
      })
    : null;

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        p.onSend(body, { ...p.pigeonByRecipient });
        setBody('');
      }}
    >
      <textarea
        value={body}
        maxLength={MAX_CHARS}
        rows={3}
        placeholder="Write a message for the pigeon…"
        className="w-full rounded border border-slate-300 p-2"
        onChange={(e) => {
          setBody(e.target.value.slice(0, MAX_CHARS));
          p.onTyping?.();
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          {chars}/{MAX_CHARS} · {weightLabel(chars)}
          {chars >= MAX_CHARS && <em className="ml-2 text-amber-700">that's all that fits on the scroll</em>}
        </span>
        <span>
          {eta
            ? `~${formatDuration(eta.etaMs)} at ${Math.round(eta.speedKmh)} km/h (unless hawks)`
            : 'Pick a pigeon to see the ETA'}
        </span>
      </div>
      {p.pigeonPicker}
      <button type="submit" disabled={!ready} className="rounded bg-sky-600 px-4 py-2 text-white disabled:opacity-40">
        Send by pigeon
      </button>
    </form>
  );
}
