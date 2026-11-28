import { describe, expect, it } from 'vitest';
import { cyrb128, makeRng } from '../rng';

describe('rng', () => {
  it('is deterministic per (seed, stream)', () => {
    const a = makeRng('abc', 'events');
    const b = makeRng('abc', 'events');
    expect(Array.from({ length: 5 }, a.next)).toEqual(Array.from({ length: 5 }, b.next));
  });

  it('sub-streams are independent', () => {
    expect(makeRng('abc', 'events').next()).not.toBe(makeRng('abc', 'smudge').next());
    // drawing from one stream does not shift another
    const s1 = makeRng('abc', 'smudge');
    const first = s1.next();
    const e = makeRng('abc', 'events');
    for (let i = 0; i < 10; i++) e.next();
    expect(makeRng('abc', 'smudge').next()).toBe(first);
  });

  it('stays in range and has a sane mean', () => {
    const r = makeRng('mean');
    let sum = 0;
    for (let i = 0; i < 10_000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 10_000).toBeGreaterThan(0.48);
    expect(sum / 10_000).toBeLessThan(0.52);
  });

  it('golden values (bit-exact across engines)', () => {
    expect(cyrb128('pigeon')).toEqual(cyrb128('pigeon'));
    expect(makeRng('pigeon', 'x').next()).toMatchInlineSnapshot(`0.1817445568740368`);
  });

  it('helpers respect bounds', () => {
    const r = makeRng('h');
    for (let i = 0; i < 200; i++) {
      const n = r.int(3, 5);
      expect(n >= 3 && n <= 5).toBe(true);
      const x = r.range(10, 20);
      expect(x >= 10 && x < 20).toBe(true);
    }
    expect(r.pick(['a'])).toBe('a');
  });
});
