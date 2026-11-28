import { useState, type ReactNode } from 'react';
import { useSession } from '../api/auth';
import Onboarding from '../pages/Onboarding';
import DevUserSwitch from './DevUserSwitch';

/**
 * Shows the onboarding page until the signed-in user has a profile, else the children.
 * Offline (no Supabase env vars): shows the children, so the local demo pages still work.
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
  else if (session.loading) body = <p className="p-6 text-sm text-slate-500">Loading...</p>;
  else {
    body = (
      <div className="space-y-2 p-6 text-sm">
        <p className="text-red-700">Could not load your profile.</p>
        <button className="rounded border px-3 py-1" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }

  return (
    <>
      {body}
      {!offline && <DevUserSwitch />}
    </>
  );
}
