import { describe, expect, it } from 'vitest';
import { jetlagUntil, offsetHoursBetween } from '../jetlag';

const H = 3_600_000;

describe('offsetHoursBetween', () => {
  it('is 0 for the same zone and for an unknown zone', () => {
    expect(offsetHoursBetween('Europe/London', 'Europe/London', Date.UTC(2026, 5, 1))).toBe(0);
    expect(offsetHoursBetween('Europe/London', 'Not/AZone', Date.UTC(2026, 5, 1))).toBe(0);
  });
  it('is 5 h London to New York in winter and in summer', () => {
    expect(offsetHoursBetween('Europe/London', 'America/New_York', Date.UTC(2026, 0, 15, 12))).toBe(5);
    expect(offsetHoursBetween('America/New_York', 'Europe/London', Date.UTC(2026, 6, 15, 12))).toBe(5);
  });
  it('handles DST: the gap is 4 h while the US is on summer time and the UK is not', () => {
    // 2026: US DST starts 8 March, UK DST starts 29 March.
    expect(offsetHoursBetween('Europe/London', 'America/New_York', Date.UTC(2026, 2, 15, 12))).toBe(4);
    expect(offsetHoursBetween('Europe/London', 'America/New_York', Date.UTC(2026, 2, 31, 12))).toBe(5);
  });
  it('handles a half-hour zone and fractional times', () => {
    expect(offsetHoursBetween('Asia/Kolkata', 'Europe/London', Date.UTC(2026, 0, 15, 12) + 123)).toBe(5.5);
  });
});

describe('jetlagUntil', () => {
  it('is 0 below 2 h', () => {
    expect(jetlagUntil(1000, 1)).toBe(0);
    expect(jetlagUntil(1000, 0)).toBe(0);
  });
  it('adds 2 h per hour crossed from 2 h up', () => {
    expect(jetlagUntil(1000, 2)).toBe(1000 + 4 * H);
    expect(jetlagUntil(1000, 5)).toBe(1000 + 10 * H);
  });
});
