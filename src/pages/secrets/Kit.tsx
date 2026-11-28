import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ALL_PERSONALITIES, type Personality } from '../../engine';
import { PERSONALITY, STATUS, SKINS as SKIN_LIST, FLIGHT_COLOR, FLIGHT_LABEL, type Skin } from '../../ui/meta';
import { eggHatchedToast, letterLandedToast, lostCard, lureLostToast, pigeonHomeToast, wildArrivedToast } from '../../copy/templates';
import { EGG_HATCH_MS, type EggRow, type FlightRec, type PigeonRow } from '../../api/contract';
import type { Flight } from '../../engine';
import { useNow } from '../../clock';
import { EggCard } from '../../components/loft/EggCard';
import { LureCard } from '../../components/loft/LureCard';
import Icon, { type IconName } from '../../ui/Icon';
import Pigeon from '../../ui/Pigeon';
import { useToast } from '../../ui/Shell';
import { Avatar, Button, Card, Chip, Meter, SectionTitle, SeedPill, Squiggle, TONE_BG } from '../../ui/kit';

const SWATCHES: [string, string, string][] = [
  ['paper', '#fff8ec', 'Background. Warm, like a letter.'],
  ['ink', '#2d2552', 'Text, outlines, shadows, icons.'],
  ['sun', '#ffd23f', 'Primary highlight. Seeds, selection.'],
  ['coral', '#ff6b5e', 'Send, urgent, hawks.'],
  ['sky', '#8fd0fb', 'My messages. Things in flight.'],
  ['mint', '#5fd3a0', 'Home, seen, success.'],
  ['lilac', '#a98bff', 'Desync, swaps, mischief.'],
  ['bubblegum', '#ff92c2', 'Incoming, wild, jet lag.'],
];

const SKINS: readonly Skin[] = SKIN_LIST;

/** Every name in ui/Icon.tsx. Keep in step with PATHS there. */
const ICONS: IconName[] = [
  'send', 'pen', 'search', 'siren', 'replay', 'eye', 'plus', 'check', 'checks', 'close',
  'envelope', 'map', 'home', 'palette', 'chat', 'film',
  'bird', 'hourglass', 'hawk', 'target', 'swap', 'window', 'return', 'bread', 'bandage', 'users', 'globe', 'clock', 'question', 'warning',
  'wind', 'drop', 'rain', 'pastry', 'turbine', 'building', 'mountain', 'anchor', 'zzz', 'wave', 'pin', 'flag',
  'feather', 'box', 'weight', 'grain', 'egg', 'gift',
  'moon', 'sunglasses', 'heart', 'spiral',
  'lock', 'flask', 'sparkle',
];

const RECEIPTS: { icon: IconName; text: string; note?: string; cls: string }[] = [
  { icon: 'bird', text: 'in flight', cls: 'text-sky-deep' },
  { icon: 'hourglass', text: 'no news yet', note: 'the pigeon is still out there', cls: 'text-ink-soft' },
  { icon: 'check', text: 'delivered, not read', cls: 'text-ink-soft' },
  { icon: 'checks', text: 'Seen', note: 'read at 11:02, you found out at 13:40', cls: 'text-mint' },
  { icon: 'hawk', text: 'lost', note: 'the pigeon is limping home', cls: 'text-coral' },
  { icon: 'target', text: 'intercepted', cls: 'text-lilac' },
];

// Fake rows for the loft card previews. Nothing here touches the database.
const FAKE_PARENT = { id: 'fake-parent', name: 'Gordon', personality: 'loyal' } as PigeonRow;
const fakeEgg = (id: string, laidAt: number): EggRow => ({
  id,
  owner_id: 'fake-owner',
  parent_pigeon_id: FAKE_PARENT.id,
  milestone: 1,
  laid_at: laidAt,
  hatch_at: laidAt + EGG_HATCH_MS,
});
const fakeLure = (id: string, placedAt: number, arrivesAt: number, outcome: Flight['outcome']) => ({
  lure: { id, user_id: 'fake-owner', placed_at: placedAt, flight_id: id },
  flight: { flight: { id, kind: 'wild', departsAt: placedAt, arrivesAt, outcome } as Flight } as FlightRec,
});

/** Egg and lure cards of /loft, with fake rows. Laid or placed relative to the time the page opened. */
function LoftCards() {
  const t = useNow(1000);
  const [t0] = useState(t);
  const H = 3_600_000;
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      <li className="list-none">
        <EggCard egg={fakeEgg('fake-egg-1', t0 - 1.5 * H)} parent={FAKE_PARENT} deliveries={5} nowMs={t} />
      </li>
      <li className="list-none">
        <EggCard egg={fakeEgg('fake-egg-2', t0 - EGG_HATCH_MS)} parent={FAKE_PARENT} deliveries={10} nowMs={t} />
      </li>
      <li className="list-none">
        <EggCard egg={fakeEgg('fake-egg-3', t0 - 0.5 * H)} parent={undefined} deliveries={5} nowMs={t} />
      </li>
      <LureCard view={fakeLure('fake-lure-1', t0 - 0.3 * H, t0 + 2 * H, 'delivered')} nowMs={t} />
      <LureCard view={fakeLure('fake-lure-2', t0 - 3 * H, t0 - H, 'lost')} nowMs={t} />
    </ul>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <SectionTitle>{title}</SectionTitle>
      {children}
    </section>
  );
}

export default function SecretsKit() {
  const push = useToast();
  return (
    <div className="mx-auto max-w-5xl space-y-12 px-4 py-6 md:px-8">
      <Link to="/secrets" className="text-sm font-bold underline">
        Secrets
      </Link>
      <header>
        <h1 className="text-3xl font-bold md:text-4xl">Component kit</h1>
        <Squiggle color="var(--color-sun)" />
        <p className="mt-2 max-w-2xl text-ink-soft">
          Chunky ink outlines, sticker shadows, warm paper and a few sweets. Everything clickable looks peelable. Icons are ink line drawings, never emoji.
        </p>
      </header>

      <Block title="Colour">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SWATCHES.map(([name, hex, use]) => (
            <Card key={name} className="overflow-hidden">
              <div className="h-16 border-b-2 border-ink" style={{ background: hex }} />
              <div className="p-3">
                <p className="font-display font-semibold">{name}</p>
                <p className="font-mono text-xs text-ink-soft">{hex}</p>
                <p className="mt-1 text-xs text-ink-soft">{use}</p>
              </div>
            </Card>
          ))}
        </div>
      </Block>

      <Block title="Type">
        <Card className="space-y-2 p-5">
          <p className="font-display text-5xl font-bold">Fredoka for headings</p>
          <p className="font-display text-2xl font-semibold">Round, friendly, a bit bouncy.</p>
          <p className="text-lg">Nunito for body text. Still readable in a small chat bubble or a long flight log.</p>
          <p className="text-sm text-ink-soft">Secondary text uses ink-soft. Numbers use tabular figures: 14:02 · 560 km · 3h 05m.</p>
        </Card>
      </Block>

      <Block title="Icons">
        <Card className="p-5">
          <p className="mb-4 text-sm text-ink-soft">24 × 24 grid, 2 px round stroke, no fill. They pick up the colour of the text next to them.</p>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {ICONS.map((n) => (
              <li key={n} className="flex flex-col items-center gap-1.5 rounded-2xl border-2 border-ink/10 bg-paper px-1 py-3">
                <Icon name={n} size={26} />
                <span className="font-mono text-[10px] text-ink-soft">{n}</span>
              </li>
            ))}
          </ul>
        </Card>
      </Block>

      <Block title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button tone="coral" size="lg">
            <Icon name="send" size={20} /> Send by pigeon
          </Button>
          <Button tone="sun">
            Feed · 2 <Icon name="grain" size={16} />
          </Button>
          <Button tone="mint">
            <Icon name="check" size={18} /> Save
          </Button>
          <Button tone="sky" size="sm">
            <Icon name="box" size={16} /> Tracker
          </Button>
          <Button tone="lilac" size="sm">
            <Icon name="swap" size={16} /> Swapped
          </Button>
          <Button tone="coral" size="sm">
            <Icon name="siren" size={16} /> Unsend
          </Button>
          <Button tone="paper" size="sm">
            Cancel
          </Button>
          <Button tone="coral" disabled>
            Disabled
          </Button>
          <SeedPill seeds={34} />
        </div>
      </Block>

      <Block title="The mascot">
        <Card className="p-5">
          <div className="flex flex-wrap items-end gap-4">
            {SKINS.map((s, i) => (
              <div key={s} className="text-center">
                <Pigeon size={80} skin={s} personality={ALL_PERSONALITIES[i % ALL_PERSONALITIES.length]} flying={i === 3} />
                <p className="text-xs font-bold text-ink-soft">{s}</p>
                <p className="text-[10px] text-ink-soft">{PERSONALITY[ALL_PERSONALITIES[i % ALL_PERSONALITIES.length]].label}</p>
              </div>
            ))}
            <div className="text-center">
              <Pigeon size={80} skin="mint" mood="hurt" />
              <p className="text-xs font-bold text-ink-soft">hurt</p>
            </div>
            <div className="text-center">
              <Pigeon size={80} skin="sunset" mood="sleepy" />
              <p className="text-xs font-bold text-ink-soft">sleepy</p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(PERSONALITY) as Personality[]).map((k) => (
              <div key={k} className="flex items-start gap-3 rounded-2xl border-2 border-ink/15 p-3">
                <Pigeon size={56} skin="classic" personality={k} />
                <div className="min-w-0">
                  <Chip tone={PERSONALITY[k].tone}>
                    <Icon name={PERSONALITY[k].icon} size={14} /> {PERSONALITY[k].label}
                  </Chip>
                  <p className="mt-2 text-sm text-ink-soft">{PERSONALITY[k].blurb}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </Block>

      <Block title="Status and flight kinds">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {Object.values(STATUS).map((s) => (
              <Chip key={s.label} tone={s.tone}>
                <Icon name={s.icon} size={14} /> {s.label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(FLIGHT_COLOR) as (keyof typeof FLIGHT_COLOR)[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-white px-3 py-1 text-sm font-bold">
                <svg width="36" height="8" aria-hidden>
                  <path d="M2 4 H34" stroke={FLIGHT_COLOR[k]} strokeWidth="4" strokeLinecap="round" strokeDasharray="1 6" />
                </svg>
                {FLIGHT_LABEL[k]}
              </span>
            ))}
          </div>
        </div>
      </Block>

      <Block title="Receipts (they also travel by pigeon)">
        <Card className="grid gap-2 p-5 text-sm font-bold sm:grid-cols-2">
          {RECEIPTS.map((r) => (
            <p key={r.text} className={`flex items-center gap-1.5 ${r.cls}`}>
              <Icon name={r.icon} size={16} /> {r.text}
              {r.note && <span className="font-normal italic text-ink-soft">· {r.note}</span>}
            </p>
          ))}
        </Card>
      </Block>

      <Block title="Meters, avatars, stickers">
        <Card className="space-y-5 p-5">
          <Meter value={0.36} tone="sky" rider={<Pigeon size={28} skin="golden" personality="showoff" flying />} className="mx-3" />
          <Meter value={0.8} tone="mint" />
          <Meter value={0.2} tone="coral" />
          <div className="flex flex-wrap items-center gap-3">
            {(['sun', 'sky', 'mint', 'lilac', 'bubblegum'] as const).map((t, i) => (
              <Avatar key={t} tone={t}>
                {['C', 'S', 'A', 'J', 'M'][i]}
              </Avatar>
            ))}
            <Avatar tone="sun">
              <Icon name="users" size={20} />
            </Avatar>
            <span className="inline-flex rotate-[2deg] items-center gap-1 rounded-full border-2 border-ink bg-lilac px-2 py-0.5 font-display text-xs font-bold text-white shadow-sticker-sm">
              <Icon name="swap" size={13} stroke={2.4} /> swapped scroll
            </span>
            <span className="smudge font-semibold">Brighton ███████</span>
          </div>
        </Card>
      </Block>

      <Block title="Toasts">
        <div className="flex flex-wrap gap-3">
          <Button tone="mint" size="sm" onClick={() => push({ icon: <Pigeon size={34} skin="lavender" personality="chaotic" />, ...pigeonHomeToast('Kevin', 'Alex', true, '3 hours ago'), tone: 'mint' })}>
            Pigeon home
          </Button>
          <Button tone="sky" size="sm" onClick={() => push({ icon: <Icon name="envelope" size={26} />, ...letterLandedToast('Sam', '5 hours ago'), tone: 'sky' })}>
            New letter
          </Button>
          <Button tone="coral" size="sm" onClick={() => push({ icon: <Icon name="hawk" size={26} />, title: lostCard('Mum', 'Swindon', 'Dave').text, body: lostCard('Mum', 'Swindon', 'Dave').sub, tone: 'coral' })}>
            Lost
          </Button>
          <Button tone="sun" size="sm" onClick={() => push({ icon: <Icon name="egg" size={26} />, ...eggHatchedToast('Dave', 'Loyal'), tone: 'sun' })}>
            Egg
          </Button>
          <Button tone="lilac" size="sm" onClick={() => push({ icon: <Icon name="bread" size={26} />, ...wildArrivedToast('Norman'), tone: 'lilac' })}>
            Wild pigeon
          </Button>
          <Button tone="coral" size="sm" onClick={() => push({ icon: <Icon name="hawk" size={26} />, ...lureLostToast(), tone: 'coral' })}>
            Lure lost
          </Button>
        </div>
      </Block>

      <Block title="Loft: eggs and breadcrumbs (fake data)">
        <LoftCards />
      </Block>

      <Block title="Tone tokens">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TONE_BG) as (keyof typeof TONE_BG)[]).map((t) => (
            <span key={t} className={`rounded-full border-2 border-ink px-3 py-1 text-sm font-bold ${TONE_BG[t]}`}>
              {t}
            </span>
          ))}
        </div>
      </Block>
    </div>
  );
}
