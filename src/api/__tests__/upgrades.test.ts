import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Flight } from '../../engine';
import { setClientForTests } from '../internal';
import { buyUpgrade, droneRevealed, pigeonUpgrades, UPGRADE_CATALOG } from '../upgrades';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

const UID = 'user-1';
const noop = () => ({ data: null, error: null });

function setup(rpcResult: FakeResult, handler: (c: FakeCall) => FakeResult = noop) {
  const fake = fakeClient(handler, UID);
  const rpc = vi.fn(async () => rpcResult);
  setClientForTests(Object.assign(fake.client, { rpc }));
  return { fake, rpc };
}

afterEach(() => setClientForTests(undefined));

describe('buyUpgrade', () => {
  it('calls the RPC buy_upgrade with an integer virtual time', async () => {
    const { rpc } = setup({ data: { id: 'u1' }, error: null });
    await buyUpgrade('p1', 'battery_pack');
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0] as unknown as [string, { p_pigeon: string; p_kind: string; p_at: number }];
    expect(name).toBe('buy_upgrade');
    expect(args).toMatchObject({ p_pigeon: 'p1', p_kind: 'battery_pack' });
    expect(Number.isInteger(args.p_at)).toBe(true);
  });

  it.each([
    ['23514', 'invalid'],
    ['23505', 'conflict'],
    ['42501', 'forbidden'],
    ['XX000', 'network'],
  ])('maps %s to %s', async (pg, code) => {
    setup({ data: null, error: pgError(pg) });
    await expect(buyUpgrade('p1', 'gov_drone')).rejects.toMatchObject({ code });
  });

  it('tells the seed balance hooks to fetch again after a purchase, not after an error', async () => {
    const seeds = await import('../seeds');
    const spy = vi.spyOn(seeds, 'notifySeedsChanged');
    setup({ data: null, error: pgError('23514') });
    await expect(buyUpgrade('p1', 'battery_pack')).rejects.toBeDefined();
    expect(spy).not.toHaveBeenCalled();
    setup({ data: { id: 'u1' }, error: null });
    await buyUpgrade('p1', 'battery_pack');
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('pigeonUpgrades', () => {
  it('returns the sorted, known kinds of the pigeon', async () => {
    const { fake } = setup({ data: null, error: null }, () => ({
      data: [{ kind: 'gov_drone' }, { kind: 'battery_pack' }, { kind: 'unknown' }],
      error: null,
    }));
    expect(await pigeonUpgrades('p1')).toEqual(['battery_pack', 'gov_drone']);
    const call = fake.calls[0];
    expect(call.table).toBe('pigeon_upgrades');
    expect(filterValue(call, 'pigeon_id')).toBe('p1');
  });

  it('returns [] when the request fails', async () => {
    setup({ data: null, error: null }, () => ({ data: null, error: pgError('42P01') }));
    expect(await pigeonUpgrades('p1')).toEqual([]);
  });

  it('returns [] with no client', async () => {
    setClientForTests(undefined);
    expect(await pigeonUpgrades('p1')).toEqual([]);
  });
});

describe('UPGRADE_CATALOG', () => {
  it('has the prices of the RPC', () => {
    expect(UPGRADE_CATALOG.battery_pack.price).toBe(40);
    expect(UPGRADE_CATALOG.gov_drone.price).toBe(500);
    expect(UPGRADE_CATALOG.gov_drone.secret).toBe(true);
  });
});

describe('droneRevealed', () => {
  const flight = (over: Partial<Flight>): Flight => ({ pigeonId: 'p1', departsAt: 1000, upgrades: ['gov_drone'], ...over }) as Flight;

  it('is false with no flight', () => {
    expect(droneRevealed('p1', [], 5000)).toBe(false);
  });
  it('is false before the departure', () => {
    expect(droneRevealed('p1', [flight({ departsAt: 6000 })], 5000)).toBe(false);
  });
  it('is true when a drone flight departed (also at the exact time)', () => {
    expect(droneRevealed('p1', [flight({})], 5000)).toBe(true);
    expect(droneRevealed('p1', [flight({ departsAt: 5000 })], 5000)).toBe(true);
  });
  it('ignores other pigeons and flights without the drone', () => {
    expect(droneRevealed('p1', [flight({ pigeonId: 'p2' })], 5000)).toBe(false);
    expect(droneRevealed('p1', [flight({ upgrades: ['battery_pack'] })], 5000)).toBe(false);
    expect(droneRevealed('p1', [flight({ upgrades: undefined })], 5000)).toBe(false);
  });
});
