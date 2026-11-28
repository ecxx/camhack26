import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flightToInsert, planWildFlight } from '../contract';
import { haversineKm } from '../../engine';
import { CAMBRIDGE, T0 } from '../../engine/__tests__/helpers';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('planWildFlight', () => {
  it('makes a wild flight from 20 to 80 km away to the loft, with no pigeon', async () => {
    for (const id of ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']) {
      const f = await planWildFlight({ id, ownerHome: CAMBRIDGE, departsAt: T0 });
      expect(f.kind).toBe('wild');
      expect(f.pigeonId).toBeNull();
      expect(f.path[f.path.length - 1]).toEqual(CAMBRIDGE);
      const d = haversineKm(f.path[0], CAMBRIDGE);
      expect(d).toBeGreaterThanOrEqual(19.9);
      expect(d).toBeLessThanOrEqual(80.1);
      expect(f.arrivesAt).toBeGreaterThan(f.departsAt);
    }
  });

  it('is deterministic for the same id', async () => {
    const a = await planWildFlight({ id: 'same', ownerHome: CAMBRIDGE, departsAt: T0 });
    const b = await planWildFlight({ id: 'same', ownerHome: CAMBRIDGE, departsAt: T0 });
    expect(b.path).toEqual(a.path);
    expect(b.arrivesAt).toBe(a.arrivesAt);
  });

  it('makes a valid insert row with the U2 meta', async () => {
    const f = await planWildFlight({ id: 'w1', ownerHome: CAMBRIDGE, departsAt: T0 });
    const row = flightToInsert(f, { toUser: 'u1', fromUser: null, conversationId: null });
    expect(row.kind).toBe('wild');
    expect(row.pigeon_id).toBeNull();
    expect(row.to_user).toBe('u1');
    expect(row.from_user).toBeNull();
  });
});
