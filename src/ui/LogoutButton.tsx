import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isAnonymousSession, signOut } from '../api/auth';
import Icon from './Icon';
import Pigeon from './Pigeon';
import { Button, cx } from './kit';

/**
 * Log out of the player app. Opens a confirm dialog first.
 * An anonymous account has no password, so the dialog warns that a log out loses it for good.
 * After the sign-out the session gate shows the onboarding page (sign up or sign in).
 * The dialog renders in a portal on document.body: a transformed ancestor (for example the
 * animate-float-up clock popover) would otherwise become the containing block of `position: fixed`.
 */
export default function LogoutButton({ compact, className }: { compact?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openDialog = () => {
    setError(null);
    setOpen(true);
    isAnonymousSession()
      .then(setAnonymous)
      .catch(() => setAnonymous(false));
  };

  const close = () => {
    if (!busy) setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy]);

  const onLogout = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOut();
      // The session gate unmounts this component.
    } catch {
      setError('The loft door is stuck. Give it another push.');
      setBusy(false);
    }
  };

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={openDialog}
          aria-label="Log out"
          data-tip="Log out"
          className={cx('grid size-9 place-items-center rounded-full border-2 border-transparent hover:border-ink hover:bg-white', className)}
        >
          <Icon name="logout" size={20} />
        </button>
      ) : (
        <Button tone="paper" size="sm" onClick={openDialog} className={className}>
          <Icon name="logout" size={16} /> Log out
        </Button>
      )}

      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 md:items-center md:p-6" onClick={close}>
            <div
              className="animate-float-up w-full max-w-md rounded-t-[2rem] border-2 border-ink bg-paper p-5 shadow-sticker-lg md:rounded-[2rem]"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="logout-title"
            >
              <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-ink/30 md:hidden" />
              <div className="flex items-start gap-3">
                <div className="shrink-0 animate-bob">
                  <Pigeon size={64} skin="classic" personality="lazy" />
                </div>
                <div>
                  <h2 id="logout-title" className="text-2xl font-bold">
                    Fly the coop?
                  </h2>
                  <p className="text-ink-soft">Your pigeons will keep your perch warm until you come back.</p>
                </div>
              </div>
  
              {anonymous && (
                <p role="alert" className="mt-4 flex items-start gap-2 rounded-2xl border-2 border-ink bg-coral-soft px-4 py-2 text-sm font-bold">
                  <Icon name="warning" size={18} className="mt-0.5 shrink-0" />
                  Your loft has no password. If you log out, your pigeons can never find you again.
                </p>
              )}
  
              {error && (
                <p role="alert" className="mt-4 rounded-2xl border-2 border-ink bg-coral-soft px-4 py-2 text-sm font-bold">
                  {error}
                </p>
              )}
  
              <div className="mt-5 flex gap-3">
                <Button tone="paper" size="lg" className="flex-1" onClick={close} disabled={busy}>
                  Stay a while
                </Button>
                <Button tone="coral" size="lg" className="flex-1" onClick={() => void onLogout()} disabled={busy}>
                  {busy ? 'Flapping off...' : 'Log out'}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
