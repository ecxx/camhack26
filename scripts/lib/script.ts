// The text of the demo messages and the shape of rigged-seeds.json.
// rig-seeds.ts reads the LENGTHS from here, so the rigged seeds always match the real bodies.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BODIES = {
  // Rigged: the interception target (cam -> edi).
  target: 'I regret to inform you the pub quiz is cancelled. Sorry, Gary.',
  // Rigged: a long message and a short reply that lands first (edi -> cam).
  long:
    'Right, the full plan for Saturday. We meet at the Eagle at eight, but I will be there at seven to grab the big table ' +
    'by the fire. Bring cash, because they still do not take cards. If it rains, and it will, we move to the back room. ' +
    'Do not tell Gary about the surprise.',
  short: 'Eight is perfect!',
  // Rigged: a stall at a Greggs in the middle of the route (bri -> group).
  greggsMid: 'Leaving at 7am sharp. Bring coffee and a very large waterproof.',
  // Rigged: a flight that a hawk takes (bri -> cam).
  lost: 'Did you get my last three messages? Please say yes.',
  // Rigged: two pigeons that swap scrolls in mid-air (bri -> edi and edi -> bri).
  swapA: 'The pub quiz is on Friday. Gary is bringing his own pen.',
  swapB: 'Trains are cancelled again. Do not wait for me at the station.',
} as const;

export interface RiggedSeeds {
  generatedBy: string;
  intercept: {
    targetSeed: string;
    targetPersonality: 'lazy' | 'showoff' | 'loyal' | 'chaotic';
    chars: number;
    launchWindowMin: [number, number];
    greggs: { startMin: number; durationMin: number; startKm: number; label: string };
    hitRate: { chaserSeeds: number; average: number; worstMinute: number; bestMinute: number };
  };
  replyOvertakes: {
    long: { seed: string; personality: 'lazy' | 'showoff' | 'loyal' | 'chaotic'; chars: number; flightMin: number };
    short: { seed: string; personality: 'lazy' | 'showoff' | 'loyal' | 'chaotic'; chars: number; flightMin: number };
    sentGapMin: number;
    shortLandsBeforeLongMin: number;
  };
  greggsMid: {
    seed: string;
    personality: 'lazy' | 'showoff' | 'loyal' | 'chaotic';
    chars: number;
    nowIntoFlightMin: number;
    stall: { startMin: number; durationMin: number };
  };
  lost: { seed: string; personality: 'lazy' | 'showoff' | 'loyal' | 'chaotic'; chars: number; lostAtMin: number };
  swap: {
    route: string;
    /** bri -> edi */
    a: { seed: string; personality: 'lazy' | 'showoff' | 'loyal' | 'chaotic'; chars: number; flightMin: number };
    /** edi -> bri, departs `gapMin` after a */
    b: { seed: string; personality: 'lazy' | 'showoff' | 'loyal' | 'chaotic'; chars: number; flightMin: number };
    gapMin: number;
    /** Minutes after a departs. */
    swapAtMin: number;
    distanceKm: number;
    /** Seed for detectSwap: its 'swap' roll is below 0.15. */
    swapSeed: string;
    swapRoll: number;
    nearLabel: string;
  };
}

export const RIGGED_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../rigged-seeds.json');

export function loadRigged(): RiggedSeeds {
  try {
    return JSON.parse(readFileSync(RIGGED_PATH, 'utf8')) as RiggedSeeds;
  } catch {
    throw new Error('scripts/rigged-seeds.json is missing. Run: npx tsx scripts/rig-seeds.ts');
  }
}
