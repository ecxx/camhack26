import { describe, expect, it } from 'vitest';
import { buildFlight } from '../../../engine';
import type { FlightRec } from '../../../api/contract';
import { computeEta } from '../../../tracker/milestones';
import { naiveEtaMin, viewOf } from '../flightView';

const T0 = 1_800_000_000_000;
const rec = (upgrades?: ['gov_drone']): FlightRec => ({
  flight: buildFlight({
    id: 'sky-eta',
    kind: 'delivery',
    pigeon: { id: 'p1', personality: 'loyal', baseSpeedKmh: 80, fedAt: T0 },
    origin: [0.1218, 52.2053],
    dest: [-3.1883, 55.9533],
    departsAt: T0,
    upgrades,
  }),
  meta: { conversationId: null, messageId: null, fromUser: null, toUser: null, createdBy: 'u1', origin: [0.1218, 52.2053], dest: [-3.1883, 55.9533] },
});

describe('naiveEtaMin (/sky)', () => {
  it('is the same as the tracker ETA, also for a drone (3x the base speed)', () => {
    for (const r of [rec(), rec(['gov_drone'])]) {
      const t = T0 + 30 * 60_000;
      const sky = naiveEtaMin(viewOf(r, new Map(), t), t)!;
      const tracker = computeEta(r.flight, t)!;
      expect(sky).toBeCloseTo((tracker.etaMs - t) / 60_000, 6);
    }
    const t = T0 + 30 * 60_000;
    const plain = naiveEtaMin(viewOf(rec(), new Map(), t), t)!;
    const drone = naiveEtaMin(viewOf(rec(['gov_drone']), new Map(), t), t)!;
    expect(drone).toBeLessThan(plain / 2);
  });

  it('is null after the end', () => {
    const r = rec(['gov_drone']);
    const t = r.flight.arrivesAt + 1;
    expect(naiveEtaMin(viewOf(r, new Map(), t), t)).toBeNull();
  });
});
