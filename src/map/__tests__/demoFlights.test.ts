import { describe, expect, it } from 'vitest';
import { buildDemoWorld } from '../demoFlights';

describe('buildDemoWorld', () => {
  it('has an intercept that catches its target and a return flight', () => {
    const { flights } = buildDemoWorld(1_800_000_000_000);
    const chaser = flights.find((r) => r.flight.kind === 'intercept')!.flight;
    expect(chaser.caughtAt).toBeGreaterThan(chaser.departsAt);
    expect(chaser.parentFlightId).toBe('demo-target');
    expect(flights.some((r) => r.flight.kind === 'return')).toBe(true);
    expect(flights.length).toBeGreaterThanOrEqual(5);
  });
});
