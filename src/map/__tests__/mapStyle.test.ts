import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { goofUpStyle, warmUpStyle } from '../mapStyle';

/** A fake map with a few liberty layers. Every setter throws, like a map with an unknown layer. */
function fakeMap(throws: boolean) {
  const layers = [
    { id: 'background', type: 'background' },
    { id: 'natural_earth', type: 'raster', maxzoom: 7 },
    { id: 'water', type: 'fill' },
    { id: 'road_motorway_casing', type: 'line', minzoom: 5 },
    { id: 'road_motorway', type: 'line', minzoom: 5 },
    { id: 'boundary_2', type: 'line' },
    { id: 'label_city', type: 'symbol' },
  ];
  const fail = (..._args: unknown[]) => {
    if (throws) throw new Error('no such layer');
  };
  const map = {
    getStyle: () => ({ layers }),
    setPaintProperty: vi.fn(fail),
    setLayoutProperty: vi.fn(fail),
    setLayerZoomRange: vi.fn(fail),
    addLayer: vi.fn(fail),
    addSource: vi.fn(fail),
    addImage: vi.fn(fail),
    hasImage: vi.fn(() => false),
  };
  return map;
}

describe('goofUpStyle', () => {
  it('never throws, even when every style change fails', () => {
    const map = fakeMap(true);
    expect(() => warmUpStyle(map as unknown as maplibregl.Map)).not.toThrow();
    expect(() => goofUpStyle(map as unknown as maplibregl.Map)).not.toThrow();
  });

  it('adds the ink coast under the labels and hides the shaded relief', () => {
    const map = fakeMap(false);
    goofUpStyle(map as unknown as maplibregl.Map);
    const added = map.addLayer.mock.calls.map(([layer, before]) => [(layer as { id: string }).id, before]);
    expect(added).toContainEqual(['goofy-coast', 'road_motorway_casing']);
    expect(added).toContainEqual(['goofy-sea-notes', 'label_city']);
    expect(map.setLayoutProperty).toHaveBeenCalledWith('natural_earth', 'visibility', 'none');
    expect(map.setLayerZoomRange).toHaveBeenCalledWith('road_motorway', 6, 24);
  });
});
