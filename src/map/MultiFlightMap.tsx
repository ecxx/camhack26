import { useEffect, useMemo, useRef, useState } from 'react';
import { maplibregl } from './maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FlightRec, FlightSwapRow, MultiFlightMapProps } from '../api/contract';
import towns from '../../fixtures/towns.json';
import {
  effectiveEnd,
  feedWithOutcome,
  flightEndInfo,
  indexPath,
  positionAt,
  slicePath,
  type Flight,
  type FlightEnd,
  type FlightEndInfo,
  type EventKind,
  type Town,
} from '../engine';
import { getClock, now, useNow } from '../clock';
import { MAP_STYLE } from './FlightMap';
import { BirdPin, SwapPin, type PinBubble } from './BirdPin';
import { createPinHost, type PinHost } from './pinHost';
import { addRouteLayers, goofUpStyle, warmUpStyle } from './mapStyle';
import { TEXT_KIND, stripEmoji, textOfEvent } from './eventKinds';
import { eventText } from '../copy/templates';
import { FLIGHT_COLOR, flightColorKey, skinOf } from '../ui/meta';
import Icon from '../ui/Icon';
import type { IconName } from '../ui/Icon';

/** Optional props on top of the contract's MultiFlightMapProps. Everything here is backward compatible. */
export interface MultiFlightMapExtras {
  /** With this id, a delivery that arrives for me (and is not from me) gets the "incoming" colour. */
  myUserId?: string | null;
  /** 'full' (default): pigeon, sender and recipient. 'name': the pigeon name only (for players). */
  labelMode?: 'full' | 'name';
  /** Hide the built-in panel with the flight log of the selected flight (the page shows its own). */
  hideFlightPanel?: boolean;
  /** Fit the map to all flights on screen one time, when no flight is selected. */
  autoFrame?: boolean;
  /** Text for the swap icon. Default: no place name. */
  swapTitle?: string;
}

/** Real end of a flight for display: a caught interceptor lands at the catch, a target at its catch. */
export function flightEnds(recs: readonly FlightRec[]): Map<string, number> {
  const all = recs.map((r) => r.flight);
  const ends = new Map<string, number>();
  for (const f of all) {
    const children = all.filter((c) => c.parentFlightId === f.id);
    let end = effectiveEnd(f, children);
    if (f.kind === 'intercept' && f.caughtAt != null) end = Math.min(end, f.caughtAt);
    ends.set(f.id, end);
  }
  return ends;
}

/** End time and kind of every flight (children are the flights that name it as parent). */
export function flightEndInfos(recs: readonly FlightRec[]): Map<string, FlightEndInfo> {
  const all = recs.map((r) => r.flight);
  const byParent = new Map<string, Flight[]>();
  for (const f of all) if (f.parentFlightId) byParent.set(f.parentFlightId, [...(byParent.get(f.parentFlightId) ?? []), f]);
  return new Map(all.map((f) => [f.id, flightEndInfo(f, byParent.get(f.id) ?? [])]));
}

/** Where the scrolls changed hands: the position of flight_a (or flight_b) at `swap.at`. null if neither flight is known. */
export function swapPoint(swap: FlightSwapRow, recs: readonly FlightRec[]): { lng: number; lat: number } | null {
  const rec = recs.find((r) => r.flight.id === swap.flight_a) ?? recs.find((r) => r.flight.id === swap.flight_b);
  if (!rec) return null;
  const p = positionAt(rec.flight, swap.at);
  return { lng: p.lng, lat: p.lat };
}

/** How long an ended flight stays on the map: max(5 virtual minutes, 8 real seconds), in virtual ms. */
export function graceMs(mult: number): number {
  return Math.max(5 * 60_000, 8_000 * Math.max(mult, 0));
}

const END_BUBBLE: Record<FlightEnd, PinBubble | undefined> = {
  delivered: { icon: 'envelope', text: 'Landed' },
  lost: undefined,
  intercepted: { icon: 'target', text: 'Caught!', hot: true },
  caught: { icon: eventText({ kind: 'caught' }).icon, text: eventText({ kind: 'caught' }).bubble ?? 'Gotcha', hot: true },
};
const END_LABEL: Record<FlightEnd, string> = { delivered: 'landed', lost: 'lost', intercepted: 'caught', caught: 'caught it' };

const fmtDur = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

interface Mk {
  marker: maplibregl.Marker;
  host: PinHost;
}

const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const lineFeature = (coords: number[][], color: string, width: number, opacity: number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { color, width, opacity },
  geometry: { type: 'LineString', coordinates: coords },
});

/**
 * Many pigeons on one map. The rAF loop reads refs and now(); React state is never set per frame.
 * NOTE: DOM markers are fine for a handful of pigeons. Above ~20 move them to a symbol layer.
 */
export function MultiFlightMap({
  flights,
  pigeonsById,
  usersById,
  selectedFlightId = null,
  onSelectFlight,
  swaps,
  myUserId = null,
  labelMode = 'full',
  hideFlightPanel = false,
  autoFrame = false,
  swapTitle = 'Scrolls swapped',
}: MultiFlightMapProps & MultiFlightMapExtras) {
  const container = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const ends = useMemo(() => flightEndInfos(flights), [flights]);

  const propsRef = useRef({ flights, pigeonsById, usersById, selectedFlightId, onSelectFlight, ends, swaps, myUserId, labelMode, autoFrame, swapTitle });
  propsRef.current = { flights, pigeonsById, usersById, selectedFlightId, onSelectFlight, ends, swaps, myUserId, labelMode, autoFrame, swapTitle };

  useEffect(() => {
    if (!container.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({ container: container.current, style: MAP_STYLE, center: [-2, 53], zoom: 5 });
    } catch (e) {
      setMapError(e instanceof Error ? e.message : String(e));
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    const markers = new Map<string, Mk>();
    const swapMarkers = new Map<string, { marker: maplibregl.Marker; host: PinHost }>();
    // The classified tracker puts its own "night vision" filter on the canvas. It keeps the plain warm style.
    const classified = !!container.current.closest('.night-vision');
    let ready = false;
    map.on('load', () => {
      warmUpStyle(map);
      if (!classified) goofUpStyle(map);
      map.addSource('remaining', { type: 'geojson', data: fc([]) });
      map.addSource('flown', { type: 'geojson', data: fc([]) });
      addRouteLayers(map, 'remaining', 'flown');
      ready = true;
    });
    // Click on empty map deselects. Marker clicks stop propagation.
    map.on('click', () => propsRef.current.onSelectFlight?.(null));

    const makeMarker = (f: Flight): Mk => {
      // MapLibre writes `transform` on the outer element, so all styling goes on the React content inside.
      const host = createPinHost();
      host.el.setAttribute('role', 'button');
      host.el.tabIndex = 0;
      const pick = () => propsRef.current.onSelectFlight?.(f.id);
      host.el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        pick();
      });
      host.el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          pick();
        }
      });
      const marker = new maplibregl.Marker({ element: host.el }).setLngLat(f.path[0]).addTo(map);
      return { marker, host };
    };

    const labelFor = (r: FlightRec) => {
      const { pigeonsById: pb, usersById: ub, labelMode: mode } = propsRef.current;
      const pg = r.flight.pigeonId ? pb?.get(r.flight.pigeonId)?.name : undefined;
      if (mode === 'name') return pg ?? '';
      const from = r.meta.fromUser ? ub?.get(r.meta.fromUser)?.username : undefined;
      const to = r.meta.toUser ? ub?.get(r.meta.toUser)?.username : undefined;
      const route = from && to ? `${from} → ${to}` : '';
      const urgent = r.flight.kind === 'intercept' ? 'URGENT ' : '';
      return `${urgent}${[pg, route].filter(Boolean).join(' · ')}` || r.flight.kind;
    };

    let raf = 0;
    let lastPaths = 0;
    let lastCam = 0;
    let camFor: string | null = null;
    let framed = false;
    const tick = () => {
      const { flights: recs, selectedFlightId: sel, ends: endMap, myUserId: me, pigeonsById: pb } = propsRef.current;
      const t = now();
      const grace = graceMs(getClock().mult);
      const real = performance.now();
      const flown: GeoJSON.Feature[] = [];
      const remaining: GeoJSON.Feature[] = [];
      const doPaths = ready && real - lastPaths > 100;
      if (doPaths) lastPaths = real;
      const live = new Set<string>();
      const positions = new Map<string, { lng: number; lat: number }>();

      for (const r of recs) {
        const f = r.flight;
        const info = endMap.get(f.id);
        const end = info?.atMs ?? f.arrivesAt;
        if (t < f.departsAt || t >= end + grace) continue;
        live.add(f.id);
        const over = t >= end;
        const p = positionAt(f, over ? end : t, end < f.arrivesAt ? end : null);
        positions.set(f.id, p);
        let mk = markers.get(f.id);
        if (!mk) {
          mk = makeMarker(f);
          markers.set(f.id, mk);
        }
        mk.marker.setLngLat([p.lng, p.lat]);
        const isSel = f.id === sel;
        const dim = !!sel && !isSel;
        const mine = !(me && r.meta.toUser === me && r.meta.fromUser !== me);
        const color = FLIGHT_COLOR[flightColorKey(f.kind, mine)];

        const pigeon = f.pigeonId ? pb?.get(f.pigeonId) : undefined;
        const lost = (over && info?.how === 'lost') || p.state === 'lost';
        let bubble: PinBubble | undefined;
        if (over && info) bubble = END_BUBBLE[info.how];
        else if (p.state === 'stalled' || p.state === 'detour') {
          const ev = f.timeline[p.segmentIndex]?.event;
          const txt = ev ? textOfEvent(ev) : null;
          if (txt?.bubble) bubble = { icon: txt.icon, text: txt.bubble };
        }
        const label = labelFor(r) + (over && info ? ` (${END_LABEL[info.how]})` : '');
        const drone = f.upgrades?.includes('gov_drone') ?? false;
        const flip = p.bearing > 180 && p.bearing < 360;
        const flying = !over && p.state === 'flying';
        const mood = (over && info?.how === 'intercepted') || p.state === 'intercepted' ? 'dizzy' : 'happy';
        const skin = pigeon ? skinOf(pigeon) : 'classic';
        mk.host.el.style.zIndex = isSel ? '10' : '1';
        mk.host.update(
          [skin, pigeon?.personality, color, flip, flying, isSel, dim, mood, bubble?.text, label, lost, drone].join('|'),
          <BirdPin
            skin={skin}
            personality={pigeon?.personality}
            color={color}
            flip={flip}
            flying={flying}
            selected={isSel}
            dim={dim}
            mood={mood}
            bubble={bubble}
            label={label}
            lost={lost}
            drone={drone}
          />,
        );

        if (doPaths) {
          const idx = indexPath(f.path);
          const width = isSel ? 5 : 3.5;
          const opacity = dim ? 0.35 : 1;
          flown.push(lineFeature(slicePath(idx, 0, p.km), color, width, opacity));
          remaining.push(lineFeature(slicePath(idx, p.km, idx.totalKm), color, width - 1, opacity));
        }
      }
      for (const [id, mk] of markers) {
        if (!live.has(id)) {
          mk.marker.remove();
          mk.host.destroy();
          markers.delete(id);
        }
      }
      // Swap icons: shown from `at` until both flights are off the map.
      const shownSwaps = new Set<string>();
      for (const s of propsRef.current.swaps ?? []) {
        if (t < s.at || !(live.has(s.flight_a) || live.has(s.flight_b))) continue;
        const key = `${s.flight_a}:${s.flight_b}`;
        shownSwaps.add(key);
        if (swapMarkers.has(key)) continue;
        const pt = swapPoint(s, recs);
        if (!pt) continue;
        const host = createPinHost('size-9');
        host.el.title = propsRef.current.swapTitle;
        // Above the other pins (1), below the selected pin (10): a stalled pigeon on the swap point must not hide it (M2).
        host.el.style.zIndex = '5';
        host.update('swap', <SwapPin />);
        swapMarkers.set(key, { marker: new maplibregl.Marker({ element: host.el }).setLngLat([pt.lng, pt.lat]).addTo(map), host });
      }
      for (const [key, m] of swapMarkers) {
        if (!shownSwaps.has(key)) {
          m.marker.remove();
          m.host.destroy();
          swapMarkers.delete(key);
        }
      }
      if (doPaths) {
        (map.getSource('flown') as maplibregl.GeoJSONSource).setData(fc(flown));
        (map.getSource('remaining') as maplibregl.GeoJSONSource).setData(fc(remaining));
      }

      // Camera: follow the selected flight; frame target + interceptor ("watch the race").
      if (ready && sel && real - lastCam > 1000) {
        const pos = positions.get(sel);
        if (pos) {
          const chaser = recs.find(
            (c) => c.flight.parentFlightId === sel && c.flight.kind === 'intercept' && positions.has(c.flight.id),
          );
          const first = camFor !== sel;
          lastCam = real;
          camFor = sel;
          if (chaser) {
            const cp = positions.get(chaser.flight.id)!;
            const b = new maplibregl.LngLatBounds([pos.lng, pos.lat], [pos.lng, pos.lat]).extend([cp.lng, cp.lat]);
            map.fitBounds(b, { padding: 140, maxZoom: 9, duration: first ? 0 : 900 });
          } else if (first) {
            const rec = recs.find((c) => c.flight.id === sel);
            const b = new maplibregl.LngLatBounds();
            rec?.flight.path.forEach((c) => b.extend(c));
            map.fitBounds(b, { padding: 80, duration: 600 });
          } else {
            map.easeTo({ center: [pos.lng, pos.lat], duration: 900 });
          }
        }
      }
      if (!sel) camFor = null;
      // Frame everything on screen one time (Sky page).
      if (ready && !sel && !framed && propsRef.current.autoFrame && positions.size > 0) {
        framed = true;
        const b = new maplibregl.LngLatBounds();
        for (const id of positions.keys()) recs.find((c) => c.flight.id === id)?.flight.path.forEach((c) => b.extend(c));
        map.fitBounds(b, { padding: 90, maxZoom: 8, duration: 0 });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      markers.forEach((m) => {
        m.marker.remove();
        m.host.destroy();
      });
      swapMarkers.forEach((m) => {
        m.marker.remove();
        m.host.destroy();
      });
      map.remove();
    };
  }, []);

  const t = useNow(500);
  const selected = flights.find((r) => r.flight.id === selectedFlightId);
  const feed = useMemo(() => {
    if (!selected) return [];
    const f = selected.flight;
    const children = flights.map((r) => r.flight).filter((c) => c.parentFlightId === f.id);
    return feedWithOutcome(f, t, children, towns as Town[]).reverse(); // only entries that already started
  }, [selected, flights, t]);

  return (
    <div className="relative h-full w-full">
      {mapError ? (
        <div className="flex h-full w-full items-center justify-center bg-sea p-6 text-center text-sm text-ink-soft">
          The map will not unfold on this device (no WebGL).
        </div>
      ) : (
        <div ref={container} className="h-full w-full" />
      )}
      {selected && !hideFlightPanel && (
        <div className="absolute bottom-2 left-2 max-h-48 w-72 overflow-y-auto rounded-2xl border-2 border-ink bg-paper p-3 text-sm text-ink shadow-sticker">
          <p className="font-display font-semibold">
            {selected.flight.kind} flight
            {selected.flight.pigeonId ? ` · ${pigeonsById?.get(selected.flight.pigeonId)?.name ?? ''}` : ''}
          </p>
          <ul className="mt-1 space-y-1">
            {feed.length === 0 && <li className="text-ink-soft">Nothing to report yet.</li>}
            {feed.map((e, i) => (
              <li key={`${e.atMs}-${i}`} className="flex items-start gap-1.5">
                <Icon name={feedIcon(e.event)} size={14} className="mt-0.5 shrink-0" />
                <span>
                  {fmtDur(e.atMs - selected.flight.departsAt)} in: {stripEmoji(e.label)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function feedIcon(event: string | undefined): IconName {
  if (event === 'delivered') return 'envelope';
  if (event === 'intercepted' || event === 'caught') return 'target';
  const kind = event && event in TEXT_KIND ? textOfEvent(event as EventKind) : null;
  return kind?.icon ?? 'pin';
}
