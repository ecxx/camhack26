// Record real Open-Meteo responses as fixtures (TRACKER D1). Public APIs only, no key, no database.
//
//   npx tsx scripts/record-fixtures.ts                 record all routes + a rainy Cambridge-Edinburgh
//   npx tsx scripts/record-fixtures.ts --no-rainy      forecast fixtures only
//   npx tsx scripts/record-fixtures.ts --rainy-only    only search the archive for a rainy day
//   npx tsx scripts/record-fixtures.ts --days 90       how far back the rain search looks (default 60)
//
// Forecast fixtures: 5 sample points per route, hourly wind + precipitation, timeformat=unixtime,
// 72 hours. The app re-bases hour 0 to "now", so they never go stale.
// Rainy fixture: a real recorded rainy period from the archive API, cut so hour 0 is the start of
// the rain. Same JSON shape as the forecast fixtures.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildFlight, type PigeonSpec } from '../src/engine';
import { toWeatherPoints } from '../src/api/openMeteoParse';
import { FIXTURE_DIR, ROUTES, TOWNS, homeOf, routeSamplePoints } from './lib/demo';

const HOURLY = 'wind_speed_10m,wind_direction_10m,precipitation';

interface OmLoc {
  latitude: number;
  longitude: number;
  hourly: Record<string, number[]> & { time: number[] };
  [k: string]: unknown;
}

async function getJson(url: string): Promise<OmLoc[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as OmLoc | OmLoc[];
  return Array.isArray(json) ? json : [json];
}

const coordParams = (pts: readonly [number, number][]) =>
  `latitude=${pts.map((p) => p[1].toFixed(4)).join(',')}&longitude=${pts.map((p) => p[0].toFixed(4)).join(',')}`;

async function recordForecast(routeId: string) {
  const route = ROUTES.find((r) => r.id === routeId)!;
  const pts = routeSamplePoints(route);
  const url =
    `https://api.open-meteo.com/v1/forecast?${coordParams(pts)}&hourly=${HOURLY}` +
    `&wind_speed_unit=kmh&timeformat=unixtime&timezone=GMT&forecast_days=3`;
  const locs = await getJson(url);
  const total = locs.map((l) => l.hourly.precipitation.reduce((s, x) => s + (x ?? 0), 0));
  writeFileSync(resolve(FIXTURE_DIR, `${routeId}.json`), JSON.stringify(locs) + '\n');
  console.log(`forecast  ${routeId.padEnd(22)} ${locs.length} points, ${locs[0].hourly.time.length} h, rain per point (mm, 72 h): ${total.map((x) => x.toFixed(1)).join(' ')}`);
}

const probe: PigeonSpec = { id: null, personality: 'loyal', baseSpeedKmh: 80, fedAt: 0 };

/** Engine rain figures for a Cambridge-Edinburgh flight that starts at hour 0 of these locations. */
function probeRain(locs: OmLoc[]) {
  const cam = homeOf('cam');
  const edi = homeOf('edi');
  const weather = toWeatherPoints(locs, [], 0);
  const f = buildFlight({
    id: 'rain-probe',
    kind: 'delivery',
    pigeon: probe,
    origin: cam,
    dest: edi,
    departsAt: 0,
    chars: 60,
    weather,
    weatherBaseMs: 0,
    towns: TOWNS,
    eventMult: 0, // no random events: only the weather changes the result
  });
  const storm = f.timeline.some((s) => s.event === 'storm');
  return { rainMm: f.rainMm, damage: f.damage, storm, hours: (f.arrivesAt - f.departsAt) / 3_600_000 };
}

async function recordRainy(days: number) {
  const pts = routeSamplePoints(ROUTES[0]);
  const end = new Date(Date.now() - 7 * 86_400_000); // the archive lags about 5 days
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const cands: { chunk: OmLoc[]; h: number; rainMm: number; damage: number; storm: boolean; hours: number; mean: number }[] = [];
  // The archive API is flaky on long ranges and on the newest days: ask for 10-day chunks, retry, skip a failed chunk.
  for (let from = days; from > 0; from -= 10) {
    const a = new Date(end.getTime() - from * 86_400_000);
    const b = new Date(Math.min(end.getTime(), a.getTime() + 9 * 86_400_000));
    const url =
      `https://archive-api.open-meteo.com/v1/archive?${coordParams(pts)}&start_date=${day(a)}&end_date=${day(b)}` +
      `&hourly=${HOURLY}&wind_speed_unit=kmh&timeformat=unixtime&timezone=GMT`;
    let chunk: OmLoc[] | null = null;
    for (let attempt = 0; attempt < 3 && !chunk; attempt++) {
      try {
        chunk = await getJson(url);
      } catch (e) {
        if (attempt === 2) console.warn(`skip ${day(a)}..${day(b)}: ${(e as Error).message.slice(0, 80)}`);
      }
    }
    if (!chunk) continue;
    const n = chunk[0].hourly.time.length;
    for (let h = 0; h + 72 <= n; h += 3) {
      const cut = cutLocations(chunk, h, 72);
      const r = probeRain(cut);
      // Mean precipitation over the first 8 h at all 5 points (mm/h): "steady rain along the route".
      const mean =
        cut.reduce((s, l) => s + l.hourly.precipitation.slice(0, 8).reduce((x, v) => x + (v ?? 0), 0), 0) / (8 * cut.length);
      cands.push({ chunk, h, ...r, mean });
    }
  }
  // Steady, not extreme: damage 0.12-0.30, no storm, rain at every point. Newest first.
  const good = cands.filter((c) => c.damage >= 0.12 && c.damage <= 0.3 && !c.storm && c.mean >= 0.25);
  const pool = good.length ? good : cands.filter((c) => !c.storm).sort((x, y) => y.damage - x.damage).slice(0, 5);
  const pick = [...pool].sort((x, y) => y.chunk[0].hourly.time[y.h] - x.chunk[0].hourly.time[x.h])[0];
  if (!pick) throw new Error('No rainy window found. Use --days 120.');
  const cut = cutLocations(pick.chunk, pick.h, 72);
  const t0 = cut[0].hourly.time[0];
  writeFileSync(resolve(FIXTURE_DIR, 'cambridge-edinburgh-rainy.json'), JSON.stringify(cut) + '\n');
  const perPoint = cut.map((l) => l.hourly.precipitation.slice(0, 8).reduce((s, x) => s + (x ?? 0), 0));
  console.log(
    `rainy     cambridge-edinburgh    hour 0 = ${new Date(t0 * 1000).toISOString()} (archive), ` +
      `rain first 8 h per point: ${perPoint.map((x) => x.toFixed(1)).join(' ')} mm, ` +
      `engine rainMm ${pick.rainMm.toFixed(2)}, damage ${pick.damage.toFixed(3)}, flight ${pick.hours.toFixed(1)} h` +
      ` (${good.length} good windows of ${cands.length})`,
  );
}

function cutLocations(all: OmLoc[], from: number, len: number): OmLoc[] {
  return all.map((l) => ({
    ...l,
    hourly: Object.fromEntries(Object.entries(l.hourly).map(([k, v]) => [k, v.slice(from, from + len)])) as OmLoc['hourly'],
  }));
}

async function main() {
  const args = process.argv.slice(2);
  const days = Number(args[args.indexOf('--days') + 1]) || 60;
  if (!args.includes('--rainy-only')) {
    for (const r of ROUTES) await recordForecast(r.id);
  }
  if (!args.includes('--no-rainy')) await recordRainy(days);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
