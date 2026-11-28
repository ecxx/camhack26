import { useEffect, useState, useSyncExternalStore } from 'react';
import { getClock, now, subscribeClock } from './clock';

/** Virtual now, re-rendered every `intervalMs` real ms. For per-frame work use now() in rAF instead. */
export function useNow(intervalMs = 250): number {
  const [t, setT] = useState(() => now());
  useEffect(() => {
    const id = setInterval(() => setT(now()), intervalMs);
    const unsub = subscribeClock(() => setT(now()));
    return () => {
      clearInterval(id);
      unsub();
    };
  }, [intervalMs]);
  return t;
}

/** Current clock parameters (mult etc.); re-renders when the clock row changes. */
export function useClock() {
  return useSyncExternalStore(subscribeClock, getClock);
}
