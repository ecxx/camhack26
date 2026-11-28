// Seed search for the demo (TRACKER D2). Deterministic: engine + recorded fixtures, no network, no database.
//
//   npx tsx scripts/rig-seeds.ts            writes scripts/rigged-seeds.json
//   npx tsx scripts/rig-seeds.ts --check    searches again and checks that the file is up to date
//
// What it finds (TECH.md section 10):
//   1. intercept      a TARGET seed with an early Greggs stall. A chaser that starts inside a launch window
//                     catches it DURING the stall for most chaser seeds. The on-stage chaser has a random id,
//                     so only the target is rigged.
//   2. replyOvertakes seeds for a long message (250 chars) and a short reply, sent later, that lands first.
//   3. greggsMid      a flight that stands at a Greggs in the middle of its route.
//   4. lost           a flight that a hawk takes (outcome lost).
//   5. swap           two opposite flights (bri -> edi, edi -> bri) that pass within 3 km in mid-air, and a
//                     swap seed whose roll is below 0.15. The seed scenario inserts the flight_swaps row.
import { writeFileSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closestApproach, detectSwap, kmAt, makeRng, solveCatch, type Flight, type Personality } from '../src/engine';
import { BODIES } from './lib/script';
import { TOWNS } from './lib/demo';
import { MIN, buildChaser, buildDelivery, durationMs, stallsOf } from './lib/flights';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), 'rigged-seeds.json');
const PERSONALITIES: Personality[] = ['lazy', 'showoff', 'loyal', 'chaotic'];
const T0 = 1_800_000_000_000; // any fixed time: results do not depend on it

const target = (seed: string, personality: Personality): Flight =>
  buildDelivery({ id: `t-${seed}`, seed, personality, from: 'cam', to: 'edi', chars: BODIES.target.length, departsAt: T0 });

// ---------------------------------------------------------------- 1. interception at the Greggs
interface HitStats {
  rate: number;
  byPersonality: Record<string, number>;
}

const firstGreggsIndex = (t: Flight): number => t.timeline.findIndex((s) => s.event === 'greggs' && s.state === 'stalled');

/** Share of chaser seeds that catch `t` while it stands at a Greggs, for a launch `m` minutes after departure. */
function hitRate(t: Flight, m: number, chasers: number, offset = 0): HitStats {
  let hits = 0;
  const per: Record<string, { h: number; n: number }> = {};
  for (let j = 0; j < chasers; j++) {
    const personality = PERSONALITIES[j % 4];
    const c = buildChaser(t, { id: `chaser-${offset + j}`, personality, departsAt: t.departsAt + m * MIN, fixture: 'cambridge-edinburgh' });
    const hit = solveCatch(t, c);
    let ok = false;
    if (hit) {
      // Only the FIRST Greggs counts: the one that the demo shows.
      ok = kmAt(t, hit.t).segmentIndex === firstGreggsIndex(t);
    }
    if (ok) hits++;
    per[personality] ??= { h: 0, n: 0 };
    per[personality].n++;
    if (ok) per[personality].h++;
  }
  return {
    rate: hits / chasers,
    byPersonality: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, +(v.h / v.n).toFixed(2)])),
  };
}

/** Longest run of launch minutes (step 1 min) with rate >= min. */
function bestWindow(t: Flight, chasers: number, minRate: number, from = 0, to = 150) {
  let best: [number, number] | null = null;
  let cur: number | null = null;
  for (let m = from; m <= to + 1; m++) {
    const ok = m <= to && hitRate(t, m, chasers).rate >= minRate;
    if (ok && cur == null) cur = m;
    if (!ok && cur != null) {
      if (!best || m - 1 - cur > best[1] - best[0]) best = [cur, m - 1];
      cur = null;
    }
  }
  return best;
}

function rigIntercept() {
  const candidates: { seed: string; t: Flight; width: number; window: [number, number] }[] = [];
  for (let i = 0; i < 400; i++) {
    const seed = `rig-target-${i}`;
    const t = target(seed, 'lazy');
    if (t.outcome !== 'delivered') continue;
    const first = t.timeline.find((s) => s.state === 'stalled' || s.state === 'detour');
    if (!first || first.event !== 'greggs' || first.durMs < 50 * MIN || first.startKm < 50 || first.startKm > 160) continue;
    // Coarse screen: 10 chaser seeds, every 5 minutes.
    let ok = 0;
    for (let m = 0; m <= 150; m += 5) if (hitRate(t, m, 10).rate >= 0.8) ok++;
    if (ok >= 4) candidates.push({ seed, t, width: ok, window: [0, 0] });
  }
  candidates.sort((a, b) => b.width - a.width);
  let best: { seed: string; t: Flight; window: [number, number]; score: number } | null = null;
  for (const c of candidates.slice(0, 6)) {
    const w = bestWindow(c.t, 40, 0.85);
    if (!w) continue;
    const score = w[1] - w[0];
    if (!best || score > best.score) best = { seed: c.seed, t: c.t, window: w, score };
  }
  if (!best) throw new Error('No interception target found');
  // Final validation: 200 fresh chaser seeds at every minute of the window.
  const stats: HitStats[] = [];
  for (let m = best.window[0]; m <= best.window[1]; m++) stats.push(hitRate(best.t, m, 200, 1000));
  const rates = stats.map((s) => s.rate);
  const avg = rates.reduce((a, b) => a + b, 0) / rates.length;
  const g = stallsOf(best.t, 'greggs')[0];
  return {
    targetSeed: best.seed,
    targetPersonality: 'lazy',
    route: 'cam->edi',
    chars: BODIES.target.length,
    greggs: { startMin: +(g.startMs / MIN).toFixed(1), durationMin: +(g.durMs / MIN).toFixed(1), startKm: +g.startKm.toFixed(1), label: g.label },
    targetFlightMin: +(durationMs(best.t) / MIN).toFixed(0),
    launchWindowMin: best.window,
    hitRate: {
      chaserSeeds: 200,
      average: +avg.toFixed(3),
      worstMinute: +Math.min(...rates).toFixed(3),
      bestMinute: +Math.max(...rates).toFixed(3),
      byPersonalityAtWindowMiddle: stats[Math.floor(stats.length / 2)].byPersonality,
    },
    note: 'Chaser = any of 4 personalities, 1.25x speed, same path, fixture weather. Minutes are VIRTUAL minutes after the target departs.',
  };
}

// ---------------------------------------------------------------- 2. reply overtakes the long message
function rigReply() {
  const gapMin = 30;
  for (let i = 0; i < 500; i++) {
    const long = buildDelivery({ id: 'L', seed: `rig-long-${i}`, personality: 'showoff', from: 'edi', to: 'cam', chars: BODIES.long.length, departsAt: T0 });
    const short = buildDelivery({ id: 'S', seed: `rig-short-${i}`, personality: 'loyal', from: 'edi', to: 'cam', chars: BODIES.short.length, departsAt: T0 + gapMin * MIN });
    if (long.outcome !== 'delivered' || short.outcome !== 'delivered') continue;
    const margin = (long.arrivesAt - short.arrivesAt) / MIN;
    if (margin < 45 || margin > 120) continue;
    return {
      route: 'edi->cam',
      long: { seed: `rig-long-${i}`, personality: 'showoff', chars: BODIES.long.length, flightMin: +(durationMs(long) / MIN).toFixed(0) },
      short: { seed: `rig-short-${i}`, personality: 'loyal', chars: BODIES.short.length, flightMin: +(durationMs(short) / MIN).toFixed(0) },
      sentGapMin: gapMin,
      shortLandsBeforeLongMin: +margin.toFixed(0),
    };
  }
  throw new Error('No reply-overtakes seeds found');
}

// ---------------------------------------------------------------- 3. stalled at a Greggs mid-route
function rigGreggsMid() {
  for (let i = 0; i < 1000; i++) {
    const f = buildDelivery({ id: 'g', seed: `rig-greggs-${i}`, personality: 'lazy', from: 'bri', to: 'edi', chars: BODIES.greggsMid.length, departsAt: T0 });
    if (f.outcome !== 'delivered') continue;
    const g = stallsOf(f, 'greggs').find((s) => s.startKm / f.distanceKm > 0.35 && s.startKm / f.distanceKm < 0.6 && s.durMs >= 50 * MIN);
    if (!g) continue;
    return {
      route: 'bri->edi',
      seed: `rig-greggs-${i}`,
      personality: 'lazy',
      chars: BODIES.greggsMid.length,
      stall: { startMin: +(g.startMs / MIN).toFixed(1), durationMin: +(g.durMs / MIN).toFixed(1), startKm: +g.startKm.toFixed(1), routeFraction: +(g.startKm / f.distanceKm).toFixed(2), label: g.label },
      // The seed script places "now" 25% into the stall.
      nowIntoFlightMin: +((g.startMs + g.durMs * 0.25) / MIN).toFixed(1),
      flightMin: +(durationMs(f) / MIN).toFixed(0),
    };
  }
  throw new Error('No mid-route Greggs seed found');
}

// ---------------------------------------------------------------- 4. one lost flight (hawk)
function rigLost() {
  for (let i = 0; i < 4000; i++) {
    const f = buildDelivery({ id: 'x', seed: `rig-lost-${i}`, personality: 'chaotic', from: 'bri', to: 'cam', chars: BODIES.lost.length, departsAt: T0 });
    if (f.outcome !== 'lost') continue;
    const last = f.timeline[f.timeline.length - 1];
    const frac = last.startKm / f.distanceKm;
    if (last.event !== 'lost' || frac < 0.3 || frac > 0.7) continue;
    return {
      route: 'bri->cam',
      seed: `rig-lost-${i}`,
      personality: 'chaotic',
      chars: BODIES.lost.length,
      lostAtMin: +(durationMs(f) / MIN).toFixed(1),
      lostAtKm: +last.startKm.toFixed(1),
      routeFraction: +frac.toFixed(2),
      label: last.label,
    };
  }
  throw new Error('No lost-flight seed found');
}

// ---------------------------------------------------------------- 5. scroll swap (TECH 8.9)
function rigSwap() {
  for (let i = 0; i < 600; i++) {
    const seedA = `rig-swapA-${i}`;
    const seedB = `rig-swapB-${i}`;
    const a = buildDelivery({ id: 'sa', seed: seedA, personality: 'loyal', from: 'bri', to: 'edi', chars: BODIES.swapA.length, departsAt: T0 });
    if (a.outcome !== 'delivered') continue;
    for (let gap = 0; gap <= 90; gap += 10) {
      const b = buildDelivery({ id: 'sb', seed: seedB, personality: 'showoff', from: 'edi', to: 'bri', chars: BODIES.swapB.length, departsAt: T0 + gap * MIN });
      if (b.outcome !== 'delivered') break;
      const ca = closestApproach(a, b);
      if (!ca || ca.distanceKm >= 2) continue;
      // Both must be well inside their flights: 30% to 70% of each.
      const fa = (ca.at - a.departsAt) / (a.arrivesAt - a.departsAt);
      const fb = (ca.at - b.departsAt) / (b.arrivesAt - b.departsAt);
      if (fa < 0.3 || fa > 0.7 || fb < 0.3 || fb > 0.7) continue;
      for (let j = 0; j < 200; j++) {
        const swapSeed = `rig-swap-${i}-${j}`;
        const roll = makeRng(swapSeed, 'swap').next();
        if (roll >= 0.15) continue;
        const s = detectSwap(a, b, swapSeed, [], TOWNS);
        if (!s) continue;
        return {
          route: 'bri<->edi',
          a: { seed: seedA, personality: 'loyal', chars: BODIES.swapA.length, flightMin: +(durationMs(a) / MIN).toFixed(0) },
          b: { seed: seedB, personality: 'showoff', chars: BODIES.swapB.length, flightMin: +(durationMs(b) / MIN).toFixed(0) },
          gapMin: gap,
          swapAtMin: +((ca.at - a.departsAt) / MIN).toFixed(1),
          distanceKm: +ca.distanceKm.toFixed(2),
          swapSeed,
          swapRoll: +roll.toFixed(4),
          nearLabel: s.nearLabel,
        };
      }
    }
  }
  throw new Error('No swap seeds found');
}

function main() {
  const t0 = performance.now();
  const result = {
    generatedBy: 'scripts/rig-seeds.ts',
    fixtures: 'fixtures/open-meteo/*.json (recorded). Re-run this script after you record new fixtures.',
    intercept: rigIntercept(),
    replyOvertakes: rigReply(),
    greggsMid: rigGreggsMid(),
    lost: rigLost(),
    swap: rigSwap(),
  };
  const json = JSON.stringify(result, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    const same = readFileSync(OUT, 'utf8') === json;
    console.log(same ? 'rigged-seeds.json is up to date' : 'rigged-seeds.json is OUT OF DATE: run npx tsx scripts/rig-seeds.ts');
    process.exit(same ? 0 : 1);
  }
  writeFileSync(OUT, json);
  console.log(json);
  console.log(`done in ${((performance.now() - t0) / 1000).toFixed(1)} s -> ${OUT}`);
}

main();
