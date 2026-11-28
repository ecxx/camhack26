import { describe, expect, it } from 'vitest';
import { smudge } from '../smudge';

const TEXT = 'Meet me at the station at noon, bring the umbrella! It is raining hard over Peterborough today.';
const words = (s: string) => s.match(/[\p{L}\p{N}█]+/gu) ?? [];
const changed = (a: string, b: string) => {
  const wa = a.split(/(\s+)/);
  const wb = b.split(/(\s+)/);
  return wa.filter((w, i) => w !== wb[i]).length;
};

describe('smudge', () => {
  it('is deterministic and does not mutate input', () => {
    const copy = String(TEXT);
    expect(smudge(TEXT, 0.3, 's1')).toBe(smudge(TEXT, 0.3, 's1'));
    expect(TEXT).toBe(copy);
  });

  it('damage 0 returns the body unchanged', () => {
    expect(smudge(TEXT, 0, 's1')).toBe(TEXT);
    expect(smudge('', 0.4, 's1')).toBe('');
  });

  it('affects exactly round(damage x words) words', () => {
    const n = words(TEXT).length;
    for (const d of [0.1, 0.15, 0.25, 0.4]) {
      for (const seed of ['a', 'b', 'c']) {
        const out = smudge(TEXT, d, seed);
        const a = words(TEXT);
        const b = words(out);
        expect(b.length).toBe(a.length);
        const diff = a.filter((w, i) => w !== b[i]).length;
        // a swap of two equal letters (e.g. "ll") leaves a word unchanged, so allow that
        expect(diff).toBeLessThanOrEqual(Math.round(d * n));
        expect(diff).toBeGreaterThanOrEqual(Math.round(d * n) - 3);
      }
    }
    expect(changed(TEXT, smudge(TEXT, 0.4, 'x'))).toBeGreaterThan(0);
  });

  it('masks with the same length and keeps whitespace and punctuation', () => {
    const out = smudge(TEXT, 0.4, 'mask');
    expect(out.replace(/[\p{L}\p{N}█]/gu, '')).toBe(TEXT.replace(/[\p{L}\p{N}]/gu, ''));
    expect([...out].length).toBe([...TEXT].length);
    expect(out).toContain('█');
  });

  it('one-character words are masked, never swapped', () => {
    const out = smudge('a b c d e f g h i j', 0.4, 'one');
    expect(out.split(' ').filter((w) => w === '█').length).toBe(4);
    expect(out.split(' ').filter((w) => w !== '█').length).toBe(6);
  });

  it('is safe with emoji and non-ASCII', () => {
    const t = 'café 🐦 naïve 😀😀 日本語 über Zürich 🌧️ ok';
    for (let i = 0; i < 40; i++) {
      const out = smudge(t, 0.4, `e${i}`);
      expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
      expect([...out].length).toBe([...t].length);
    }
  });

  it('different seeds differ', () => {
    const outs = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => smudge(TEXT, 0.3, s)));
    expect(outs.size).toBeGreaterThan(1);
  });
});
