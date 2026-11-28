import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEED_COST_SEEDS, type PigeonRow } from '../contract';
import { setClientForTests } from '../internal';
import { feedPigeon, getSeedBalance, spendSeeds } from '../seeds';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

const UID = 'user-1';
const pigeon = (over: Partial<PigeonRow> = {}): PigeonRow => ({
  id: 'p1',
  owner_id: UID,
  name: 'Pidge',
  personality: 'loyal',
  base_speed_kmh: 80,
  fed_at: 0,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: 'x',
  ...over,
});

function setup(balance: number | { error: unknown }, handler: (c: FakeCall) => FakeResult) {
  const fake = fakeClient(handler, UID);
  const rpc = vi.fn(async () => (typeof balance === 'number' ? { data: balance, error: null } : { data: null, error: balance.error }));
  setClientForTests(Object.assign(fake.client, { rpc }));
  return { fake, rpc };
}

afterEach(() => setClientForTests(undefined));

describe('getSeedBalance', () => {
  it('calls the RPC seed_balance', async () => {
    const { rpc } = setup(7, () => ({ data: null, error: null }));
    expect(await getSeedBalance()).toBe(7);
    expect(rpc).toHaveBeenCalledWith('seed_balance');
  });

  it('maps an error to network', async () => {
    setup({ error: { message: 'boom' } }, () => ({ data: null, error: null }));
    await expect(getSeedBalance()).rejects.toMatchObject({ code: 'network' });
  });
});

describe('spendSeeds', () => {
  it('rejects an insufficient balance as invalid, without an insert', async () => {
    const { fake } = setup(1, () => ({ data: null, error: null }));
    await expect(spendSeeds('feed', 2)).rejects.toMatchObject({ code: 'invalid' });
    expect(fake.calls.filter((c) => c.op === 'insert')).toHaveLength(0);
  });

  it('rejects a bad amount', async () => {
    setup(10, () => ({ data: null, error: null }));
    await expect(spendSeeds('feed', 0)).rejects.toMatchObject({ code: 'invalid' });
    await expect(spendSeeds('feed', 1.5)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('inserts a seed_spend row with an integer at', async () => {
    const { fake } = setup(5, () => ({ data: null, error: null }));
    await spendSeeds('breadcrumbs', 5);
    const ins = fake.calls.find((c) => c.op === 'insert')!;
    expect(ins.table).toBe('seed_spend');
    expect(ins.payload).toMatchObject({ kind: 'breadcrumbs', amount: 5 });
    expect(Number.isInteger((ins.payload as { at: number }).at)).toBe(true);
  });

  it('maps the server check (23514) to invalid', async () => {
    setup(5, () => ({ data: null, error: pgError('23514') }));
    await expect(spendSeeds('feed', 2)).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('feedPigeon', () => {
  it('spends FEED_COST_SEEDS and sets fed_at', async () => {
    const { fake } = setup(10, (c) => {
      if (c.table === 'pigeons' && c.op === 'select') return { data: pigeon(), error: null };
      if (c.table === 'pigeons' && c.op === 'update') return { data: [pigeon({ fed_at: 99 })], error: null };
      return { data: null, error: null };
    });
    const row = await feedPigeon('p1');
    expect(row.fed_at).toBe(99);
    const spend = fake.calls.find((c) => c.table === 'seed_spend')!;
    expect(spend.payload).toMatchObject({ kind: 'feed', amount: FEED_COST_SEEDS });
    const upd = fake.calls.find((c) => c.op === 'update')!;
    expect(filterValue(upd, 'id')).toBe('p1');
    expect(Number.isInteger((upd.payload as { fed_at: number }).fed_at)).toBe(true);
  });

  it('is forbidden when the update returns no row', async () => {
    setup(10, (c) => {
      if (c.table === 'pigeons' && c.op === 'select') return { data: pigeon(), error: null };
      if (c.table === 'pigeons' && c.op === 'update') return { data: [], error: null };
      return { data: null, error: null };
    });
    await expect(feedPigeon('p1')).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('is forbidden for a pigeon of someone else, and spends nothing', async () => {
    const { fake } = setup(10, (c) => (c.table === 'pigeons' ? { data: pigeon({ owner_id: 'other' }), error: null } : { data: null, error: null }));
    await expect(feedPigeon('p1')).rejects.toMatchObject({ code: 'forbidden' });
    expect(fake.calls.some((c) => c.table === 'seed_spend')).toBe(false);
  });

  it('gives invalid when the balance is too low', async () => {
    setup(1, (c) => (c.table === 'pigeons' ? { data: pigeon(), error: null } : { data: null, error: null }));
    await expect(feedPigeon('p1')).rejects.toMatchObject({ code: 'invalid' });
  });
});
