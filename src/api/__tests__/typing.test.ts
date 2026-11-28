import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientForTests } from '../internal';
import { mergePings, resetTypingThrottleForTests, sendTypingPing } from '../typing';
import { fakeClient, pgError } from './fakeSupabase';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  resetTypingThrottleForTests();
});
afterEach(() => {
  vi.useRealTimers();
  setClientForTests(undefined);
});

describe('sendTypingPing', () => {
  it('sends one ping, throttles within 20 real seconds, then sends again', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }));
    setClientForTests(fake.client);
    await sendTypingPing('conv-1');
    await sendTypingPing('conv-1');
    vi.advanceTimersByTime(19_000);
    await sendTypingPing('conv-1');
    expect(fake.calls.filter((c) => c.op === 'insert')).toHaveLength(1);
    vi.advanceTimersByTime(1_500);
    await sendTypingPing('conv-1');
    const inserts = fake.calls.filter((c) => c.op === 'insert');
    expect(inserts).toHaveLength(2);
    expect(inserts[0].table).toBe('typing_pings');
    const payload = inserts[0].payload as { conversation_id: string; at: number };
    expect(payload.conversation_id).toBe('conv-1');
    expect(Number.isInteger(payload.at)).toBe(true);
  });

  it('throttles each conversation on its own', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }));
    setClientForTests(fake.client);
    await sendTypingPing('a');
    await sendTypingPing('b');
    expect(fake.calls.filter((c) => c.op === 'insert')).toHaveLength(2);
  });

  it('a failed ping does not use the throttle slot', async () => {
    let fail = true;
    const fake = fakeClient(() => (fail ? { data: null, error: pgError('42501') } : { data: null, error: null }));
    setClientForTests(fake.client);
    await expect(sendTypingPing('a')).rejects.toMatchObject({ code: 'forbidden' });
    fail = false;
    await sendTypingPing('a');
    expect(fake.calls.filter((c) => c.op === 'insert')).toHaveLength(2);
  });

  it('rejects offline', async () => {
    setClientForTests(null);
    await expect(sendTypingPing('a')).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('mergePings', () => {
  it('unions by id, newest first, same array when nothing is new', () => {
    const a = [{ id: 1, userId: 'u', at: 1 }];
    const merged = mergePings(a, [{ id: 2, userId: 'u', at: 2 }, { id: 1, userId: 'u', at: 1 }]);
    expect(merged.map((p) => p.id)).toEqual([2, 1]);
    expect(mergePings(merged, [{ id: 2, userId: 'u', at: 2 }])).toBe(merged);
  });

  it('keeps 50', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: i, userId: 'u', at: i }));
    expect(mergePings([], many)).toHaveLength(50);
  });
});
