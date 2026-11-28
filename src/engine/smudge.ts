import { makeRng } from './rng';

const BLOCK = '█';
const WORD = /[\p{L}\p{N}]+/gu;

/**
 * Rain damage (TECH 8.8). Pure and deterministic. `damage` (0..0.4) is the fraction of words affected;
 * exactly round(damage x wordCount) distinct words are picked with makeRng(seed, 'smudge').
 * A picked word becomes block characters of the same length (60%) or has two adjacent letters swapped (40%).
 * Whitespace and punctuation stay. Never store the result: compute it again each time.
 */
export function smudge(body: string, damage: number, seed: string): string {
  const d = Math.min(Math.max(Number.isFinite(damage) ? damage : 0, 0), 0.4);
  if (d <= 0) return body;
  const matches = [...body.matchAll(WORD)];
  const count = Math.min(matches.length, Math.round(d * matches.length));
  if (count === 0) return body;

  const rng = makeRng(seed, 'smudge');
  // Partial Fisher-Yates: the first `count` entries are the distinct picks.
  const order = matches.map((_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng.next() * (order.length - i));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const replacements = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const idx = order[i]!;
    const chars = [...matches[idx]![0]]; // code points: never split surrogate pairs
    const mask = rng.next() < 0.6;
    const at = rng.next(); // always drawn so the stream does not depend on the branch
    if (mask || chars.length < 2) {
      replacements.set(idx, BLOCK.repeat(chars.length));
    } else {
      const k = Math.min(chars.length - 2, Math.floor(at * (chars.length - 1)));
      [chars[k], chars[k + 1]] = [chars[k + 1]!, chars[k]!];
      replacements.set(idx, chars.join(''));
    }
  }
  let out = '';
  let last = 0;
  matches.forEach((m, i) => {
    const start = m.index!;
    out += body.slice(last, start) + (replacements.get(i) ?? m[0]);
    last = start + m[0].length;
  });
  return out + body.slice(last);
}
