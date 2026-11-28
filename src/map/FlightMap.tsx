import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { indexPath, positionAt, slicePath, type Flight } from '../engine';
import { now } from '../clock';

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

export interface FlightMapProps {
  flight: Flight;
  /** Called a few times a second with the live position (for HUDs). Not React state. */
  onFrame?: (p: ReturnType<typeof positionAt>, t: number) => void;
}

const EMPTY: GeoJSON.Feature<GeoJSON.LineString> = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: [] },
};

const line = (coords: number[][]): GeoJSON.Feature<GeoJSON.LineString> => ({
  ...EMPTY,
  geometry: { type: 'LineString', coordinates: coords },
});

/** One map, one pigeon. The rAF loop reads refs and the clock, never React state. */
export function FlightMap({ flight, onFrame }: FlightMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const flightRef = useRef(flight);
  const onFrameRef = useRef(onFrame);
  flightRef.current = flight;
  onFrameRef.current = onFrame;

  useEffect(() => {
    if (!container.current) return;
    const f0 = flightRef.current;
    const map = new maplibregl.Map({
      container: container.current,
      style: MAP_STYLE,
      center: f0.path[0],
      zoom: 5,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    const el = document.createElement('div');
    el.className = 'select-none text-3xl leading-none drop-shadow';
    el.textContent = '\u{1F54A}️';
    const marker = new maplibregl.Marker({ element: el }).setLngLat(f0.path[0]).addTo(map);

    let ready = false;
    let framed: string | null = null;
    map.on('load', () => {
      map.addSource('remaining', { type: 'geojson', data: EMPTY });
      map.addSource('flown', { type: 'geojson', data: EMPTY });
      map.addLayer({
        id: 'remaining',
        type: 'line',
        source: 'remaining',
        paint: { 'line-color': '#475569', 'line-width': 3, 'line-dasharray': [2, 2] },
      });
      map.addLayer({
        id: 'flown',
        type: 'line',
        source: 'flown',
        paint: { 'line-color': '#e11d48', 'line-width': 4 },
      });
      ready = true;
    });

    let raf = 0;
    let lastHud = 0;
    const tick = () => {
      const f = flightRef.current;
      const t = now();
      const p = positionAt(f, t);
      marker.setLngLat([p.lng, p.lat]);
      el.style.transform = p.bearing > 180 ? 'scaleX(-1)' : '';
      el.style.opacity = p.state === 'waiting' ? '0.5' : '1';

      if (ready) {
        const idx = indexPath(f.path);
        (map.getSource('flown') as maplibregl.GeoJSONSource).setData(line(slicePath(idx, 0, p.km)));
        (map.getSource('remaining') as maplibregl.GeoJSONSource).setData(line(slicePath(idx, p.km, idx.totalKm)));
        if (framed !== f.id) {
          framed = f.id;
          const b = new maplibregl.LngLatBounds();
          f.path.forEach((c) => b.extend(c));
          map.fitBounds(b, { padding: 60, duration: 0 });
        }
      }
      if (onFrameRef.current && performance.now() - lastHud > 100) {
        lastHud = performance.now();
        onFrameRef.current(p, t);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      marker.remove();
      map.remove();
    };
  }, []);

  return <div ref={container} className="h-full w-full" />;
}
