import { useEffect, useRef, useState } from 'react';
import { maplibregl } from './maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { indexPath, positionAt, slicePath, type Flight } from '../engine';
import { now } from '../clock';
import { BirdPin } from './BirdPin';
import { createPinHost } from './pinHost';
import { addRouteLayers, goofUpStyle, warmUpStyle } from './mapStyle';
import { FLIGHT_COLOR } from '../ui/meta';
import type { Skin } from '../ui/meta';
import type { Personality } from '../engine';

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

export interface FlightMapProps {
  flight: Flight;
  /** Called a few times a second with the live position (for HUDs). Not React state. */
  onFrame?: (p: ReturnType<typeof positionAt>, t: number) => void;
  /** Look of the pigeon sprite. Default: classic skin, no accessory. */
  skin?: Skin;
  personality?: Personality;
}

const EMPTY: GeoJSON.Feature<GeoJSON.LineString> = {
  type: 'Feature',
  properties: { color: '#3a8be0', width: 3, opacity: 1 },
  geometry: { type: 'LineString', coordinates: [] },
};

const line = (coords: number[][], color: string, width: number): GeoJSON.Feature<GeoJSON.LineString> => ({
  type: 'Feature',
  properties: { color, width, opacity: 1 },
  geometry: { type: 'LineString', coordinates: coords },
});

/** One map, one pigeon. The rAF loop reads refs and the clock, never React state. */
export function FlightMap({ flight, onFrame, skin = 'classic', personality }: FlightMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const flightRef = useRef(flight);
  const onFrameRef = useRef(onFrame);
  const lookRef = useRef({ skin, personality });
  lookRef.current = { skin, personality };
  const [mapError, setMapError] = useState<string | null>(null);
  flightRef.current = flight;
  onFrameRef.current = onFrame;

  useEffect(() => {
    if (!container.current) return;
    const f0 = flightRef.current;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: MAP_STYLE,
        center: f0.path[0],
        zoom: 5,
      });
    } catch (e) {
      // No WebGL (old phones, some headless browsers): keep the rest of the page alive.
      setMapError(e instanceof Error ? e.message : String(e));
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    // MapLibre positions the marker by writing `transform` on the element it is given, so the
    // sprite is rendered by React inside a host element.
    const host = createPinHost();
    const marker = new maplibregl.Marker({ element: host.el }).setLngLat(f0.path[0]).addTo(map);

    let ready = false;
    let framed: string | null = null;
    map.on('load', () => {
      warmUpStyle(map);
      goofUpStyle(map);
      map.addSource('remaining', { type: 'geojson', data: EMPTY });
      map.addSource('flown', { type: 'geojson', data: EMPTY });
      addRouteLayers(map, 'remaining', 'flown');
      ready = true;
    });

    let raf = 0;
    let lastHud = 0;
    const tick = () => {
      const f = flightRef.current;
      const t = now();
      const p = positionAt(f, t);
      marker.setLngLat([p.lng, p.lat]);
      const color = FLIGHT_COLOR[f.kind];
      const flip = p.bearing > 180 && p.bearing < 360;
      const flying = p.state === 'flying';
      const dim = p.state === 'waiting';
      const drone = f.upgrades?.includes('gov_drone') ?? false;
      const { skin: sk, personality: pe } = lookRef.current;
      host.update(
        [sk, pe, color, flip, flying, dim, drone].join('|'),
        <BirdPin skin={sk} personality={pe} color={color} flip={flip} flying={flying} dim={dim} drone={drone} />,
      );

      if (ready) {
        const idx = indexPath(f.path);
        (map.getSource('flown') as maplibregl.GeoJSONSource).setData(line(slicePath(idx, 0, p.km), color, 4));
        (map.getSource('remaining') as maplibregl.GeoJSONSource).setData(line(slicePath(idx, p.km, idx.totalKm), color, 3));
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
      host.destroy();
      map.remove();
    };
  }, []);

  if (mapError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-sea p-6 text-center text-sm text-ink-soft">
        The map cannot start on this device (no WebGL). The flight still runs: see the panel.
      </div>
    );
  }
  return <div ref={container} className="h-full w-full" />;
}
