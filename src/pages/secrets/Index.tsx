import { Link } from 'react-router-dom';
import StaffFrame from '../../components/secrets/StaffFrame';
import Icon, { type IconName } from '../../ui/Icon';
import { Card } from '../../ui/kit';

const PAGES: readonly { to: string; label: string; note: string; icon: IconName }[] = [
  { to: '/secrets/director', label: 'Director', note: 'Clock, warp presets and all flights.', icon: 'film' },
  { to: '/secrets/kit', label: 'Component kit', note: 'Colours, type, icons and the pigeon sprite.', icon: 'palette' },
  { to: '/secrets/users', label: 'Demo users', note: 'Sign in as a demo account.', icon: 'users' },
];

/** Staff index. Nothing in the player app links here. */
export default function SecretsIndex() {
  return (
    <StaffFrame title="Secrets" note="Staff tools. Players never see these pages. Shh.">
      <ul className="space-y-3">
        {PAGES.map((p) => (
          <li key={p.to}>
            <Link to={p.to} className="block transition-transform hover:-translate-y-0.5">
              <Card tone="sun" className="flex items-center gap-3 p-4">
                <Icon name={p.icon} size={28} />
                <span>
                  <span className="block font-display text-lg font-semibold">{p.label}</span>
                  <span className="block text-sm text-ink-soft">{p.note}</span>
                </span>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
