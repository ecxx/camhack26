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

/** The bolder storybook palette of `goofUpStyle`. Most values are tokens from src/index.css. */
export const GOOFY_COLORS = {
  land: '#fbf0cf',
  town: '#ffe2ef', // --color-bubblegum-soft
  park: '#c3eb9c', // --color-grass
  wood: '#9fdc8a',
  sea: '#a8dcfd',
  ripple: '#e6f6ff',
  river: '#6fbdf2',
  sand: '#fff2bd', // --color-sun-soft
  building: '#ffc396', // --color-peach
  motorway: '#ffd23f', // --color-sun
  primary: '#fff2bd', // --color-sun-soft
  street: '#ffffff',
  ink: '#2d2552', // --color-ink
  inkSoft: '#625b88', // --color-ink-soft
  lilac: '#a98bff', // --color-lilac
  water: '#2f74c0',
  paper: '#fff8ec', // --color-paper
} as const;

/**
 * Re-colour the loaded OpenFreeMap "liberty" style with the warm CrossedWings look.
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

/** Runs one style change. A failed change (unknown layer, wrong property) is skipped. */
function attempt(change: () => void): void {
  try {
    change();
  } catch {
    // ignore: the style does not have this layer or property
  }
}

type Stops = ReadonlyArray<readonly [zoom: number, width: number]>;

/** An exponential zoom ramp, as a MapLibre expression. */
function ramp(stops: Stops): maplibregl.ExpressionSpecification {
  return [
    'interpolate',
    ['exponential', 1.4],
    ['zoom'],
    ...stops.flat(),
  ] as unknown as maplibregl.ExpressionSpecification;
}

/** The road classes of the liberty style: the fill colour, the fill width and the first zoom that shows them. */
const ROADS: ReadonlyArray<{
  match: RegExp;
  color: string;
  width: Stops;
  minzoom: number;
}> = [
  {
    match: /motorway_link/,
    color: GOOFY_COLORS.motorway,
    width: [
      [12, 1],
      [14, 4],
      [18, 12],
    ],
    minzoom: 12,
  },
  {
    match: /motorway/,
    color: GOOFY_COLORS.motorway,
    width: [
      [6, 0.8],
      [8, 1.6],
      [10, 2.6],
      [14, 8],
      [18, 20],
    ],
    minzoom: 6,
  },
  {
    match: /trunk_primary/,
    color: GOOFY_COLORS.primary,
    width: [
      [8, 0.8],
      [10, 2],
      [14, 7],
      [18, 18],
    ],
    minzoom: 8,
  },
  {
    match: /secondary_tertiary/,
    color: GOOFY_COLORS.street,
    width: [
      [10, 0.8],
      [12, 2],
      [14, 5],
      [18, 14],
    ],
    minzoom: 10,
  },
  {
    match: /link/,
    color: GOOFY_COLORS.street,
    width: [
      [13, 1],
      [14, 3],
      [18, 10],
    ],
    minzoom: 13,
  },
  {
    match: /minor|street/,
    color: GOOFY_COLORS.street,
    width: [
      [13.5, 0.5],
      [14, 3],
      [18, 12],
    ],
    minzoom: 13.5,
  },
  {
    match: /service_track/,
    color: GOOFY_COLORS.street,
    width: [
      [14, 0.5],
      [15, 2],
      [18, 8],
    ],
    minzoom: 14,
  },
];

/** The casing is the road plus an ink edge. The edge gets thicker as the map zooms in. */
function casing(width: Stops): Stops {
  return width.map(([z, w]) => [z, w + (z < 9 ? 1 : z < 12 ? 1.8 : 3)] as const);
}

/** Whimsical labels in the sea. Only at country zoom, and always under the real labels. */
const SEA_NOTES: ReadonlyArray<{
  at: [number, number];
  text: string;
  rotate: number;
}> = [
  { at: [2.6, 55.7], text: 'Here be hawks', rotate: -8 },
  { at: [-11.2, 51.0], text: 'The Big Wet', rotate: 6 },
  { at: [-3.4, 50.15], text: 'Mind the seagulls', rotate: -4 },
];

/** Cartoon clouds over the sea. */
const CLOUDS: ReadonlyArray<[number, number]> = [
  [-10.2, 56.6],
  [4.6, 54.2],
  [-6.6, 48.9],
];

/** Draws a puffy cartoon cloud with an ink outline. Returns null where no canvas is available. */
function cloudImage(): ImageData | null {
  if (typeof document === 'undefined') return null;
  const w = 88;
  const h = 52;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  const puffs: Array<[number, number, number]> = [
    [24, 32, 14],
    [42, 22, 17],
    [62, 30, 14],
    [44, 36, 13],
  ];
  const trace = () => {
    ctx.beginPath();
    for (const [x, y, r] of puffs) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  };
  ctx.lineWidth = 5;
  ctx.strokeStyle = GOOFY_COLORS.ink;
  trace();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  trace();
  ctx.fill();
  return ctx.getImageData(0, 0, w, h);
}

/**
 * Push the map toward a cartoon storybook look: flat bold pastels, ink outlines on the coast and
 * the roads, chunky rounded roads, bold labels with fat halos, dashed borders, less clutter and a
 * few jokes in the sea. Run it after `warmUpStyle`, before the route layers, so that the routes,
 * the pins and the event labels stay on top.
 * Never throws: each change is tried on its own.
 */
export function goofUpStyle(map: maplibregl.Map): void {
  const layers = map.getStyle()?.layers ?? [];
  const hide = (id: string) => attempt(() => map.setLayoutProperty(id, 'visibility', 'none'));
  const paint = (
    id: string,
    prop: Parameters<maplibregl.Map['setPaintProperty']>[1],
    value: Parameters<maplibregl.Map['setPaintProperty']>[2],
  ) => attempt(() => map.setPaintProperty(id, prop, value));
  const layout = (
    id: string,
    prop: Parameters<maplibregl.Map['setLayoutProperty']>[1],
    value: Parameters<maplibregl.Map['setLayoutProperty']>[2],
  ) => attempt(() => map.setLayoutProperty(id, prop, value));
  const from = (id: string, minzoom: number, maxzoom = 24) =>
    attempt(() => map.setLayerZoomRange(id, minzoom, maxzoom));

  for (const layer of layers) {
    const id = layer.id;
    const max = layer.maxzoom ?? 24;
    switch (layer.type) {
      case 'background':
        paint(id, 'background-color', GOOFY_COLORS.land);
        break;
      case 'raster':
        // The shaded relief looks like a photo. A storybook map is flat.
        hide(id);
        break;
      case 'fill':
        if (id === 'water') {
          paint(id, 'fill-color', GOOFY_COLORS.sea);
        } else if (/ice|glacier/.test(id)) {
          // keep the ice white
        } else if (/wood|forest/.test(id)) {
          paint(id, 'fill-color', GOOFY_COLORS.wood);
          paint(id, 'fill-opacity', 0.75);
        } else if (/park|grass|landcover|golf|pitch|cemetery/.test(id) && !/sand/.test(id)) {
          paint(id, 'fill-color', GOOFY_COLORS.park);
          paint(id, 'fill-opacity', 0.85);
        } else if (/sand/.test(id)) {
          paint(id, 'fill-color', GOOFY_COLORS.sand);
        } else if (/residential/.test(id)) {
          paint(id, 'fill-color', GOOFY_COLORS.town);
          paint(id, 'fill-opacity', 0.6);
        } else if (/hospital|school/.test(id)) {
          paint(id, 'fill-color', GOOFY_COLORS.town);
        } else if (id === 'building') {
          paint(id, 'fill-color', GOOFY_COLORS.building);
          paint(id, 'fill-outline-color', GOOFY_COLORS.ink);
        } else if (/aeroway/.test(id)) {
          hide(id);
        }
        break;
      case 'fill-extrusion':
        paint(id, 'fill-extrusion-color', GOOFY_COLORS.building);
        paint(id, 'fill-extrusion-opacity', 0.85);
        break;
      case 'line': {
        if (/waterway/.test(id)) {
          paint(id, 'line-color', GOOFY_COLORS.river);
          paint(
            id,
            'line-width',
            ramp([
              [8, 0.8],
              [11, 1.6],
              [14, 3],
              [18, 8],
            ]),
          );
          if (/tunnel|other/.test(id)) from(id, 12, max);
        } else if (id === 'boundary_2') {
          layout(id, 'line-cap', 'round');
          paint(id, 'line-color', GOOFY_COLORS.ink);
          paint(id, 'line-opacity', 0.75);
          paint(
            id,
            'line-width',
            ramp([
              [3, 1.2],
              [6, 2.2],
              [12, 4],
            ]),
          );
          paint(id, 'line-dasharray', [2, 1.6]);
        } else if (/boundary/.test(id)) {
          layout(id, 'line-cap', 'round');
          paint(id, 'line-color', GOOFY_COLORS.lilac);
          paint(id, 'line-opacity', 0.7);
          paint(
            id,
            'line-width',
            ramp([
              [5, 1],
              [8, 1.6],
              [12, 2.6],
            ]),
          );
          paint(id, 'line-dasharray', [0.1, 2.2]);
        } else if (/rail/.test(id)) {
          from(id, 11, max);
          paint(id, 'line-color', GOOFY_COLORS.inkSoft);
        } else if (/aeroway|path_pedestrian|park_outline/.test(id)) {
          hide(id);
        } else if (/^(road|bridge|tunnel)_/.test(id)) {
          const road = ROADS.find((r) => r.match.test(id));
          if (!road) break;
          const isCasing = /casing/.test(id);
          const minzoom = /^tunnel_/.test(id) ? Math.max(road.minzoom, 12) : road.minzoom;
          from(id, Math.max(minzoom, layer.minzoom ?? 0), max);
          layout(id, 'line-cap', 'round');
          layout(id, 'line-join', 'round');
          if (isCasing) {
            paint(id, 'line-color', GOOFY_COLORS.ink);
            paint(id, 'line-opacity', ['interpolate', ['linear'], ['zoom'], 6, 0.35, 10, 0.75, 14, 0.9]);
            paint(id, 'line-width', ramp(casing(road.width)));
            paint(id, 'line-dasharray', undefined);
          } else {
            paint(id, 'line-color', road.color);
            paint(id, 'line-width', ramp(road.width));
            paint(id, 'line-opacity', 1);
          }
        }
        break;
      }
      case 'symbol': {
        if (/poi|housenumber|shield|airport|aerodrome|one_way|highway-name-path|highway-name-minor/.test(id)) {
          hide(id);
          break;
        }
        const watery = /water/.test(id);
        layout(id, 'text-font', [watery ? 'Noto Sans Italic' : 'Noto Sans Bold']);
        paint(id, 'text-color', watery ? GOOFY_COLORS.water : GOOFY_COLORS.ink);
        paint(id, 'text-halo-color', GOOFY_COLORS.paper);
        paint(id, 'text-halo-width', 2.4);
        paint(id, 'text-halo-blur', 0);
        if (/country/.test(id)) {
          layout(id, 'text-letter-spacing', 0.04);
          paint(id, 'text-color', GOOFY_COLORS.inkSoft);
        }
        break;
      }
    }
  }

  // Ink coastline (and lake shore), plus a dashed ripple line in the water, like a sticker cut-out.
  const ids = layers.map((l) => l.id);
  const afterWater = ids[ids.indexOf('water') + 1];
  if (ids.includes('water')) {
    attempt(() =>
      map.addLayer(
        {
          id: 'goofy-ripple',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          // Only the sea: on ponds and rivers the ripple is noise. A positive offset is inside the polygon.
          filter: ['all', ['!=', ['get', 'brunnel'], 'tunnel'], ['==', ['get', 'class'], 'ocean']],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': GOOFY_COLORS.ripple,
            'line-width': ramp([
              [3, 1],
              [8, 1.6],
              [14, 2.4],
            ]),
            'line-offset': ramp([
              [3, 4],
              [8, 6],
              [14, 9],
            ]),
            'line-dasharray': [2, 2.5],
            'line-opacity': 0.9,
          },
        },
        afterWater,
      ),
    );
    attempt(() =>
      map.addLayer(
        {
          id: 'goofy-coast',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'water',
          filter: ['!=', ['get', 'brunnel'], 'tunnel'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': GOOFY_COLORS.ink,
            // The sea coast gets a thick ink outline. Lakes, rivers and ponds get a thin one, or they turn into ink blobs.
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              3,
              ['match', ['get', 'class'], 'ocean', 1, 0.4],
              6,
              ['match', ['get', 'class'], 'ocean', 1.8, 0.6],
              10,
              ['match', ['get', 'class'], 'ocean', 2.4, 1],
              14,
              ['match', ['get', 'class'], 'ocean', 3, 1.6],
            ],
            'line-opacity': ['match', ['get', 'class'], 'ocean', 0.85, 0.55],
          },
        },
        afterWater,
      ),
    );
  }

  // The jokes go under the first place label, so real names win the label collisions.
  const firstLabel = layers.find((l) => l.type === 'symbol' && /^label_/.test(l.id))?.id;
  attempt(() => {
    const cloud = cloudImage();
    if (!cloud || map.hasImage('goofy-cloud')) return;
    map.addImage('goofy-cloud', cloud, { pixelRatio: 1.4 });
  });
  attempt(() => {
    map.addSource('goofy-deco', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [
          ...CLOUDS.map((at) => ({
            type: 'Feature' as const,
            properties: { cloud: true },
            geometry: { type: 'Point' as const, coordinates: at },
          })),
          ...SEA_NOTES.map((n) => ({
            type: 'Feature' as const,
            properties: { text: n.text, rotate: n.rotate },
            geometry: { type: 'Point' as const, coordinates: n.at },
          })),
        ],
      },
    });
  });
  attempt(() => {
    if (!map.hasImage('goofy-cloud')) return;
    map.addLayer(
      {
        id: 'goofy-clouds',
        type: 'symbol',
        source: 'goofy-deco',
        maxzoom: 9,
        filter: ['has', 'cloud'],
        layout: {
          'icon-image': 'goofy-cloud',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: {
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.9, 9, 0],
        },
      },
      firstLabel,
    );
  });
  attempt(() =>
    map.addLayer(
      {
        id: 'goofy-sea-notes',
        type: 'symbol',
        source: 'goofy-deco',
        minzoom: 3,
        maxzoom: 8,
        filter: ['has', 'text'],
        layout: {
          'text-field': ['get', 'text'],
          'text-font': ['Noto Sans Italic'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 7, 16],
          'text-rotate': ['get', 'rotate'],
          'text-letter-spacing': 0.06,
          'text-max-width': 8,
        },
        paint: {
          'text-color': GOOFY_COLORS.water,
          'text-halo-color': GOOFY_COLORS.paper,
          'text-halo-width': 2,
          'text-opacity': 0.85,
        },
      },
      firstLabel,
    ),
  );
}

/** Route layers: a white casing, a dotted line for the rest of the route and a solid line for the part flown. */
export function addRouteLayers(map: maplibregl.Map, remaining: string, flown: string): void {
  map.addLayer({
    id: `${flown}-casing`,
    type: 'line',
    source: flown,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#ffffff',
      'line-width': ['+', ['get', 'width'], 4],
      'line-opacity': ['get', 'opacity'],
    },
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
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['get', 'width'],
      'line-opacity': ['get', 'opacity'],
    },
  });
}
