import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// design/README.md "Icons": the UI uses the line icons of Icon.tsx, never emoji. This covers the
// engine labels and the copy too, because they reach the screen. Tests can contain emoji (user text).
const SRC = join(__dirname, '..', '..');
const EMOJI = /\p{Extended_Pictographic}/u;
const unescape = (s: string) => s.replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : sourceFiles(p);
    return /\.(ts|tsx|css)$/.test(name) ? [p] : [];
  });
}

describe('no emoji in the UI source', () => {
  it('has no emoji character or \\u{…} emoji escape outside the tests', () => {
    const hits = sourceFiles(SRC).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ line: unescape(line), at: `${relative(SRC, file)}:${i + 1}` }))
        .filter(({ line }) => EMOJI.test(line))
        .map(({ at, line }) => `${at}: ${line.trim()}`),
    );
    expect(hits).toEqual([]);
  });
});
