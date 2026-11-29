// Headless browser smoke test with WebGL (docs/HANDOFF-TESTS.md).
//
//   node scripts/browser-smoke.mjs [outDir]
//
// Needs: the dev server (`npm run dev`, default http://localhost:5173), Playwright with its
// Chromium build, and DEMO_PASSWORD in .env.seed.local. The password is never printed.
//
// WebGL: the default headless shell has no WebGL. `channel: 'chromium'` (new headless mode)
// plus SwiftShader gives WebGL 2, so MapLibre renders.
//
// Env: BASE_URL (default http://localhost:5173), WORLD (default rehearsal),
//      PLAYWRIGHT_DIR (a folder whose node_modules has `playwright`; default: this repo).
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(resolve(process.env.PLAYWRIGHT_DIR ?? '.') + '/');
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const WORLD = process.env.WORLD ?? 'rehearsal';
if (WORLD === 'main') throw new Error('Do not run the smoke test in the main world.');
const OUT = process.argv[2] ?? join(tmpdir(), 'crossed-wings-smoke');
mkdirSync(OUT, { recursive: true });

/** Reads .env.seed.local like dotenv: strips one pair of surrounding quotes. */
function readEnv(path) {
  const out = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.includes('=') || line.trimStart().startsWith('#')) continue;
    const key = line.slice(0, line.indexOf('=')).trim();
    out[key] = line.slice(line.indexOf('=') + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

export const LAUNCH = { headless: true, channel: 'chromium', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] };

const env = readEnv('.env.seed.local');
const browser = await chromium.launch(LAUNCH);
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
const page = await ctx.newPage();
const problems = [];
const watch = (p, tag) => {
  p.on('console', (m) => m.type() === 'error' && problems.push(`[${tag} console] ${m.text().slice(0, 200)}`));
  p.on('pageerror', (e) => problems.push(`[${tag} pageerror] ${e.message.slice(0, 200)}`));
};
watch(page, 'director');

// 1. WebGL is available.
await page.goto('about:blank');
const gl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
console.log('webgl2:', gl);

// 2. Sign in as harriet (the director, key cam). `?world=` is kept in sessionStorage per tab, so pass it on the first URL of each tab.
await page.goto(`${BASE}/secrets/users?world=${WORLD}`);
await page.fill('input[type=password]', env.DEMO_PASSWORD ?? '');
await page.click('button:has-text("@harriet")');
await page.waitForSelector('text=Now: @harriet', { timeout: 15000 });
console.log('signed in: harriet');

// 3. Director, live flights.
await page.goto(`${BASE}/secrets/director?world=${WORLD}`);
await page.click('button:has-text("Live flights")');
await page.waitForTimeout(6000);
console.log('map canvases:', await page.$$eval('canvas.maplibregl-canvas', (cs) => cs.map((c) => `${c.width}x${c.height}`)));
console.log('flight count:', (await page.innerText('body')).match(/Live flights \((\d+)\)/)?.[1] ?? 'none');
await page.screenshot({ path: join(OUT, 'director-live.png') });

// 4. Sky page.
await page.goto(`${BASE}/sky?world=${WORLD}`);
await page.waitForTimeout(5000);
await page.screenshot({ path: join(OUT, 'sky.png') });

console.log(`problems: ${problems.length}`);
for (const p of [...new Set(problems)]) console.log('  ' + p);
console.log(`screenshots: ${OUT}`);
await browser.close();
