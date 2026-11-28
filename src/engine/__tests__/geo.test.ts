import { describe, expect, it } from 'vitest';
import {
  decimate,
  greatCirclePath,
  haversineKm,
  indexPath,
  nearestTown,
  pathLengthKm,
  placeLabel,
  positionAtKm,
  scenicPath,
  slicePath,
} from '../geo';
import { CAMBRIDGE, EDINBURGH, NYC } from './helpers';

describe('geo', () => {
  it('great-circle path keeps endpoints and length ~ haversine', () => {
    const p = greatCirclePath(CAMBRIDGE, EDINBURGH);
    expect(p[0]).toEqual(CAMBRIDGE);
    expect(p[p.length - 1]).toEqual(EDINBURGH);
    const direct = haversineKm(CAMBRIDGE, EDINBURGH);
    expect(direct).toBeGreaterThan(400);
    expect(direct).toBeLessThan(500);
    expect(pathLengthKm(p)).toBeCloseTo(direct, 0);
  });

  it('transatlantic is ~5000+ km', () => {
    const km = pathLengthKm(greatCirclePath(CAMBRIDGE, NYC));
    expect(km).toBeGreaterThan(5200);
    expect(km).toBeLessThan(5600);
  });

  it('positionAtKm: endpoints, clamp, monotone progress', () => {
    const idx = indexPath(greatCirclePath(CAMBRIDGE, EDINBURGH));
    const s = positionAtKm(idx, 0);
    const e = positionAtKm(idx, idx.totalKm + 100);
    expect([s.lng, s.lat]).toEqual(CAMBRIDGE);
    expect(e.lat).toBeCloseTo(EDINBURGH[1], 6);
    let prev = 0;
    for (let k = 0; k <= idx.totalKm; k += 10) {
      const p = positionAtKm(idx, k);
      const d = haversineKm(CAMBRIDGE, [p.lng, p.lat]);
      expect(d).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = d;
    }
    // heading broadly north
    const b = positionAtKm(idx, 100).bearing;
    expect(b > 300 || b < 30).toBe(true);
  });

  it('indexPath is cached', () => {
    const p = greatCirclePath(CAMBRIDGE, EDINBURGH);
    expect(indexPath(p)).toBe(indexPath(p));
  });

  it('slicePath lengths add up', () => {
    const idx = indexPath(greatCirclePath(CAMBRIDGE, EDINBURGH));
    const a = pathLengthKm(slicePath(idx, 0, 120));
    const b = pathLengthKm(slicePath(idx, 120, idx.totalKm));
    expect(a + b).toBeCloseTo(idx.totalKm, 3);
    expect(a).toBeCloseTo(120, 3);
  });

  it('scenic path leaves the straight line but ends at the same points', () => {
    const s = scenicPath(CAMBRIDGE, EDINBURGH, 0.2, 1);
    expect(s[0][0]).toBeCloseTo(CAMBRIDGE[0], 9);
    expect(s[s.length - 1][1]).toBeCloseTo(EDINBURGH[1], 9);
    expect(pathLengthKm(s)).toBeGreaterThan(haversineKm(CAMBRIDGE, EDINBURGH));
  });

  it('decimate caps points and keeps endpoints', () => {
    const p = greatCirclePath(CAMBRIDGE, NYC, 500);
    const d = decimate(p, 150);
    expect(d.length).toBe(150);
    expect(d[0]).toEqual(p[0]);
    expect(d[149]).toEqual(p[p.length - 1]);
  });

  it('nearest town / sea label', () => {
    const towns = [{ name: 'Peterborough', lat: 52.57, lng: -0.24 }];
    expect(placeLabel(towns, [-0.2, 52.6])).toBe('over Peterborough');
    expect(placeLabel(towns, [-30, 50])).toBe('over the Atlantic');
    expect(nearestTown(towns, [-30, 50])).toBeNull();
    expect(placeLabel(towns, [3, 53])).toBe('over the North Sea');
    expect(placeLabel(towns, [-1, 57.5])).toBe('over the North Sea');
    expect(placeLabel(towns, [-8, 52])).toBe('over the Atlantic');
    expect(placeLabel([], [-30, 50])).toBe('in the middle of nowhere');
  });
});
