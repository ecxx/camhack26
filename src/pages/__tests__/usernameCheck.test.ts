import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canLeaveNameStep, createUsernameChecker, USERNAME_CHECK_DELAY_MS, type UsernameCheckState } from '../usernameCheck';

/** A check whose answers the test resolves by hand. */
function manualCheck() {
  const pending: { name: string; resolve: (free: boolean) => void; reject: (e: unknown) => void }[] = [];
  const check = vi.fn(
    (name: string) =>
      new Promise<boolean>((resolve, reject) => {
        pending.push({ name, resolve, reject });
      }),
  );
  return { check, pending };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('createUsernameChecker', () => {
  let states: UsernameCheckState[];
  const last = () => states[states.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    states = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits the delay after the last key press, then checks once', async () => {
    const { check, pending } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('b', true);
    c.update('bo', true);
    c.update('bob', true);
    expect(last()).toBe('checking');
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS - 1);
    expect(check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('bob');
    pending[0].resolve(true);
    await flush();
    expect(last()).toBe('free');
  });

  it('reports taken', async () => {
    const { check, pending } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('cam', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    pending[0].resolve(false);
    await flush();
    expect(last()).toBe('taken');
  });

  it('ignores an old answer when a newer request exists', async () => {
    const { check, pending } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('cam', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    c.update('camille', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    expect(pending.map((p) => p.name)).toEqual(['cam', 'camille']);
    pending[1].resolve(true);
    await flush();
    pending[0].resolve(false); // late answer for "cam"
    await flush();
    expect(last()).toBe('free');
  });

  it('ignores an answer that arrives after a change during the delay', async () => {
    const { check, pending } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('cam', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    c.update('cami', true);
    pending[0].resolve(false);
    await flush();
    expect(last()).toBe('checking');
  });

  it('is idle for an invalid or empty name, and sends no request', async () => {
    const { check } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('b', false);
    expect(last()).toBe('idle');
    c.update('   ', true);
    expect(last()).toBe('idle');
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS * 2);
    expect(check).not.toHaveBeenCalled();
  });

  it('trims the name before the check', async () => {
    const { check } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('  bob ', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    expect(check).toHaveBeenCalledWith('bob');
  });

  it('gives unknown when the check fails', async () => {
    const { check, pending } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('bob', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    pending[0].reject(new Error('offline'));
    await flush();
    expect(last()).toBe('unknown');
  });

  it('dispose stops the timer and ignores open answers', async () => {
    const { check, pending } = manualCheck();
    const c = createUsernameChecker(check, (s) => states.push(s));
    c.update('bob', true);
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    c.update('bobby', true);
    c.dispose();
    await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS);
    expect(check).toHaveBeenCalledTimes(1);
    pending[0].resolve(true);
    await flush();
    expect(last()).toBe('checking');
  });
});

describe('canLeaveNameStep', () => {
  it('allows free and unknown only', () => {
    expect(canLeaveNameStep('free')).toBe(true);
    expect(canLeaveNameStep('unknown')).toBe(true);
    expect(canLeaveNameStep('taken')).toBe(false);
    expect(canLeaveNameStep('checking')).toBe(false);
    expect(canLeaveNameStep('idle')).toBe(false);
  });
});
