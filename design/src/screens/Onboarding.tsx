import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { PERSONALITY, type Personality, type Skin } from '../mock/data';
import { PLACES, type LngLat } from '../mock/geo';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import SkyMap from '../ui/SkyMap';
import { Button, Card, Chip, Cloud, cx } from '../ui/kit';

const RESULTS: { name: string; sub: string; at: LngLat }[] = [
  { name: 'Cambridge', sub: 'Cambridgeshire, England', at: PLACES.cambridge.at },
  { name: 'Cambridge', sub: 'Massachusetts, USA · about 5,300 km of jet lag', at: [-10.2, 51.2] },
  { name: 'Camborne', sub: 'Cornwall, England', at: [-5.3, 50.21] },
  { name: 'Edinburgh', sub: 'Scotland', at: PLACES.edinburgh.at },
];

const STARTERS: { name: string; personality: Personality; skin: Skin }[] = [
  { name: 'Gerald', personality: 'lazy', skin: 'classic' },
  { name: 'Beyoncé', personality: 'showoff', skin: 'golden' },
];

const STEPS = ['Name', 'Loft', 'Flock'];

export default function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('Camb');
  const [place, setPlace] = useState<number | null>(0);
  const [names, setNames] = useState(STARTERS.map((s) => s.name));
  const canNext = step === 0 ? name.trim().length >= 2 : step === 1 ? place !== null : true;

  return (
    <div className="relative min-h-full overflow-hidden bg-sky-soft lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:bg-paper">
      <div className="pointer-events-none absolute inset-0 lg:hidden" aria-hidden>
        <Cloud className="animate-drift absolute top-[6%] w-32" style={{ animationDuration: '80s' }} />
        <Cloud className="animate-drift absolute top-[55%] w-24 opacity-80" style={{ animationDuration: '100s', animationDelay: '-50s' }} />
      </div>

      {/* decorative panel (desktop) */}
      <div className="relative hidden overflow-hidden border-r-2 border-ink bg-sky-soft lg:flex lg:flex-col lg:items-center lg:justify-center lg:gap-6 lg:p-10" aria-hidden>
        <Cloud className="animate-drift absolute top-[6%] w-40" style={{ animationDuration: '80s' }} />
        <Cloud className="animate-drift absolute top-[48%] w-28 opacity-80" style={{ animationDuration: '100s', animationDelay: '-50s' }} />
        <Cloud className="animate-drift absolute top-[80%] w-36 opacity-90" style={{ animationDuration: '90s', animationDelay: '-20s' }} />
        <div className="relative animate-bob">
          <Pigeon size={260} skin="classic" personality="showoff" flying />
        </div>
        <div className="relative max-w-md text-center">
          <p className="font-display text-5xl leading-none font-bold">
            Crossed <span className="text-coral">Wings</span>
          </p>
          <p className="mt-3 text-lg text-ink-soft">Messages at the speed of a pigeon. They’ll turn up late, out of order, or not at all.</p>
        </div>
        <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border-2 border-ink shadow-sticker">
          <SkyMap compact crop clouds={false} pin={place !== null ? RESULTS[place].at : PLACES.cambridge.at} className="h-52" />
        </div>
      </div>

      <div className="relative mx-auto flex min-h-full w-full max-w-xl flex-col px-5 py-8 lg:max-w-lg lg:justify-center lg:px-10">
        <div className="mb-8 flex items-center justify-between lg:mb-10">
          <Link to="/" className="font-display text-xl font-bold lg:invisible">
            Crossed <span className="text-coral">Wings</span>
          </Link>
          <ol className="flex items-center gap-2" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s} className={cx('h-3 rounded-full border-2 border-ink transition-all', i === step ? 'w-10 bg-coral' : i < step ? 'w-3 bg-ink' : 'w-3 bg-white')} aria-current={i === step ? 'step' : undefined}>
                <span className="sr-only">{s}</span>
              </li>
            ))}
          </ol>
        </div>

        {step === 0 && (
          <section className="animate-float-up flex flex-1 flex-col gap-6 lg:flex-none">
            <div className="mx-auto animate-bob">
              <Pigeon size={150} skin="classic" personality="showoff" />
            </div>
            <div className="text-center">
              <h1 className="text-4xl font-bold">Hello! Coo are you?</h1>
              <p className="mt-2 text-ink-soft">Pick a name. It’s what your friends see when one of your pigeons turns up at their window.</p>
            </div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              maxLength={20}
              className="rounded-full border-2 border-ink bg-white px-5 py-3 text-center font-display text-2xl shadow-sticker outline-none focus:bg-sun-soft"
              aria-label="Your name"
            />
            <div className="flex flex-wrap justify-center gap-2">
              {['Cam', 'Breadcrumb Barry', 'Captain Coo'].map((s) => (
                <button key={s} onClick={() => setName(s)} className="rounded-full border-2 border-ink bg-white px-3 py-1 text-sm font-bold hover:bg-sun-soft">
                  {s}
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="animate-float-up flex flex-1 flex-col gap-4 lg:flex-none">
            <div>
              <h1 className="text-4xl font-bold">Where is your loft?</h1>
              <p className="mt-2 text-ink-soft">Your pigeons fly home here, and the distances are real.</p>
            </div>
            <div className="relative">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-full border-2 border-ink bg-white py-3 pr-4 pl-11 text-lg shadow-sticker outline-none"
                placeholder="Search for a town"
                aria-label="Search for a town"
              />
              <Icon name="search" size={20} className="absolute top-1/2 left-4 -translate-y-1/2" />
            </div>
            <ul className="overflow-hidden rounded-3xl border-2 border-ink bg-white shadow-sticker-sm">
              {RESULTS.map((r, i) => (
                <li key={i} className="border-b-2 border-ink/10 last:border-0">
                  <button onClick={() => setPlace(i)} className={cx('flex w-full items-center gap-3 px-4 py-2.5 text-left', place === i ? 'bg-sun-soft' : 'hover:bg-paper')}>
                    <Icon name={place === i ? 'pin' : 'home'} size={20} className={place === i ? 'text-coral' : 'text-ink-soft'} />
                    <span>
                      <span className="block font-display font-semibold">{r.name}</span>
                      <span className="block text-xs text-ink-soft">{r.sub}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Card className="overflow-hidden">
              <SkyMap compact pin={place !== null ? RESULTS[place].at : undefined} className="h-56" clouds={false} />
            </Card>
            <p className="text-center text-xs text-ink-soft">We keep the town and time zone, nothing more. Pigeons are discreet.</p>
          </section>
        )}

        {step === 2 && (
          <section className="flex flex-1 flex-col gap-5 lg:flex-none">
            <div className="animate-float-up">
              <h1 className="text-4xl font-bold">Meet your flock</h1>
              <p className="mt-2 text-ink-soft">Two pigeons to start you off. Enough to send a message, or chase one you regret.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {STARTERS.map((s, i) => {
                const per = PERSONALITY[s.personality];
                return (
                  <Card key={s.name} tone={per.tone} className="animate-pop p-4 text-center" as="article">
                    <div className="mx-auto w-fit animate-bob" style={{ animationDelay: `${i * 0.4}s` }}>
                      <Pigeon size={110} skin={s.skin} personality={s.personality} />
                    </div>
                    <input
                      value={names[i]}
                      onChange={(e) => setNames((n) => n.map((x, j) => (j === i ? e.target.value : x)))}
                      className="mt-2 w-full rounded-full border-2 border-ink bg-white px-3 py-1 text-center font-display text-xl font-semibold"
                      aria-label={`Name for pigeon ${i + 1}`}
                    />
                    <Chip tone="paper" className="mt-3">
                      <Icon name={per.icon} size={14} /> {per.label}
                    </Chip>
                    <p className="mt-2 text-sm text-ink-soft">{per.blurb}</p>
                  </Card>
                );
              })}
            </div>
          </section>
        )}

        <div className="mt-8 flex gap-3 lg:mt-10">
          {step > 0 && (
            <Button tone="paper" size="lg" onClick={() => setStep((s) => s - 1)}>
              ←
            </Button>
          )}
          <Button
            tone="coral"
            size="lg"
            className="flex-1"
            disabled={!canNext}
            onClick={() => (step < 2 ? setStep((s) => s + 1) : navigate('/inbox'))}
          >
            {step === 0 ? 'Next' : step === 1 ? 'That’s my loft' : (
              <>
                Let’s fly <Icon name="send" size={20} />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
