import { describe, expect, it } from 'vitest';
import { groundSpeed, windEffect } from '../wind';

describe('groundSpeed', () => {
  it('calm air = airspeed', () => {
    expect(groundSpeed(80, 0, 0, 90)).toBeCloseTo(80, 6);
  });

  it('tailwind adds, headwind subtracts', () => {
    // Flying east (090). Wind FROM west (270) pushes east: tailwind.
    expect(groundSpeed(80, 20, 270, 90)).toBeCloseTo(100, 6);
    // Wind FROM east (090): headwind.
    expect(groundSpeed(80, 20, 90, 90)).toBeCloseTo(60, 6);
  });

  it('crosswind crabs: ground = sqrt(V^2 - cross^2)', () => {
    // Flying north, wind from the west: pure crosswind.
    expect(groundSpeed(80, 40, 270, 0)).toBeCloseTo(Math.sqrt(80 * 80 - 40 * 40), 6);
  });

  it('floors at 5 km/h and flags crosswind >= airspeed', () => {
    const r = windEffect(30, 60, 270, 0);
    expect(r.groundKmh).toBe(5);
    expect(r.stalledByCrosswind).toBe(true);
    expect(groundSpeed(30, 100, 90, 90)).toBe(5);
  });

  it('caps at 140 km/h', () => {
    expect(groundSpeed(80, 120, 270, 90)).toBe(140);
  });
});
