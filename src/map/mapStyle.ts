import type * as maplibregl from 'maplibre-gl';

/** Warm paper palette for the map. Values match the tokens in src/index.css. */
export const MAP_COLORS = {
  land: '#f1f3d6',
  park: '#cfeaa6',
  sea: '#cdeeff',
  river: '#9fd8f7',
  ink: '#2d2552',
  paper: '#fff8ec',
} as const;

/**
 * Re-colour the loaded OpenFreeMap "liberty" style with the warm Crossed Wings look.
 * MapLibre only allows paint and layout changes after load, so this runs from the load handler.
 * Never throws: an unknown layer id must not break the map.
 */
export function warmUpStyle(map: maplibregl.Map): void {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    const id = layer.id;
    try {
      if (layer.type === 'background') {
        map.setPaintProperty(id, 'background-color', MAP_COLORS.land);
      } else if (layer.type === 'fill') {
        if (/water/.test(id)) map.setPaintProperty(id, 'fill-color', MAP_COLORS.sea);
        else if (/park|wood|forest|grass|landcover|golf|pitch|cemetery/.test(id) && !/ice|glacier/.test(id)) {
          map.setPaintProperty(id, 'fill-color', MAP_COLORS.park);
          map.setPaintProperty(id, 'fill-opacity', 0.6);
        }
      } else if (layer.type === 'line') {
        if (/waterway|river|stream|canal/.test(id)) map.setPaintProperty(id, 'line-color', MAP_COLORS.river);
      } else if (layer.type === 'symbol') {
        if (/poi|housenumber|shield|airport|aerodrome/.test(id)) {
          map.setLayoutProperty(id, 'visibility', 'none');
        } else {
          map.setPaintProperty(id, 'text-color', MAP_COLORS.ink);
          map.setPaintProperty(id, 'text-halo-color', MAP_COLORS.paper);
          map.setPaintProperty(id, 'text-halo-width', 1.6);
        }
      }
    } catch {
      // ignore: the layer does not have this property
    }
  }
}

/** Route layers: a white casing, a dotted line for the rest of the route and a solid line for the part flown. */
export function addRouteLayers(map: maplibregl.Map, remaining: string, flown: string): void {
  map.addLayer({
    id: `${flown}-casing`,
    type: 'line',
    source: flown,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['+', ['get', 'width'], 4], 'line-opacity': ['get', 'opacity'] },
  });
  map.addLayer({
    id: remaining,
    type: 'line',
    source: remaining,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['get', 'width'],
      'line-opacity': ['*', ['get', 'opacity'], 0.8],
      'line-dasharray': [0.1, 2.2],
    },
  });
  map.addLayer({
    id: flown,
    type: 'line',
    source: flown,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity'] },
  });
}
