// Debounced "is this username free?" check for the name step of the sign-up (task 1b). Pure: no React, so the
// unit tests drive it with fake timers.

/**
 * - 'idle': the name is empty or breaks the name rules. No request.
 * - 'checking': waiting for the debounce or for the answer.
 * - 'free' / 'taken': the answer for the current name.
 * - 'unknown': the check failed (offline, RPC error). The UI allows "Onwards": the last step still catches a taken name.
 */
export type UsernameCheckState = 'idle' | 'checking' | 'free' | 'taken' | 'unknown';

export const USERNAME_CHECK_DELAY_MS = 400;

/** True when the name step can go on. */
export const canLeaveNameStep = (state: UsernameCheckState): boolean => state === 'free' || state === 'unknown';

export interface UsernameChecker {
  /** Call on each change of the name. `valid` is the local result of the name rules. */
  update(name: string, valid: boolean): void;
  /** Stop the timer and ignore the answers that are still open. */
  dispose(): void;
}

/**
 * Waits `delayMs` after the last update, then calls `check`. Only the answer of the newest request changes the state:
 * an older answer that arrives late is ignored.
 */
export function createUsernameChecker(
  check: (name: string) => Promise<boolean>,
  onState: (state: UsernameCheckState) => void,
  delayMs: number = USERNAME_CHECK_DELAY_MS,
): UsernameChecker {
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  return {
    update(name, valid) {
      clear();
      const mine = ++seq;
      const trimmed = name.trim();
      if (!valid || !trimmed) {
        onState('idle');
        return;
      }
      onState('checking');
      timer = setTimeout(() => {
        timer = null;
        check(trimmed).then(
          (free) => {
            if (mine === seq) onState(free ? 'free' : 'taken');
          },
          () => {
            if (mine === seq) onState('unknown');
          },
        );
      }, delayMs);
    },
    dispose() {
      clear();
      seq++;
    },
  };
}
