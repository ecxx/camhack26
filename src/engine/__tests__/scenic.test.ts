import { describe, expect, it } from 'vitest';
import { haversineKm, pathLengthKm, scenicRoute } from '../geo';
import { makeRng } from '../rng';
import { drawScenicWaypoints } from '../timeline';
import { CAMBRIDGE, EDINBURGH, NYC, flight, pigeon } from './helpers';

const scenicFlight = () => {
  for (let i = 0; i < 200; i++) {
    const f = flight({ id: `sc${i}`, pigeon: pigeon('showoff') });
    if (f.distanceKm > haversineKm(CAMBRIDGE, EDINBURGH) * 1.02) return f;
  }
  throw new Error('no scenic flight found');
};

describe('scenic routes', () => {
  it('draws 1 to 3 waypoints, each offset up to 25%', () => {
    const counts = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const w = drawScenicWaypoints(makeRng(`wp${i}`, 'scenic'));
      expect(w.length).toBeGreaterThanOrEqual(1);
      expect(w.length).toBeLessThanOrEqual(3);
      for (const x of w) expect(x.frac).toBeLessThanOrEqual(0.25);
      counts.add(w.length);
    }
    expect(counts.size).toBe(3);
  });

  it('is deterministic and starts and ends at origin and destination', () => {
    const a = scenicFlight();
    const b = flight({ id: a.id, pigeon: pigeon('showoff') });
    expect(JSON.stringify(a.path)).toBe(JSON.stringify(b.path));
    expect(a.path[0]).toEqual(CAMBRIDGE);
    expect(a.path[a.path.length - 1]).toEqual(EDINBURGH);
    expect(a.distanceKm).toBeCloseTo(pathLengthKm(a.path), 6);
  });

  it('keeps at most 150 points, also intercontinental', () => {
    for (const dest of [EDINBURGH, NYC]) {
      for (let i = 0; i < 40; i++) {
        const f = flight({ id: `cap${i}`, dest, pigeon: pigeon('showoff') });
        expect(f.path.length).toBeLessThanOrEqual(150);
        expect(f.path[f.path.length - 1]).toEqual(dest);
      }
    }
  });

  it('builds one Bezier leg per gap between points', () => {
    const p = scenicRoute(CAMBRIDGE, NYC, [
      { t: 0.33, frac: 0.2, side: 1 },
      { t: 0.66, frac: 0.2, side: -1 },
    ]);
    expect(p.length).toBe(3 * 30 + 1);
    expect(p[0]).toEqual(CAMBRIDGE);
    expect(p[p.length - 1]).toEqual(NYC);
  });
});
