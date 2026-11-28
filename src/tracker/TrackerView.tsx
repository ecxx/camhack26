import { lazy, Suspense, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { FlightRec, TrackerPayload } from '../api/contract';
import towns from '../../fixtures/towns.json';
import { flightEndInfo, positionAt, type Flight, type PositionState } from '../engine';
import { buildMilestones, computeEta, progressFraction } from './milestones';

const MultiFlightMap = lazy(() => import('../map/MultiFlightMap').then((m) => ({ default: m.MultiFlightMap })));

const STATUS_TEXT: Record<PositionState, string> = {
  waiting: 'Waiting to depart',
  flying: 'In flight',
  stalled: 'Delayed',
  detour: 'Detouring',
  arrived: 'Delivered',
  lost: 'Lost',
  intercepted: 'Intercepted',
};

const PERSONALITY: Record<string, string> = {
  lazy: 'Lazy',
  showoff: 'Show-off',
  loyal: 'Loyal',
  chaotic: 'Chaotic',
};

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function toRec(f: Flight): FlightRec {
  const first = f.path[0];
  const last = f.path[f.path.length - 1];
  return {
    flight: f,
    meta: {
      conversationId: null,
      messageId: null,
      fromUser: null,
      toUser: null,
      createdBy: '',
      origin: first,
      dest: last,
    },
  };
}

export function statusOf(f: Flight, children: readonly Flight[], now: number): string {
  const end = flightEndInfo(f, children);
  if (now >= end.atMs) return end.how === 'caught' ? 'Delivered' : STATUS_TEXT[end.how === 'delivered' ? 'arrived' : end.how];
  return STATUS_TEXT[positionAt(f, now, null).state];
}

export default function TrackerView({ data, now }: { data: TrackerPayload; now: number }) {
  const { flight: f, children } = data;
  const [showMap, setShowMap] = useState(false);
  const milestones = useMemo(
    () => buildMilestones({ flight: f, children, now, towns, fromLabel: data.fromLabel }),
    [f, children, now, data.fromLabel],
  );
  const end = flightEndInfo(f, children);
  const ended = now >= end.atMs;
  const eta = ended ? null : computeEta(f, now, children);
  const progress = progressFraction(f, now, children);
  const swapShown = data.swap && data.swap.at <= now;
  const recs = useMemo(() => [f, ...children].map(toRec), [f, children]);
  const url = typeof location !== 'undefined' ? location.href.split('#')[0] : '';

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6 lg:flex lg:gap-8">
      <div className="min-w-0 flex-1">
        <header>
          <p className="text-xs uppercase tracking-wide text-slate-500">Pigeon parcel tracker</p>
          <h1 className="mt-1 text-2xl font-semibold">
            {data.pigeon ? data.pigeon.name : 'Unnamed pigeon'}
            {data.pigeon && (
              <span className="ml-2 text-sm font-normal text-slate-500">
                {PERSONALITY[data.pigeon.personality] ?? data.pigeon.personality}
              </span>
            )}
          </h1>
          <p className="mt-1 text-slate-700">
            {data.fromLabel ?? 'Unknown loft'} <span aria-hidden>{'→'}</span> {data.toLabel ?? 'Unknown loft'}
          </p>
          <p className="mt-2 inline-block rounded-full bg-sky-100 px-3 py-1 text-sm font-medium text-sky-900" data-testid="status">
            {statusOf(f, children, now)}
          </p>
        </header>

        <section className="mt-4" aria-label="Progress">
          <div
            className="h-3 w-full overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div className="h-full bg-sky-600" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {Math.round(progress * 100)}% of the route
            {eta && (
              <>
                {' '}
                &middot; ETA {fmtTime(eta.etaMs)} <span className="text-slate-500">(unless hawks)</span>
              </>
            )}
          </p>
        </section>

        {swapShown && data.swap && (
          <p className="mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
            {'\u{1F500}'} Swapped scrolls with another pigeon near {data.swap.nearLabel}
          </p>
        )}

        <ol className="mt-4 space-y-2" aria-label="Milestones">
          {[...milestones].reverse().map((m, i) => (
            <li key={`${m.atMs}-${m.kind}-${i}`} className="flex gap-3 rounded-lg border border-slate-200 bg-white p-3">
              <span className="w-14 shrink-0 font-mono text-sm text-slate-500">{fmtTime(m.atMs)}</span>
              <span className="text-sm">{m.label}</span>
            </li>
          ))}
          {milestones.length === 0 && <li className="text-sm text-slate-500">Not collected yet.</li>}
        </ol>

        <button
          type="button"
          onClick={() => setShowMap((v) => !v)}
          className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm"
        >
          {showMap ? 'Hide map' : 'Show map'}
        </button>
        {showMap && (
          <div className="mt-3 h-80 overflow-hidden rounded-lg border border-slate-200">
            <MapBoundary>
              <Suspense fallback={<p className="p-3 text-sm text-slate-500">Loading map...</p>}>
                <MultiFlightMap flights={recs} selectedFlightId={f.id} />
              </Suspense>
            </MapBoundary>
          </div>
        )}
      </div>

      <aside className="mt-6 hidden shrink-0 text-center lg:mt-0 lg:block" aria-label="Tracking QR code">
        <QRCodeSVG value={url} size={176} />
        <p className="mt-2 text-xs text-slate-500">Scan to track this pigeon</p>
      </aside>
    </main>
  );
}

import { Component, type ReactNode } from 'react';

/** WebGL can fail: show a message and keep the rest of the page. */
class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p className="p-3 text-sm text-slate-600">The map is not available on this device.</p> : this.props.children;
  }
}
