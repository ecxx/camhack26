import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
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
  type FlightKind,
  type Town,
} from '../engine';
import { getClock, now, useNow } from '../clock';
import { MAP_STYLE } from './FlightMap';

const KIND_COLOR: Record<FlightKind, string> = {
  delivery: '#2563eb',
  return: '#16a34a',
  intercept: '#dc2626',
  wild: '#9333ea',
};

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

const END_BADGE: Record<FlightEnd, string> = {
  delivered: '\u{1F4EC}',
  lost: '\u{1FAB6}',
  intercepted: '\u{1F575}️',
  caught: '\u{1F3AF}',
};
const END_LABEL: Record<FlightEnd, string> = { delivered: 'landed', lost: 'lost', intercepted: 'caught', caught: 'caught it' };

const fmtDur = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

interface Mk {
  marker: maplibregl.Marker;
  el: HTMLDivElement;
  badge: HTMLDivElement;
  bird: HTMLDivElement;
  label: HTMLDivElement;
}

const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const lineFeature = (coords: number[][], color: string, width: number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { color, width },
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
}: MultiFlightMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const ends = useMemo(() => flightEndInfos(flights), [flights]);

  const propsRef = useRef({ flights, pigeonsById, usersById, selectedFlightId, onSelectFlight, ends, swaps });
  propsRef.current = { flights, pigeonsById, usersById, selectedFlightId, onSelectFlight, ends, swaps };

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
    const swapMarkers = new Map<string, maplibregl.Marker>();
    let ready = false;
    map.on('load', () => {
      map.addSource('remaining', { type: 'geojson', data: fc([]) });
      map.addSource('flown', { type: 'geojson', data: fc([]) });
      map.addLayer({
        id: 'remaining',
        type: 'line',
        source: 'remaining',
        paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': 0.55, 'line-dasharray': [2, 2] },
      });
      map.addLayer({
        id: 'flown',
        type: 'line',
        source: 'flown',
        paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] },
      });
      ready = true;
    });
    // Click on empty map deselects. Marker clicks stop propagation.
    map.on('click', () => propsRef.current.onSelectFlight?.(null));

    const makeMarker = (f: Flight): Mk => {
      // MapLibre writes `transform` on the outer element, so all styling goes on inner elements.
      const el = document.createElement('div');
      el.className = 'flex cursor-pointer flex-col items-center';
      const badge = document.createElement('div');
      badge.className = 'flex items-center gap-0.5 rounded-full border-2 bg-white px-1 text-2xl leading-none shadow';
      const bird = document.createElement('div');
      bird.className = 'select-none';
      bird.textContent = '\u{1F54A}️';
      badge.appendChild(bird);
      if (f.kind === 'return') {
        const ticks = document.createElement('span');
        ticks.className = 'text-xs font-bold text-green-600';
        ticks.textContent = '✓✓';
        badge.appendChild(ticks);
      }
      const label = document.createElement('div');
      label.className = 'mt-0.5 whitespace-nowrap rounded bg-white/90 px-1 text-xs text-slate-800 shadow';
      el.append(badge, label);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        propsRef.current.onSelectFlight?.(f.id);
      });
      const marker = new maplibregl.Marker({ element: el }).setLngLat(f.path[0]).addTo(map);
      return { marker, el, badge, bird, label };
    };

    const labelFor = (r: FlightRec) => {
      const { pigeonsById: pb, usersById: ub } = propsRef.current;
      const pg = r.flight.pigeonId ? pb?.get(r.flight.pigeonId)?.name : undefined;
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
    const tick = () => {
      const { flights: recs, selectedFlightId: sel, ends: endMap } = propsRef.current;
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
        const color = KIND_COLOR[f.kind];
        mk.badge.style.borderColor = color;
        mk.badge.style.boxShadow = isSel ? `0 0 0 3px ${color}66` : '';
        mk.bird.style.transform = p.bearing > 0 && p.bearing < 180 ? 'scaleX(-1)' : '';
        mk.el.style.zIndex = isSel ? '10' : '1';
        const badgeText = over && info ? END_BADGE[info.how] : '\u{1F54A}️';
        if (mk.bird.textContent !== badgeText) mk.bird.textContent = badgeText;
        const text = over && info ? `${labelFor(r)} (${END_LABEL[info.how]})` : labelFor(r);
        if (mk.label.textContent !== text) mk.label.textContent = text;

        if (doPaths) {
          const idx = indexPath(f.path);
          const width = isSel ? 5 : 3;
          flown.push(lineFeature(slicePath(idx, 0, p.km), color, width));
          remaining.push(lineFeature(slicePath(idx, p.km, idx.totalKm), color, width));
        }
      }
      for (const [id, mk] of markers) {
        if (!live.has(id)) {
          mk.marker.remove();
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
        const el = document.createElement('div');
        el.className = 'select-none text-2xl leading-none';
        el.title = `Swapped scrolls near ${s.near_label}`;
        el.textContent = '\u{1F500}';
        swapMarkers.set(key, new maplibregl.Marker({ element: el }).setLngLat([pt.lng, pt.lat]).addTo(map));
      }
      for (const [key, m] of swapMarkers) {
        if (!shownSwaps.has(key)) {
          m.remove();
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
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      markers.forEach((m) => m.marker.remove());
      swapMarkers.forEach((m) => m.remove());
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
        <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6 text-center text-sm text-slate-600">
          The map cannot start on this device (no WebGL).
        </div>
      ) : (
        <div ref={container} className="h-full w-full" />
      )}
      {selected && (
        <div className="absolute bottom-2 left-2 max-h-48 w-72 overflow-y-auto rounded bg-white/95 p-2 text-sm shadow">
          <p className="font-semibold">
            {selected.flight.kind} flight
            {selected.flight.pigeonId ? ` · ${pigeonsById?.get(selected.flight.pigeonId)?.name ?? ''}` : ''}
          </p>
          <ul className="mt-1 space-y-1">
            {feed.length === 0 && <li className="text-slate-500">Nothing yet.</li>}
            {feed.map((e, i) => (
              <li key={`${e.atMs}-${i}`}>
                {fmtDur(e.atMs - selected.flight.departsAt)} in: {e.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
