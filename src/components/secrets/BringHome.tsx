import { useState } from 'react';
import { clockWorld, useNow, warpClockTo } from '../../clock';
import { jumpText, useBringHome } from '../../api/bringHome';
import type { DirectorClockContext } from '../../map';
import Icon from '../../ui/Icon';
import { cx } from '../../ui/kit';
import { clockText, dayText } from '../../ui/time';

const STATUS: Record<string, string> = {
  outbound: 'out',
  waiting: 'waits for the read',
  returning: 'flies home',
  incoming: 'on the way',
  egg: 'egg',
};

/**
 * Demo only: warp the clock (the clock of the switch above: shared server or local preview) to just
 * after the time when every pigeon that the signed-in user can see is home (my pigeons and the pigeons
 * of my conversations) and every egg of my loft has hatched. Then 1x.
 * It only moves time forward. On the main world it asks first.
 */
export default function BringHome({ sb, busy, run }: DirectorClockContext) {
  const plan = useBringHome();
  const t = useNow(1000);
  const [confirm, setConfirm] = useState(false);
  const [warping, setWarping] = useState(false);
  const dangerous = !!sb && clockWorld() === 'main';
  const target = plan.targetMs;
  const left = target != null ? target - t : 0;
  const away = plan.away.filter((a) => a.doneAt > t);
  const canJump = !plan.loading && !plan.error && target != null && left > 0;

  const go = () => {
    if (!canJump || target == null) return;
    if (dangerous && !confirm) {
      setConfirm(true);
      return;
    }
    setConfirm(false);
    setWarping(true);
    void run(() => warpClockTo(sb, target)).finally(() => {
      setWarping(false);
      plan.refresh();
    });
  };

  let note: string;
  if (plan.error) note = plan.error === 'not signed in' ? 'Sign in as the presenter to see the loft.' : `Cannot plan: ${plan.error}`;
  else if (plan.loading) note = 'Looking for pigeons that are away...';
  else if (!canJump) note = 'Everyone is home. Nothing to wait for.';
  else note = `${away.length} away. Home by ${dayText(target!)} ${clockText(target!)}.`;

  return (
    <div className="space-y-2 rounded-2xl border-2 border-paper/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || !canJump}
          onClick={go}
          className={cx('inline-flex items-center gap-1.5 rounded-full border-2 px-4 py-1.5 font-display font-semibold disabled:opacity-40', canJump ? 'border-mint bg-mint text-ink' : 'border-paper/30')}
        >
          <Icon name="home" size={16} /> Bring all pigeons home
          {canJump && <span className="font-mono text-xs">Jump {jumpText(left)}</span>}
        </button>
        <span className="text-xs text-paper/70">{warping ? 'Warping. Do not touch the speed buttons.' : note}</span>
      </div>
      {away.length > 0 && !warping && (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {away.slice(0, 12).map((a) => (
            <li key={a.id} className="rounded-full border border-paper/30 px-2 py-0.5" data-tip={`${dayText(a.doneAt)} ${clockText(a.doneAt)}`}>
              <Icon name={a.kind === 'egg' ? 'egg' : 'bird'} size={12} /> {a.name}: {STATUS[a.status] ?? a.status}
            </li>
          ))}
          {away.length > 12 && <li className="px-2 py-0.5 text-paper/60">and {away.length - 12} more</li>}
        </ul>
      )}
      {confirm && (
        <div className="rounded-2xl border-2 border-coral bg-coral/20 p-3">
          <p className="font-semibold">Warp the shared main clock {jumpText(left)}? Every screen in main moves forward.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={go} className="rounded-full border-2 border-coral bg-coral px-3 py-1 font-display font-semibold text-white">
              Yes, warp main
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-full border-2 border-paper/30 px-3 py-1 font-display font-semibold hover:border-paper">
              Never mind
            </button>
          </div>
        </div>
      )}
      <p className="text-xs text-paper/60">Keep a player tab of this account open: it flies the returns and hatches the eggs.</p>
    </div>
  );
}
