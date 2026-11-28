import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { durText } from '../mock/clock';
import { ME, PIGEONS, USERS, kmTo } from '../mock/data';
import Icon from '../ui/Icon';
import { Avatar, Button, Card, Squiggle, cx } from '../ui/kit';

const MAX_GROUP = 3;

export default function NewLetter() {
  const navigate = useNavigate();
  const [picked, setPicked] = useState<string[]>([]);
  const free = PIGEONS.filter((p) => p.status === 'home').length;
  const friends = Object.values(USERS).filter((u) => u.id !== ME);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_GROUP ? [...p, id] : p));
  const short = picked.length > free;

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-6 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-3xl font-bold">New letter</h1>
        <Squiggle color="var(--color-sky-deep)" />
        <p className="mt-2 text-ink-soft">Pick up to {MAX_GROUP} friends. Everyone gets their own pigeon.</p>
      </div>

      <div className="relative">
        <input className="w-full rounded-full border-2 border-ink bg-white py-3 pr-4 pl-11 shadow-sticker-sm outline-none" placeholder="Find a friend" aria-label="Find a friend" />
        <Icon name="search" size={18} className="absolute top-1/2 left-4 -translate-y-1/2" />
      </div>

      <ul className="space-y-3">
        {friends.map((u) => {
          const on = picked.includes(u.id);
          const km = kmTo(u.id);
          return (
            <li key={u.id}>
              <button
                onClick={() => toggle(u.id)}
                aria-pressed={on}
                className={cx('flex w-full items-center gap-3 rounded-3xl border-2 border-ink p-3 text-left transition', on ? 'bg-sun-soft shadow-sticker' : 'bg-white shadow-sticker-sm hover:-translate-y-0.5')}
              >
                <Avatar tone={u.tone} size={48}>
                  {u.name[0]}
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-lg font-semibold">{u.name}</span>
                  <span className="block text-sm text-ink-soft">
                    {u.homeLabel} · {km.toLocaleString('en-GB')} km · ~{durText((km / 80) * 60)} one way
                  </span>
                </span>
                <span className={cx('grid size-8 place-items-center rounded-full border-2 border-ink', on ? 'bg-coral text-white' : 'bg-white')}>
                  <Icon name={on ? 'check' : 'plus'} size={16} stroke={2.6} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <Card tone={short ? 'coral' : 'mint'} className="sticky bottom-4 flex flex-wrap items-center gap-3 p-4">
        <div className="flex-1">
          <p className="font-display font-semibold">
            {picked.length === 0 ? 'Who’s it for?' : picked.length === 1 ? `A letter to ${USERS[picked[0]].name}` : `A group of ${picked.length + 1}`}
          </p>
          <p className="text-sm text-ink-soft">
            {short ? `You need ${picked.length} pigeons at home and only have ${free}. Try breadcrumbs?` : `One pigeon each · ${free} at home`}
          </p>
        </div>
        <Button tone="coral" disabled={picked.length === 0} onClick={() => navigate(picked.length > 1 ? '/chat/saturday' : `/chat/${picked[0]}`)}>
          <Icon name="pen" size={18} /> Write it
        </Button>
      </Card>
    </div>
  );
}
