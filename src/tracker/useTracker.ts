import { useEffect, useState } from 'react';
import { getTracker, ContractError, type TrackerPayload } from '../api/contract';
import { applyClockRow } from '../clock';
import { clockWorld } from '../clock';

export const TRACKER_POLL_MS = 7000;

export type TrackerState =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'not_found' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: TrackerPayload };

/**
 * Poll get_tracker. The page works without sign-in. startClockSync (main.tsx) already measures the
 * skew and reads the clock row for anon users (migration 0005), so the payload clock row is only a
 * fallback that applies the same values for world 'main'. A rehearsal world keeps its own clock.
 */
export function useTracker(flightId: string | undefined): TrackerState {
  const [state, setState] = useState<TrackerState>({ status: 'loading' });
  useEffect(() => {
    if (!flightId) {
      setState({ status: 'not_found' });
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const data = await getTracker(flightId);
        if (!alive) return;
        if (!data) {
          setState({ status: 'not_found' });
        } else {
          if (data.clock && clockWorld() === 'main') applyClockRow(data.clock);
          setState({ status: 'ready', data });
        }
      } catch (e) {
        if (!alive) return;
        if (e instanceof ContractError && e.code === 'offline') {
          setState({ status: 'offline' });
          return;
        }
        // Keep the last good data on a transient error.
        setState((s) => (s.status === 'ready' ? s : { status: 'error', message: e instanceof Error ? e.message : String(e) }));
      }
      if (alive) timer = setTimeout(() => void tick(), TRACKER_POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [flightId]);
  return state;
}
