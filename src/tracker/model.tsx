// Shared parts of the parcel tracker (TECH 8.5): the derived data, the milestone icons and the map.
import { Component, lazy, useMemo, type ReactNode } from 'react';
import type { FlightRec, TrackerPayload } from '../api/contract';
import towns from '../../fixtures/towns.json';
import { flightEndInfo, kmAt, pathLengthKm, positionAt, type Flight } from '../engine';
import type { IconName } from '../ui/Icon';
import { feedIcon } from '../map/eventKinds';
import { buildMilestones, computeEta, progressFraction, type Milestone } from './milestones';

export const MultiFlightMap = lazy(() => import('../map/MultiFlightMap').then((m) => ({ default: m.MultiFlightMap })));

type Headline = { text: string; tone: string };

function toRec(f: Flight): FlightRec {
  const first = f.path[0];
  const last = f.path[f.path.length - 1];
  return {
    flight: f,
    meta: { conversationId: null, messageId: null, fromUser: null, toUser: null, createdBy: '', origin: first, dest: last },
  };
}

/** Headline from the engine state. The outcome shows only after the end time has passed. */
export function headlineOf(f: Flight, children: readonly Flight[], now: number): Headline {
  const end = flightEndInfo(f, children);
  if (now >= end.atMs) {
    if (end.how === 'lost') return { text: 'Lost on the way', tone: 'bg-coral text-white' };
    if (end.how === 'intercepted') return { text: 'Intercepted. Sorry about that', tone: 'bg-lilac text-white' };
    return { text: 'Delivered!', tone: 'bg-mint' };
  }
  switch (positionAt(f, now, null).state) {
    case 'waiting':
      return { text: 'Waiting for take-off', tone: 'bg-paper-2' };
    case 'stalled':
      return { text: 'Slight delay. Probably fine.', tone: 'bg-sun' };
    case 'detour':
      return { text: 'Taking a little detour', tone: 'bg-lilac text-white' };
    default:
      return { text: 'Your scroll is on its way', tone: 'bg-sky' };
  }
}

export function iconOf(m: Milestone): IconName {
  switch (m.kind) {
    case 'collected':
      return 'box';
    case 'departed':
      return 'send';
    case 'passing':
      return 'pin';
    case 'out_for_delivery':
      return 'envelope';
    case 'end':
      return m.event === 'delivered' ? 'check' : feedIcon(m.event);
    default:
      return m.event ? feedIcon(m.event) : 'warning';
  }
}

/** Everything the page derives from the payload. Shared by the normal and the classified view. */
export function useTrackerModel(data: TrackerPayload, now: number) {
  const { flight: f, children } = data;
  const milestones = useMemo(
    () => buildMilestones({ flight: f, children, now, towns, fromLabel: data.fromLabel }),
    [f, children, now, data.fromLabel],
  );
  const end = flightEndInfo(f, children);
  const ended = now >= end.atMs;
  const eta = ended ? null : computeEta(f, now, children);
  const progress = progressFraction(f, now, children);
  const head = headlineOf(f, children, now);
  const flying = !ended && positionAt(f, now, null).state === 'flying';
  const remainingKm = Math.max(0, Math.round(pathLengthKm(f.path) - kmAt(f, now, ended ? end.atMs : null).km));
  const swapShown = !!data.swap && data.swap.at <= now;
  const recs = useMemo(() => [f, ...children].map(toRec), [f, children]);
  const url = typeof location !== 'undefined' ? location.href.split('#')[0] : '';
  const code = `CW-${f.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  const list = [...milestones].reverse();
  return { f, children, end, ended, eta, progress, head, flying, remainingKm, swapShown, recs, url, code, list };
}

export type TrackerModel = ReturnType<typeof useTrackerModel>;

/** WebGL can fail: show a message and keep the rest of the page. */
export class MapBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (this.props.fallback ?? <p className="p-3 text-sm text-ink-soft">The map will not unfold on this device.</p>) : this.props.children;
  }
}
