import { useState } from 'react';
import { BREADCRUMB_COST, EGG, FEED_COST, LEDGER, ME, PERSONALITY, PIGEONS, SEEDS, STATUS, USERS, type Pigeon as PigeonT } from '../mock/data';
import { breadcrumbsToast, eggLine, fedToast, loftSub, loftTitle } from '../copy/templates';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { useToast } from '../ui/Shell';
import { Button, Card, Chip, Meter, SectionTitle, Squiggle, cx } from '../ui/kit';

const ORIGIN_ICON: Record<PigeonT['source'], IconName> = { starter: 'gift', egg: 'egg', wild: 'bread' };

function hungerText(h: number) {
  if (h <= 0.15) return 'well fed';
  if (h < 0.5) return 'peckish';
  if (h < 0.9) return 'hungry';
  return 'starving';
}

function PigeonCard({ p, onFeed }: { p: PigeonT; onFeed: () => void }) {
  const per = PERSONALITY[p.personality];
  const st = STATUS[p.status];
  const away = p.status !== 'home';
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.name);
  return (
    <Card as="li" className="flex flex-col overflow-hidden">
      <div className={cx('relative grid h-36 place-items-center border-b-2 border-ink', away ? 'bg-sky-soft' : 'bg-sun-soft')}>
        <div className={cx(away ? 'opacity-40' : 'animate-bob')}>
          <Pigeon size={104} skin={p.skin} personality={p.personality} mood={p.status === 'limping' ? 'hurt' : p.jetlag ? 'dizzy' : p.personality === 'lazy' && !away ? 'sleepy' : 'happy'} />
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
        {p.jetlag && (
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
                setRenaming(false);
              }}
            >
              <input autoFocus value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 rounded-full border-2 border-ink bg-white px-3 py-1 font-display text-lg" aria-label="New name" />
              <Button type="submit" size="sm" tone="mint">
                Save
              </Button>
            </form>
          ) : (
            <h3 className="flex items-center gap-2 text-2xl font-bold">
              {name}
              <button className="text-ink-soft hover:text-ink" onClick={() => setRenaming(true)} aria-label={`Rename ${name}`}>
                <Icon name="pen" size={16} />
              </button>
            </h3>
          )}
          <p className="text-sm text-ink-soft">{p.note}</p>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {(
            [
              ['Speed', `${p.speedKmh}`, 'km/h'],
              ['Trips', `${p.deliveries}`, 'delivered'],
              ['Origin', ORIGIN_ICON[p.source], p.source],
            ] as const
          ).map(([k, v, u]) => (
            <div key={k} className="rounded-2xl border-2 border-ink/15 bg-paper py-1.5">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">{k}</dt>
              <dd className="flex h-[1.4em] items-center justify-center font-display text-lg leading-tight font-semibold">
                {k === 'Origin' ? <Icon name={v as IconName} size={20} /> : v}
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
            <span className={p.hunger >= 0.5 ? 'text-coral' : 'text-ink-soft'}>{hungerText(p.hunger)}</span>
          </div>
          <Meter value={1 - p.hunger} tone={p.hunger >= 0.5 ? 'coral' : 'mint'} label="Fullness" />
          {p.hunger >= 0.5 && <p className="mt-1 text-xs text-coral">Hungry pigeons fly slower. Fair enough.</p>}
        </div>
        <div className="mt-auto flex gap-2">
          <Button tone="sun" size="sm" onClick={onFeed} className="flex-1">
            Feed · {FEED_COST} <Icon name="grain" size={16} />
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function Loft() {
  const push = useToast();
  const home = PIGEONS.filter((p) => p.status === 'home').length;
  const sub = loftSub(USERS[ME].homeLabel, PIGEONS.length, home);
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 xl:max-w-[1500px] xl:px-10">
      <header className="mb-8 flex flex-wrap items-end gap-6">
        <div className="flex-1">
          <h1 className="text-3xl font-bold md:text-4xl">{loftTitle(USERS[ME].name)}</h1>
          <Squiggle color="var(--color-mint)" />
          <p className="mt-2 text-ink-soft">
            {sub.lead}
            <b className="text-ink">{sub.home}</b>. {sub.tail}
          </p>
        </div>
        <Card tone="sun" className="flex items-center gap-3 px-4 py-3 xl:hidden">
          <Icon name="grain" size={32} />
          <div>
            <p className="font-display text-2xl leading-none font-bold">{SEEDS}</p>
            <p className="text-xs font-bold text-ink-soft">seeds in the jar</p>
          </div>
        </Card>
      </header>

      <div className="space-y-10 xl:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start xl:gap-8 xl:space-y-0">
        <section>
          <SectionTitle>The flock</SectionTitle>
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PIGEONS.map((p) => (
              <PigeonCard
                key={p.id}
                p={p}
                onFeed={() => push({ icon: <Icon name="grain" size={26} />, ...fedToast(p.name, FEED_COST), tone: 'sun' })}
              />
            ))}
          </ul>
        </section>

        <div className="space-y-10 xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:space-y-6 xl:overflow-y-auto xl:p-1">
          <Card tone="sun" className="hidden items-center gap-4 px-5 py-4 xl:flex">
            <Icon name="grain" size={40} />
            <div>
              <p className="font-display text-4xl leading-none font-bold">{SEEDS}</p>
              <p className="text-sm font-bold text-ink-soft">seeds in the jar</p>
            </div>
          </Card>

          <section>
            <SectionTitle>Get more pigeons</SectionTitle>
            <div className="grid gap-5 md:grid-cols-3 xl:grid-cols-1 xl:gap-4">
              <Card tone="bubblegum" className="flex flex-col gap-3 p-5 xl:p-4">
                <Icon name="bread" size={44} stroke={1.8} />
                <h3 className="text-xl font-semibold">Scatter breadcrumbs</h3>
                <p className="text-sm text-ink-soft">Leave some crumbs out. A wild pigeon might turn up in a few hours, with opinions.</p>
                <Button
                  tone="coral"
                  className="mt-auto"
                  onClick={() => push({ icon: <Icon name="bread" size={26} />, ...breadcrumbsToast(), tone: 'lilac' })}
                >
                  Scatter · {BREADCRUMB_COST} <Icon name="grain" size={16} />
                </Button>
              </Card>
              <Card tone="sun" className="flex flex-col gap-3 p-5 xl:p-4">
                <div className="animate-wiggle w-fit">
                  <Icon name="egg" size={44} stroke={1.8} />
                </div>
                <h3 className="text-xl font-semibold">An egg!</h3>
                <p className="text-sm text-ink-soft">
                  Hatching in <b className="text-ink">{EGG.hatchIn}</b>. {eggLine(EGG.parent, EGG.milestone * 5)}
                </p>
                <Meter value={EGG.progress} tone="sun" label="Hatch progress" className="mt-auto" />
              </Card>
              <Card tone="lilac" className="flex flex-col gap-3 p-5 xl:p-4">
                <div className="flex items-center gap-2">
                  <Icon name="bread" size={40} />
                  <Icon name="question" size={32} />
                </div>
                <h3 className="text-xl font-semibold">Wild pigeons may show up</h3>
                <p className="text-sm text-ink-soft">You put crumbs out. Whoever comes, you’ll meet them when they land.</p>
                <Chip tone="paper" className="mt-auto w-fit">
                  <Icon name="bread" size={13} stroke={2.4} /> Breadcrumbs out
                </Chip>
              </Card>
            </div>
          </section>

          <section className="max-w-xl xl:max-w-none">
            <SectionTitle>Seed jar</SectionTitle>
            <Card className="divide-y-2 divide-ink/10">
              {LEDGER.map((l, i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span>{l.what}</span>
                  <span className={cx('shrink-0 font-display font-semibold tabular-nums', l.amount > 0 ? 'text-mint' : 'text-coral')}>
                    {l.amount > 0 ? '+' : ''}
                    {l.amount} <Icon name="grain" size={14} className="align-[-2px]" />
                  </span>
                </div>
              ))}
            </Card>
            <p className="mt-2 text-xs text-ink-soft">Pigeons earn seeds when they get home. Longer trips pay more.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
