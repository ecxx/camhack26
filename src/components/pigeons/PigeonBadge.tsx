import { hungry } from '../../engine';
import type { PigeonStatus, PigeonRow } from '../../api/contract';

const STATUS: Record<PigeonStatus, { label: string; cls: string }> = {
  home: { label: 'Home', cls: 'bg-emerald-100 text-emerald-800' },
  outbound: { label: 'Flying out', cls: 'bg-sky-100 text-sky-800' },
  waiting: { label: 'Waiting for a reply', cls: 'bg-amber-100 text-amber-800' },
  returning: { label: 'Flying home', cls: 'bg-indigo-100 text-indigo-800' },
  incoming: { label: 'Wild, incoming', cls: 'bg-fuchsia-100 text-fuchsia-800' },
};

const PERSONALITY: Record<PigeonRow['personality'], string> = {
  lazy: '😴 lazy',
  showoff: '😎 showoff',
  loyal: '🤝 loyal',
  chaotic: '🌀 chaotic',
};

export function hungerLabel(h: number): string {
  if (h <= 0) return 'well fed';
  if (h < 0.5) return 'peckish';
  if (h < 1) return 'hungry';
  return 'starving';
}

export interface PigeonBadgeProps {
  pigeon: PigeonRow;
  status: PigeonStatus;
  nowMs: number;
}

export default function PigeonBadge({ pigeon, status, nowMs }: PigeonBadgeProps) {
  const s = STATUS[status];
  const h = hungry(nowMs, pigeon.fed_at);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span aria-hidden>🐦</span>
      <span className="font-medium">{pigeon.name}</span>
      <span className={`rounded-full px-2 py-0.5 text-xs ${s.cls}`}>{s.label}</span>
      <span className="text-xs text-slate-600">{PERSONALITY[pigeon.personality]}</span>
      <span className={`text-xs ${h >= 0.5 ? 'text-red-700' : 'text-slate-500'}`}>{hungerLabel(h)}</span>
    </span>
  );
}
