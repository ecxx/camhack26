import { afterEach, describe, expect, it } from 'vitest';
import { ContractError } from '../contract';
import {
  isUniqueViolation,
  requireClient,
  requireUserId,
  setClientForTests,
  toContractError,
  uniqueChannelName,
  unwrap,
} from '../internal';
import { fakeClient, pgError } from './fakeSupabase';

afterEach(() => setClientForTests(undefined));

describe('toContractError', () => {
  it('maps 42501 to forbidden', () => {
    const e = toContractError(pgError('42501', 'new row violates row-level security policy'));
    expect(e).toBeInstanceOf(ContractError);
    expect(e.code).toBe('forbidden');
  });

  it('maps 23505 to conflict', () => {
    expect(toContractError(pgError('23505')).code).toBe('conflict');
  });

  it('maps 23514 (check, server caps) to invalid', () => {
    expect(toContractError(pgError('23514')).code).toBe('invalid');
  });

  it('maps any other error to network and keeps the cause', () => {
    const raw = pgError('PGRST301', 'JWT expired');
    const e = toContractError(raw, 'load flights');
    expect(e.code).toBe('network');
    expect(e.cause).toBe(raw);
    expect(e.message).toContain('load flights');
    const fetchErr = new TypeError('Failed to fetch');
    expect(toContractError(fetchErr).code).toBe('network');
    expect(toContractError(fetchErr).cause).toBe(fetchErr);
  });

  it('passes a ContractError through unchanged', () => {
    const e = new ContractError('invalid', 'x');
    expect(toContractError(e)).toBe(e);
  });

  it('isUniqueViolation only for 23505', () => {
    expect(isUniqueViolation(pgError('23505'))).toBe(true);
    expect(isUniqueViolation(pgError('42501'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });

  it('unwrap throws the mapped error or returns data', () => {
    expect(unwrap({ data: [1], error: null })).toEqual([1]);
    expect(() => unwrap({ data: null, error: pgError('42501') })).toThrow(ContractError);
  });
});

describe('client helpers', () => {
  it('requireClient throws offline without a client', () => {
    setClientForTests(null);
    expect(() => requireClient()).toThrow(expect.objectContaining({ code: 'offline' }));
  });

  it('requireUserId throws not_signed_in without a session', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }), null);
    setClientForTests(fake.client);
    await expect(requireUserId()).rejects.toMatchObject({ code: 'not_signed_in' });
    fake.setUser('u-9');
    await expect(requireUserId()).resolves.toBe('u-9');
  });

  it('uniqueChannelName gives a new name each call', () => {
    expect(uniqueChannelName('flights')).not.toBe(uniqueChannelName('flights'));
  });
});
