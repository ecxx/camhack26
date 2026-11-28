import { describe, expect, it } from 'vitest';
import { hatchPersonality, wildPersonality, type Personality } from '..';

const ALL: Personality[] = ['lazy', 'showoff', 'loyal', 'chaotic'];

describe('wildPersonality', () => {
  it('is pure and always a known personality', () => {
    expect(wildPersonality('lure-1')).toBe(wildPersonality('lure-1'));
    for (let i = 0; i < 50; i++) expect(ALL).toContain(wildPersonality(`lure-${i}`));
  });
  it('gives all four personalities over many ids', () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => wildPersonality(`lure-${i}`)));
    expect(seen.size).toBe(4);
  });
});

describe('hatchPersonality', () => {
  it('is pure', () => {
    expect(hatchPersonality('egg-1', 'loyal')).toBe(hatchPersonality('egg-1', 'loyal'));
  });
  it('inherits the parent personality about 80% of the time', () => {
    const n = 4000;
    let same = 0;
    for (let i = 0; i < n; i++) if (hatchPersonality(`egg-${i}`, 'showoff') === 'showoff') same++;
    // 0.8 inherit + 0.2 x 0.25 random match = 0.85
    expect(same / n).toBeGreaterThan(0.81);
    expect(same / n).toBeLessThan(0.89);
  });
});
