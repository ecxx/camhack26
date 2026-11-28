import { buildFlight, type BuildInput } from '../timeline';
import type { Flight, Personality, PigeonSpec } from '../types';

export const CAMBRIDGE: [number, number] = [0.1218, 52.2053];
export const EDINBURGH: [number, number] = [-3.1883, 55.9533];
export const NYC: [number, number] = [-74.006, 40.7128];

export const T0 = 1_800_000_000_000;

export function pigeon(personality: Personality = 'loyal', fedAt = T0): PigeonSpec {
  return { id: 'p1', personality, baseSpeedKmh: 80, fedAt };
}

export function flight(over: Partial<BuildInput> = {}): Flight {
  return buildFlight({
    id: 'f1',
    kind: 'delivery',
    pigeon: pigeon(),
    origin: CAMBRIDGE,
    dest: EDINBURGH,
    departsAt: T0,
    ...over,
  });
}
