import { useEffect, useState } from 'react';
import { clockJumpMs, getClock, now, realNow, subscribeClock, type ClockState } from '../clock';
import { buildDemoWorld, type DemoWorld } from './demoFlights';

/** A clock change that moves virtual time by more than this builds the demo world again. */
export const DEMO_REBUILD_JUMP_MS = 60_000;

/**
 * The demo world, built around the current virtual time. A speed change keeps the departures fixed,
 * so a race can play at 3600x. A jump of the clock (the first server sync, a Reset) builds it again.
 * Without this, a world that is days ahead of real time showed only ended flights (bug N1).
 */
export function useDemoWorld(): DemoWorld {
  const [state, setState] = useState<{ clock: ClockState; demo: DemoWorld }>(() => ({ clock: getClock(), demo: buildDemoWorld(now()) }));
  useEffect(() => {
    const check = () =>
      setState((prev) => {
        const clock = getClock();
        if (clock === prev.clock) return prev;
        if (Math.abs(clockJumpMs(prev.clock, clock, realNow())) <= DEMO_REBUILD_JUMP_MS) return { ...prev, clock };
        return { clock, demo: buildDemoWorld(now()) };
      });
    // The clock can sync between the first render and this effect.
    check();
    return subscribeClock(check);
  }, []);
  return state.demo;
}
