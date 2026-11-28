import { describe, expect, it } from 'vitest';
import { effectiveEnd, kmAt, positionAt, wasIntercepted } from '../position';
import type { Flight } from '../types';
import { flight } from './helpers';

describe('position', () => {
  it('effectiveEnd uses the intercept child caught time', () => {
    const f = flight({ id: 't' });
    const caught = { ...flight({ id: 'c', kind: 'intercept' }), parentFlightId: 't', caughtAt: f.departsAt + 3_600_000 } as Flight;
    const escaped = { ...caught, id: 'c2', caughtAt: null } as Flight;
    expect(effectiveEnd(f, [])).toBe(f.arrivesAt);
    expect(effectiveEnd(f, [escaped])).toBe(f.arrivesAt);
    expect(effectiveEnd(f, [caught])).toBe(caught.caughtAt);
    expect(wasIntercepted(f, [caught])).toBe(true);
    expect(wasIntercepted(f, [escaped])).toBe(false);
  });

  it('intercepted flights freeze at the catch point', () => {
    const f = flight({ id: 't' });
    const end = f.departsAt + 2 * 3_600_000;
    const at = kmAt(f, end).km;
    const after = positionAt(f, end + 5 * 3_600_000, end);
    expect(after.state).toBe('intercepted');
    expect(after.km).toBeCloseTo(at, 9);
    expect(positionAt(f, end - 1000, end).state).not.toBe('intercepted');
  });

  it('handles zero-duration timelines', () => {
    const f = { ...flight({ id: 'z' }), timeline: [], arrivesAt: 0 } as Flight;
    expect(kmAt(f, f.departsAt + 10).km).toBe(0);
  });
});
