import { useState } from 'react';
import { ContractError } from '../../api/contract';
import { UPGRADE_CATALOG, buyUpgrade, type UpgradeKind } from '../../api/upgrades';
import { upgradeCopy } from '../../copy/templates';
import Icon from '../../ui/Icon';
import { Button, Card, cx } from '../../ui/kit';

export interface UpgradeSheetProps {
  pigeonId: string;
  pigeonName: string;
  owned: readonly UpgradeKind[];
  droneRevealed: boolean;
  /** Seed balance. */
  balance: number;
  onClose: () => void;
  /** Called after a successful purchase. */
  onBought?: (kind: UpgradeKind) => void;
}

/** The upgrade shop for one pigeon. The drone is a mystery until its first flight (HANDOFF-U1 3.5.2). */
export default function UpgradeSheet({ pigeonId, pigeonName, owned, droneRevealed, balance, onClose, onBought }: UpgradeSheetProps) {
  const [busy, setBusy] = useState<UpgradeKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buy = async (kind: UpgradeKind) => {
    setBusy(kind);
    setError(null);
    try {
      await buyUpgrade(pigeonId, kind);
      onBought?.(kind);
    } catch (e) {
      setError(upgradeCopy.buyError(e instanceof ContractError ? e.code : ''));
    } finally {
      setBusy(null);
    }
  };

  const battery = UPGRADE_CATALOG.battery_pack;
  const drone = UPGRADE_CATALOG.gov_drone;
  const hasBattery = owned.includes('battery_pack');
  const hasDrone = owned.includes('gov_drone');

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 p-0 md:items-center md:p-6" onClick={onClose}>
      <div
        className="animate-float-up max-h-full w-full max-w-lg overflow-y-auto rounded-t-[2rem] border-2 border-ink bg-paper p-5 shadow-sticker-lg md:rounded-[2rem]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-title"
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-ink/30 md:hidden" />
        <h2 id="upgrade-title" className="text-2xl font-bold">
          {upgradeCopy.sheetTitle(pigeonName)}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">{upgradeCopy.sheetIntro}</p>
        <p className="mt-2 flex items-center gap-1 text-xs font-bold text-ink-soft">
          <Icon name="grain" size={14} /> {upgradeCopy.balance(balance)}
        </p>

        <ul className="mt-4 space-y-3">
          <li>
            <Card tone={hasBattery ? 'mint' : 'paper'} className="flex items-start gap-3 p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-full border-2 border-ink bg-sun-soft">
                <Icon name={battery.icon} size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold">{upgradeCopy.battery.name}</h3>
                <p className="text-sm text-ink-soft">{upgradeCopy.battery.description}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-0.5 font-display font-semibold">
                    {battery.price}
                    <Icon name="grain" size={16} />
                  </span>
                  {hasBattery ? (
                    <span className="inline-flex items-center gap-1 font-display font-semibold">
                      <Icon name="check" size={18} stroke={2.6} /> {upgradeCopy.owned}
                    </span>
                  ) : (
                    <Button size="sm" tone="coral" disabled={balance < battery.price || busy !== null} onClick={() => void buy('battery_pack')}>
                      {busy === 'battery_pack' ? upgradeCopy.buying : upgradeCopy.buy}
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          </li>

          <li>
            <Card tone={hasDrone ? (droneRevealed ? 'mint' : 'lilac') : 'ink'} className="flex items-start gap-3 p-4">
              <span className={cx('grid size-11 shrink-0 place-items-center rounded-full border-2 border-ink', hasDrone && droneRevealed ? 'bg-white' : 'bg-paper text-ink')}>
                <Icon name={!hasDrone ? 'lock' : droneRevealed ? drone.icon : 'box'} size={24} />
              </span>
              <div className="min-w-0 flex-1">
                {!hasDrone ? (
                  <>
                    <h3 className="font-display text-lg font-semibold tracking-widest" aria-label={upgradeCopy.drone.classifiedName}>
                      {upgradeCopy.drone.bars}
                    </h3>
                    <p className="font-display tracking-widest" aria-hidden="true">
                      {upgradeCopy.drone.bars} {upgradeCopy.drone.barsShort}
                    </p>
                    <p className="mt-1 text-sm italic">{upgradeCopy.drone.classifiedLine}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-display font-semibold" aria-hidden="true">
                        {upgradeCopy.drone.barsShort}
                        <Icon name="grain" size={16} />
                      </span>
                      <Button size="sm" tone="sun" disabled={balance < drone.price || busy !== null} onClick={() => void buy('gov_drone')}>
                        {busy === 'gov_drone' ? upgradeCopy.buying : upgradeCopy.drone.buyClassified}
                      </Button>
                    </div>
                    {balance < drone.price && <p className="mt-2 text-sm text-coral-soft">{upgradeCopy.drone.cannotAfford}</p>}
                  </>
                ) : droneRevealed ? (
                  <>
                    <h3 className="text-lg font-semibold">{upgradeCopy.drone.name}</h3>
                    <p className="text-sm text-ink-soft">{upgradeCopy.drone.description}</p>
                    <p className="mt-2 inline-flex items-center gap-1 font-display font-semibold">
                      <Icon name="check" size={18} stroke={2.6} /> {upgradeCopy.owned}
                    </p>
                  </>
                ) : (
                  <>
                    <h3 className="text-lg font-semibold">{upgradeCopy.drone.unknownBadge}</h3>
                    <p className="text-sm">{upgradeCopy.drone.unknownTitle}</p>
                    <p className="text-sm text-ink-soft">{upgradeCopy.drone.unknownNote}</p>
                    <p className="mt-2 inline-flex items-center gap-1 font-display font-semibold">
                      <Icon name="check" size={18} stroke={2.6} /> {upgradeCopy.owned}
                    </p>
                  </>
                )}
              </div>
            </Card>
          </li>
        </ul>

        {error && (
          <p role="alert" className="mt-3 rounded-2xl border-2 border-ink bg-coral-soft p-3 text-sm">
            {error}
          </p>
        )}
        <Button tone="paper" className="mt-4 w-full" onClick={onClose}>
          {upgradeCopy.close}
        </Button>
      </div>
    </div>
  );
}
