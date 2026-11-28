import { Link } from 'react-router-dom';
import { MY_FLIGHTS } from '../mock/data';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { WarpControl, SkyClock } from '../ui/Shell';
import SkyMap from '../ui/SkyMap';
import { Chip, Cloud, Squiggle, TONE_SOFT, cx } from '../ui/kit';
import type { Tone } from '../mock/data';

const SCREENS: { to: string; title: string; icon: IconName; tone: Tone; blurb: string; tasks: string; tier: 'MVP' | 'Tier 1' }[] = [
  { to: '/onboarding', title: 'Onboarding', icon: 'sparkle', tone: 'sky', blurb: 'Name, home loft, meet the two starter pigeons.', tasks: '#1, #6', tier: 'MVP' },
  { to: '/inbox', title: 'Letters', icon: 'envelope', tone: 'sun', blurb: 'Pigeons in the air, conversations, stale typing.', tasks: '#4, #8', tier: 'MVP' },
  { to: '/chat/sam', title: '1:1 chat', icon: 'chat', tone: 'mint', blurb: 'The reply lands before the question. Heavy scrolls. Unsend.', tasks: '#4, #7, #9, #10', tier: 'MVP' },
  { to: '/chat/saturday', title: 'Group chat', icon: 'users', tone: 'bubblegum', blurb: 'Group receipts, rain-smudged ink, reply placeholders.', tasks: '#4, #15', tier: 'MVP' },
  { to: '/chat/mum', title: 'Lost and intercepted', icon: 'hawk', tone: 'coral', blurb: '“Your message to Mum was lost over Swindon.”', tasks: '#5, #9', tier: 'MVP' },
  { to: '/chat/jo', title: 'Jet lag', icon: 'globe', tone: 'lilac', blurb: 'Body-clock stamps. Tap for the real time.', tasks: '#17', tier: 'Tier 1' },
  { to: '/chat/alex', title: 'Mid-air gossip', icon: 'swap', tone: 'lilac', blurb: 'Scrolls swapped mid-air. Your own message came back.', tasks: '#16', tier: 'Tier 1' },
  { to: '/sky', title: 'The sky', icon: 'map', tone: 'sky', blurb: 'The live map, flight log and wind line.', tasks: '#3, #5', tier: 'MVP' },
  { to: '/sky?race=1&flight=f7', title: 'Interception race', icon: 'siren', tone: 'coral', blurb: 'Gerald chases Beyoncé. Caught mid-Greggs.', tasks: '#9', tier: 'MVP' },
  { to: '/loft', title: 'The loft', icon: 'home', tone: 'mint', blurb: 'Pigeon cards, hunger, breadcrumbs, eggs, seeds.', tasks: '#6, #18, #19', tier: 'MVP' },
  { to: '/track/f1', title: 'Parcel tracker', icon: 'box', tone: 'sun', blurb: 'The courier-style public page, with a QR code. Phone first.', tasks: '#14', tier: 'Tier 1' },
  { to: '/new', title: 'New letter', icon: 'pen', tone: 'sky', blurb: 'Pick your friends. One pigeon each.', tasks: '#4', tier: 'MVP' },
  { to: '/director', title: 'Director’s booth', icon: 'film', tone: 'ink', blurb: 'Clock worlds, warp speeds, the demo script.', tasks: '#3, #12c', tier: 'MVP' },
  { to: '/kit', title: 'Component kit', icon: 'palette', tone: 'paper', blurb: 'Colours, type, buttons, pigeons, receipts, toasts.', tasks: '#12', tier: 'MVP' },
];

export default function Gallery() {
  return (
    <div className="min-h-full">
      <header className="relative overflow-hidden border-b-2 border-ink bg-sky-soft">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <Cloud className="animate-drift absolute top-[10%] w-28" style={{ animationDuration: '70s' }} />
          <Cloud className="animate-drift absolute top-[60%] w-20 opacity-80" style={{ animationDuration: '90s', animationDelay: '-45s' }} />
        </div>
        <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-5 py-10 md:grid-cols-[1.1fr_1fr] md:py-14 xl:max-w-7xl xl:gap-14 xl:py-16">
          <div>
            <Chip tone="sun">UI playground · mock data only</Chip>
            <h1 className="mt-4 text-5xl leading-[0.95] font-bold md:text-7xl">
              Crossed <span className="text-coral">Wings</span>
            </h1>
            <Squiggle className="mt-2 !w-48" />
            <p className="mt-4 max-w-md text-lg">
              Messages at the speed of a pigeon. They arrive out of order, and sometimes not at all.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link to="/onboarding" className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-coral px-6 py-3 font-display text-lg font-semibold text-white shadow-sticker transition hover:-translate-y-0.5">
                Start from the top <Icon name="send" size={20} />
              </Link>
              <Link to="/sky" className="rounded-full border-2 border-ink bg-white px-6 py-3 font-display text-lg font-semibold shadow-sticker transition hover:-translate-y-0.5">
                Open the sky
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
              <SkyClock />
              <WarpControl />
            </div>
          </div>
          <div className="relative">
            <div className="overflow-hidden rounded-[2rem] border-2 border-ink shadow-sticker-lg">
              <SkyMap flights={MY_FLIGHTS} crop className="h-[380px] md:h-[440px] xl:h-[520px]" clouds={false} />
            </div>
            <div className="absolute -bottom-6 -left-6 hidden rotate-[-8deg] md:block">
              <Pigeon size={110} skin="golden" personality="showoff" flying />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10 xl:max-w-7xl">
        <h2 className="text-3xl font-bold">Screens</h2>
        <p className="mt-1 text-ink-soft">Pick a card to poke at a screen. Everything is fake data. Task numbers match docs/TRACKER.md.</p>
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SCREENS.map((s) => (
            <li key={s.to}>
              <Link
                to={s.to}
                className={cx(
                  'group flex h-full flex-col gap-2 rounded-3xl border-2 border-ink p-5 shadow-sticker transition hover:-translate-y-1 hover:shadow-sticker-lg',
                  s.tone === 'ink' ? 'bg-ink text-paper' : TONE_SOFT[s.tone],
                )}
              >
                <div className="flex items-start justify-between">
                  <span className="grid size-14 place-items-center rounded-2xl border-2 border-current bg-white/40 transition-transform group-hover:scale-110 group-hover:rotate-[-6deg]">
                    <Icon name={s.icon} size={30} />
                  </span>
                  <span className="flex gap-1">
                    <Chip tone={s.tier === 'MVP' ? 'paper' : 'sun'}>{s.tier}</Chip>
                  </span>
                </div>
                <h3 className="text-xl font-semibold">{s.title}</h3>
                <p className={cx('text-sm', s.tone === 'ink' ? 'text-paper/75' : 'text-ink-soft')}>{s.blurb}</p>
                <p className={cx('mt-auto pt-2 font-mono text-xs', s.tone === 'ink' ? 'text-paper/60' : 'text-ink-soft')}>
                  {s.to} · tasks {s.tasks}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
