import { useState, type ReactNode } from 'react';
import { useSession } from '../api/auth';
import Onboarding from '../pages/Onboarding';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { Button, Card } from '../ui/kit';

/**
 * Shows the onboarding page until the signed-in user has a profile, else the children.
 * Offline (no Supabase env vars): shows the children.
 */
export default function SessionGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const offline = session.error?.code === 'offline';

  // signUpAnonymous signs in first, and the auth change starts a profile load (loading = true).
  // Keep the onboarding form mounted during that load: the form state and the pending submit stay.
  // (React pattern: adjust state during render from the previous render.)
  const [onboarding, setOnboarding] = useState(false);
  const wantsOnboarding = !offline && !session.loading && !session.profile && !session.error;
  if (wantsOnboarding && !onboarding) setOnboarding(true);
  if (session.profile && onboarding) setOnboarding(false);
  const showOnboarding = !offline && !session.profile && !session.error && (wantsOnboarding || onboarding);

  let body: ReactNode;
  if (offline || session.profile) body = children;
  else if (showOnboarding) body = <Onboarding />;
  else if (session.loading) {
    body = (
      <div className="grid min-h-full place-items-center bg-paper p-6">
        <div className="text-center">
          <div className="mx-auto w-fit animate-bob">
            <Pigeon size={90} flying />
          </div>
          <p className="mt-2 font-display text-xl font-semibold">Fetching your loft...</p>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="grid min-h-full place-items-center bg-paper p-6">
        <Card className="max-w-sm space-y-3 p-6 text-center">
          <Icon name="warning" size={36} className="mx-auto" />
          <p className="font-display text-xl font-semibold">Your loft door is stuck. The profile did not load.</p>
          <Button tone="sun" onClick={() => location.reload()}>
            Reload the loft
          </Button>
        </Card>
      </div>
    );
  }

  return <>{body}</>;
}
