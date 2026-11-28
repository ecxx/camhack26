import { describe, expect, it } from 'vitest';
import { buildFlight, isMarried, type Flight } from '../../engine';
import { MARRIAGE_EGG_MILESTONE, derivePigeonStatus, type EggRow, type PigeonRow } from '../contract';
import { deriveReceipt } from '../derive';
import { eggsToLay, marriageEggsToLay } from '../eggs';
import { marriageSlots, marriedPigeonIds } from '../pigeons';
import { returnTiming } from '../receipts';

const T0 = 1_800_000_000_000;
const CAM: [number, number] = [0.1218, 52.2053];
const EDI: [number, number] = [-3.1883, 55.9533];

/** A real married delivery of pigeon `pigeonId` (first seed that marries with a high event rate). */
function marriedFlight(pigeonId = 'p1'): Flight {
  for (let i = 0; i < 500; i++) {
    const f = buildFlight({
      id: `wed-${i}`,
      kind: 'delivery',
      pigeon: { id: pigeonId, personality: 'chaotic', baseSpeedKmh: 80, fedAt: T0 },
      origin: CAM,
      dest: EDI,
      departsAt: T0,
      canMarry: true,
      eventMult: 20,
    });
    if (isMarried(f)) return f;
  }
  throw new Error('no married seed');
}

const pigeonRow = (id: string): PigeonRow => ({
  id,
  owner_id: 'u1',
  name: id,
  personality: 'loyal',
  base_speed_kmh: 80,
  fed_at: 0,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '2026-11-28T10:00:00Z',
});

describe('marriage (TECH 7)', () => {
  const wed = marriedFlight();
  const chaser: Flight = {
    ...wed,
    id: 'chaser',
    kind: 'intercept',
    pigeonId: 'p2',
    parentFlightId: wed.id,
    caughtAt: wed.departsAt + 60_000,
    catchKm: 1,
  };

  it('the pigeon is outbound until the marriage, then retired', () => {
    expect(derivePigeonStatus('p1', [wed], wed.arrivesAt - 1)).toBe('outbound');
    expect(derivePigeonStatus('p1', [wed], wed.arrivesAt)).toBe('retired');
  });

  it('a married pigeon has no return flight, unless an interceptor caught it first', () => {
    expect(returnTiming({ parent: wed, readAt: null, interceptChild: null })).toBeNull();
    expect(returnTiming({ parent: wed, readAt: null, interceptChild: chaser })?.reason).toBe('caught');
  });

  it('the sender learns at the marriage time (receipt state married)', () => {
    expect(deriveReceipt({ delivery: wed, returnFlight: null, readAt: null, nowMs: wed.arrivesAt - 1 }).state).toBe('in_flight');
    expect(deriveReceipt({ delivery: wed, returnFlight: null, readAt: null, nowMs: wed.arrivesAt })).toEqual({
      state: 'married',
      readAt: null,
      landedAt: wed.arrivesAt,
    });
  });

  it('a loft keeps at least 2 pigeons: marriage slots', () => {
    expect(marriageSlots(['a', 'b'], [])).toBe(0);
    expect(marriageSlots(['a', 'b', 'c'], [])).toBe(1);
    expect(marriageSlots(['a', 'b', 'c', 'd'], [])).toBe(2);
    // p1 married already (or will at its arrival): it does not count.
    expect(marriageSlots(['p1', 'b', 'c'], [wed])).toBe(0);
    // Caught before the marriage: p1 still counts.
    expect(marriedPigeonIds([wed, chaser]).size).toBe(0);
    expect(marriageSlots(['p1', 'b', 'c'], [wed, chaser])).toBe(1);
  });

  it('lays one marriage egg after the marriage, and it does not block a delivery egg', () => {
    const parents = [pigeonRow('p1')];
    expect(marriageEggsToLay(parents, [wed], [], wed.arrivesAt - 1)).toEqual([]);
    expect(marriageEggsToLay(parents, [wed], [], wed.arrivesAt)).toEqual([{ parent: parents[0], milestone: MARRIAGE_EGG_MILESTONE }]);
    const laid: EggRow = { id: 'e', owner_id: 'u1', parent_pigeon_id: 'p1', milestone: MARRIAGE_EGG_MILESTONE, laid_at: 0, hatch_at: 1 };
    expect(marriageEggsToLay(parents, [wed], [laid], wed.arrivesAt)).toEqual([]);
    expect(marriageEggsToLay(parents, [wed, chaser], [], wed.arrivesAt)).toEqual([]);
    expect(eggsToLay(parents, new Map([['p1', 5]]), [laid])).toEqual([{ parent: parents[0], milestone: 1 }]);
  });
});
