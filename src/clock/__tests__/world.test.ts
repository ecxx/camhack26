import { describe, expect, it } from 'vitest';
import { isValidWorld, parseWorld } from '../sync';

describe('clock world', () => {
  it('defaults to main', () => {
    expect(parseWorld('', null)).toBe('main');
    expect(parseWorld('?x=1', null)).toBe('main');
  });
  it('reads ?world= from the URL', () => {
    expect(parseWorld('?world=rehearsal', null)).toBe('rehearsal');
    expect(parseWorld('?a=1&world=test_2-b', 'other')).toBe('test_2-b');
  });
  it('falls back to the stored id', () => {
    expect(parseWorld('', 'rehearsal')).toBe('rehearsal');
  });
  it('ignores invalid ids', () => {
    for (const bad of ['', 'UPPER', 'a b', 'x'.repeat(33), "a';drop", 'a/b']) {
      expect(isValidWorld(bad)).toBe(false);
      expect(parseWorld(`?world=${encodeURIComponent(bad)}`, null)).toBe('main');
    }
    expect(parseWorld('', 'BAD!')).toBe('main');
    expect(parseWorld('?world=BAD', 'ok')).toBe('ok');
  });
});
