import { useState } from 'react';
import type { PigeonRow, PigeonSource } from '../../api/contract';
import { FEED_COST_SEEDS } from '../../api/contract';
import type { UpgradeKind } from '../../api/upgrades';
import { upgradeCopy } from '../../copy/templates';
import Icon, { type IconName } from '../../ui/Icon';
import Pigeon from '../../ui/Pigeon';
import { Button, Card, Chip, Meter, cx } from '../../ui/kit';
import { PERSONALITY, STATUS, skinOf } from '../../ui/meta';

export type CardStatus = keyof typeof STATUS;

const ORIGIN_ICON: Record<PigeonSource, IconName> = { starter: 'gift', egg: 'egg', wild: 'bread', stray: 'bread' };
const ORIGIN_TEXT: Record<PigeonSource, string> = { starter: 'starter', egg: 'hatched here', wild: 'wild', stray: 'stray' };

/** hunger: 0 = fed, 1 = starving (engine `hungry`). */
export function hungerText(h: number): string {
  if (h <= 0.15) return 'well fed';
  if (h < 0.5) return 'peckish';
  if (h < 0.9) return 'hungry';
  return 'starving';
}

export interface PigeonCardProps {
  pigeon: PigeonRow;
  status: CardStatus;
  hunger: number;
  jetlag: boolean;
  /** Delivered trips. */
  deliveries: number;
  busy: boolean;
  canFeed: boolean;
  onFeed: () => void;
  /** Resolves when the rename is saved. */
  onRename: (name: string) => Promise<void>;
  /** Upgrades of this pigeon. Default none. */
  upgrades?: readonly UpgradeKind[];
  /** A flight with the drone has departed: the badge shows the real name. */
  droneRevealed?: boolean;
  /** Open the upgrade sheet. */
  onUpgrades?: () => void;
}

export function PigeonCard({ pigeon, status, hunger, jetlag, deliveries, busy, canFeed, onFeed, onRename, upgrades = [], droneRevealed = false, onUpgrades }: PigeonCardProps) {
  const per = PERSONALITY[pigeon.personality];
  const st = STATUS[status];
  const away = status !== 'home';
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(pigeon.name);
  const mood = status === 'limping' ? 'hurt' : jetlag ? 'dizzy' : pigeon.personality === 'lazy' && !away ? 'sleepy' : 'happy';
  const stats: [string, string, string][] = [
    ['Speed', `${Math.round(pigeon.base_speed_kmh)}`, 'km/h'],
    ['Trips', `${deliveries}`, 'delivered'],
    ['Origin', '', ORIGIN_TEXT[pigeon.source]],
  ];
  return (
    <Card as="li" className="flex flex-col overflow-hidden">
      <div className={cx('relative grid h-36 place-items-center border-b-2 border-ink', away ? 'bg-sky-soft' : 'bg-sun-soft')}>
        <div className={cx(away ? 'opacity-40' : 'animate-bob')}>
          <Pigeon size={104} skin={skinOf(pigeon)} personality={pigeon.personality} mood={mood} />
        </div>
        <span className="absolute top-2 left-2">
          <Chip tone={st.tone}>
            <Icon name={st.icon} size={13} stroke={2.4} /> {st.label}
          </Chip>
        </span>
        <span className="absolute top-2 right-2">
          <Chip tone={per.tone} title={per.blurb}>
            <Icon name={per.icon} size={13} stroke={2.4} /> {per.label}
          </Chip>
        </span>
        {jetlag && (
          <span className="absolute bottom-2 left-2">
            <Chip tone="bubblegum">
              <Icon name="globe" size={13} stroke={2.4} /> jet-lagged
            </Chip>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          {renaming ? (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = name.trim();
                if (!n) return;
                void onRename(n).then(
                  () => setRenaming(false),
                  () => undefined,
                );
              }}
            >
              <input autoFocus value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 rounded-full border-2 border-ink bg-white px-3 py-1 font-display text-lg" aria-label="New name" />
              <Button type="submit" size="sm" tone="mint" disabled={busy}>
                Save name
              </Button>
            </form>
          ) : (
            <h3 className="flex items-center gap-2 text-2xl font-bold">
              {pigeon.name}
              <button
                type="button"
                className="text-ink-soft hover:text-ink"
                onClick={() => {
                  setName(pigeon.name);
                  setRenaming(true);
                }}
                aria-label={`Rename ${pigeon.name}`}
              >
                <Icon name="pen" size={16} />
              </button>
            </h3>
          )}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {stats.map(([k, v, u]) => (
            <div key={k} className="rounded-2xl border-2 border-ink/15 bg-paper py-1.5">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">{k}</dt>
              <dd className="flex h-[1.4em] items-center justify-center font-display text-lg leading-tight font-semibold">
                {k === 'Origin' ? <Icon name={ORIGIN_ICON[pigeon.source]} size={20} /> : v}
              </dd>
              <dd className="text-[10px] text-ink-soft">{u}</dd>
            </div>
          ))}
        </dl>
        <div>
          <div className="mb-1 flex justify-between text-xs font-bold">
            <span className="flex items-center gap-1">
              <Icon name="grain" size={14} /> Tummy
            </span>
            <span className={hunger >= 0.5 ? 'text-coral' : 'text-ink-soft'}>{hungerText(hunger)}</span>
          </div>
          <Meter value={1 - hunger} tone={hunger >= 0.5 ? 'coral' : 'mint'} label="Fullness" />
          {hunger >= 0.5 && <p className="mt-1 text-xs text-coral">Hungry pigeons fly slower. Fair enough.</p>}
        </div>
        {upgrades.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Upgrades">
            {upgrades.includes('battery_pack') && (
              <li>
                <Chip tone="mint" title={upgradeCopy.battery.description}>
                  <Icon name="battery" size={13} stroke={2.4} /> {upgradeCopy.battery.badge}
                </Chip>
              </li>
            )}
            {upgrades.includes('gov_drone') && (
              <li>
                {droneRevealed ? (
                  <Chip tone="ink" title={upgradeCopy.drone.description}>
                    <Icon name="drone" size={13} stroke={2.4} /> {upgradeCopy.drone.badge}
                  </Chip>
                ) : (
                  <Chip tone="lilac" title={upgradeCopy.drone.unknownTitle}>
                    <Icon name="box" size={13} stroke={2.4} /> {upgradeCopy.drone.unknownBadge}
                  </Chip>
                )}
              </li>
            )}
          </ul>
        )}
        <div className="mt-auto flex gap-2">
          <Button tone="sun" size="sm" onClick={onFeed} disabled={busy || !canFeed} className="flex-1">
            <span className="inline-flex items-center gap-0.5">
              Feed · {FEED_COST_SEEDS}
              <Icon name="grain" size={16} />
            </span>
          </Button>
          {onUpgrades && (
            // The tip is on a wrapper: a disabled Button has no pointer events, and the tip explains why it is disabled.
            <span className="flex flex-1" data-tip={status !== 'home' ? upgradeCopy.homeOnly : undefined}>
              <Button tone="paper" size="sm" onClick={onUpgrades} disabled={busy || status !== 'home'} className="flex-1">
                <Icon name="battery" size={16} /> {upgradeCopy.button}
              </Button>
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}
