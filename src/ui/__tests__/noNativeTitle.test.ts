import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Tooltip.tsx: the app shows styled tooltips from `data-tip`. A `title` attribute on a DOM element (or an SVG
// <title>) shows the plain browser tooltip instead. A `title` prop on a component (Chip, StaffFrame) is fine.
const SRC = join(__dirname, '..', '..');
const DOM_TITLE = /<[a-z][a-zA-Z0-9]*\s(?:[^<>]|=>)*?\btitle=/g;
const SVG_TITLE = /<title>/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : sourceFiles(p);
    return name.endsWith('.tsx') ? [p] : [];
  });
}

describe('no native browser tooltips', () => {
  it('uses data-tip, not title, on DOM elements', () => {
    const hits = sourceFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return [...text.matchAll(DOM_TITLE), ...text.matchAll(SVG_TITLE)].map((m) => {
        const line = text.slice(0, (m.index ?? 0) + m[0].length).split('\n').length;
        return `${relative(SRC, file)}:${line}`;
      });
    });
    expect(hits).toEqual([]);
  });
});
