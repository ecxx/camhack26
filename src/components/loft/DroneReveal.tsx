import { useEffect, useState } from 'react';
import { droneRevealCopy } from '../../copy/templates';
import { Button } from '../../ui/kit';
import Icon from '../../ui/Icon';

import { BAR_COUNT, STEP_MS, barsGone, markDroneRevealSeen, prefersReducedMotion } from './revealState';

function Line({ text, gone }: { text: string; gone: boolean }) {
  return (
    <p className="relative font-mono text-lg font-bold">
      <span className={gone ? 'transition-opacity duration-700' : 'opacity-0'}>{text}</span>
      {!gone && (
        <span aria-hidden="true" className="absolute inset-0 rounded-sm bg-ink" />
      )}
    </p>
  );
}

/** The classified document of the government drone (HANDOFF-U1 3.5.2, rules 4 to 7). The key is set when the sheet opens, so it plays once per device. */
export default function DroneReveal({ pigeonId, onClose }: { pigeonId: string; onClose: () => void }) {
  const reduced = prefersReducedMotion();
  const [step, setStep] = useState(0);

  useEffect(() => {
    markDroneRevealSeen(pigeonId);
  }, [pigeonId]);

  useEffect(() => {
    if (reduced) return;
    const timers = Array.from({ length: BAR_COUNT }, (_, i) => window.setTimeout(() => setStep(i + 1), STEP_MS * (i + 1)));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [reduced]);

  const gone = barsGone(step, reduced);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4" onClick={onClose}>
      <div
        className="animate-float-up w-full max-w-md rounded-lg border-2 border-ink bg-paper p-6 shadow-sticker-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drone-reveal-title"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="drone-reveal-title" className="font-mono text-sm font-bold tracking-widest uppercase">
            {droneRevealCopy.title}
          </h2>
          <span className="rotate-3 rounded-sm border-2 border-coral px-2 font-mono text-xs font-bold tracking-widest text-coral">
            {droneRevealCopy.stamp}
          </span>
        </div>
        <div className="space-y-3">
          <Line text={droneRevealCopy.line1} gone={gone >= 1} />
          <Line text={droneRevealCopy.line2} gone={gone >= 2} />
        </div>
        <div className="mt-5 flex items-center justify-between">
          <Icon name="drone" size={32} />
          <Button tone="sun" size="sm" onClick={onClose} aria-label={droneRevealCopy.closeLabel}>
            {droneRevealCopy.close}
          </Button>
        </div>
      </div>
    </div>
  );
}
