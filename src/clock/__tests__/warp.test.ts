import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { applyClockRow, getClock, now, type ClockRow } from '../clock';
import { warpClockTo } from '../sync';

const HOUR = 3_600_000;

/** A fake server with set_clock (the SQL of 0002_rls.sql) and a fixed one-way latency. */
function fakeServer(latencyMs: number, start: ClockRow) {
  let row = { ...start, anchor_real: Number(start.anchor_real), anchor_virtual: Number(start.anchor_virtual) };
  const mults: number[] = [];
  const rpc = vi.fn(async (name: string, args: { p_mult: number; p_world: string }) => {
    expect(name).toBe('set_clock');
    vi.setSystemTime(Date.now() + latencyMs);
    const sn = Date.now();
    const v = row.anchor_virtual + Math.floor((sn - row.anchor_real) * row.mult);
    row = { world_id: args.p_world, anchor_real: sn, anchor_virtual: v, mult: args.p_mult };
    mults.push(args.p_mult);
    vi.setSystemTime(Date.now() + latencyMs);
    return { data: { ...row }, error: null };
  });
  return { sb: { rpc } as unknown as SupabaseClient, mults, row: () => row };
}

/** A wait that moves the fake clock. */
const wait = async (ms: number) => {
  vi.setSystemTime(Date.now() + ms);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_800_000_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('warpClockTo', () => {
  it('warps the server clock forward to just after the target, then 1x', async () => {
    const start: ClockRow = { world_id: 'rehearsal', anchor_real: Date.now(), anchor_virtual: Date.now(), mult: 1 };
    applyClockRow(start);
    const server = fakeServer(80, start);
    const target = now() + 7 * HOUR + 12 * 60_000;
    await warpClockTo(server.sb, target, { wait });
    const end = server.row();
    expect(end.mult).toBe(1);
    expect(getClock().mult).toBe(1);
    expect(end.anchor_virtual).toBeGreaterThanOrEqual(target);
    // Just after: well under 1% of the jump.
    expect(end.anchor_virtual - target).toBeLessThan(0.01 * 7 * HOUR);
    // The first pass takes about 4 s of real time: mult = jump / 4 s.
    expect(server.mults[0]).toBe(Math.ceil((target - Number(start.anchor_virtual) - 80) / 4000));
    expect(server.mults.at(-1)).toBe(1);
  });

  it('corrects a stop that came early with a slower pass', async () => {
    const start: ClockRow = { world_id: 'rehearsal', anchor_real: Date.now(), anchor_virtual: Date.now(), mult: 1 };
    applyClockRow(start);
    const server = fakeServer(50, start);
    const target = now() + 3 * HOUR;
    // A wait that ends 300 ms early (a timer that fires too soon).
    await warpClockTo(server.sb, target, { wait: (ms) => wait(Math.max(0, ms - 300)) });
    // At most a second short (1x then gets there), and never far past.
    expect(server.row().anchor_virtual).toBeGreaterThanOrEqual(target - 1000);
    expect(server.row().anchor_virtual - target).toBeLessThan(0.01 * 3 * HOUR);
    expect(server.row().mult).toBe(1);
    expect(server.mults.length).toBeGreaterThan(2);
    expect(server.mults[2]).toBeLessThan(server.mults[0]);
  });

  it('never moves time back: a target in the past only sets 1x', async () => {
    const start: ClockRow = { world_id: 'rehearsal', anchor_real: Date.now(), anchor_virtual: Date.now(), mult: 600 };
    applyClockRow(start);
    const server = fakeServer(10, start);
    await warpClockTo(server.sb, now() - HOUR, { wait });
    expect(server.mults).toEqual([1]);
    expect(server.row().anchor_virtual).toBeGreaterThanOrEqual(start.anchor_virtual as number);
  });

  it('offline: a local jump to the target at 1x', async () => {
    applyClockRow({ anchor_real: Date.now(), anchor_virtual: Date.now(), mult: 60 });
    const target = now() + 2 * HOUR;
    await warpClockTo(null, target);
    expect(getClock().mult).toBe(1);
    expect(now()).toBeGreaterThanOrEqual(target);
    expect(now() - target).toBeLessThan(1000);
    // Not back.
    await warpClockTo(null, target - 5 * HOUR);
    expect(now()).toBeGreaterThanOrEqual(target);
  });
});
