import { afterEach, describe, expect, it, vi } from 'vitest';
import { emailForUsername, escapeLike, isAnonymousSession, isUsernameAvailable, parseGeocoding, searchUsers, signInWithPassword, signInWithUsername, signUpAnonymous, signUpWithPassword, validateOnboarding } from '../auth';
import { PASSWORD_MIN, USERNAME_PATTERN, type OnboardingInput, PigeonRow, UserRow } from '../contract';
import { getSessionState, resetSessionStoreForTests, setClientForTests } from '../internal';
import { fakeClient, filterValue, pgError, type FakeCall, type FakeResult } from './fakeSupabase';

const input: OnboardingInput = {
  username: 'cam',
  homeLat: 52.2,
  homeLng: 0.12,
  homeLabel: 'Cambridge',
  tz: 'Europe/London',
};

const profile = (id: string): UserRow => ({
  id,
  username: 'cam',
  home_lat: 52.2,
  home_lng: 0.12,
  home_label: 'Cambridge',
  tz: 'Europe/London',
  created_at: '2026-11-28T10:00:00Z',
});

const starter = (owner: string): PigeonRow[] =>
  ['a', 'b'].map((id) => ({
    id,
    owner_id: owner,
    name: id,
    personality: 'lazy',
    base_speed_kmh: 80,
    fed_at: 1,
    source: 'starter',
    parent_id: null,
    skin: null,
    egg_id: null,
    lure_id: null,
    created_at: '',
  }));

/** Handler for the sign-up path. `usersInsert` decides the result of the users insert. */
function signUpHandler(opts: { existingProfile?: UserRow | null; usersInsert?: (call: FakeCall) => FakeResult }) {
  let profileRow = opts.existingProfile ?? null;
  return (call: FakeCall): FakeResult => {
    if (call.table === 'users' && call.op === 'select') return { data: profileRow, error: null };
    if (call.table === 'users' && call.op === 'insert') {
      const res = opts.usersInsert?.(call) ?? { data: { ...profile('x'), ...(call.payload as object) }, error: null };
      if (!res.error) profileRow = res.data as UserRow;
      return res;
    }
    if (call.table === 'pigeons' && call.op === 'select') return { data: [], error: null };
    if (call.table === 'pigeons' && call.op === 'insert') return { data: starter(String(filterValue(call, 'owner_id') ?? 'x')), error: null };
    return { data: null, error: null };
  };
}

afterEach(() => {
  setClientForTests(undefined);
  resetSessionStoreForTests();
});

describe('signUpAnonymous', () => {
  it('signs in anonymously, inserts the profile and the starter flock', async () => {
    const fake = fakeClient(signUpHandler({}), null);
    setClientForTests(fake.client);
    const out = await signUpAnonymous(input);
    expect(fake.auth.signInAnonymously).toHaveBeenCalledTimes(1);
    const usersInsert = fake.calls.find((c) => c.table === 'users' && c.op === 'insert')!;
    expect(usersInsert.payload).toMatchObject({ id: 'anon-1', username: 'cam', home_lat: 52.2, tz: 'Europe/London' });
    expect(fake.calls.some((c) => c.table === 'pigeons' && c.op === 'insert')).toBe(true);
    expect(out.profile.id).toBe('anon-1');
    expect(out.pigeons).toHaveLength(2);
    expect(getSessionState()).toMatchObject({ userId: 'anon-1', profile: out.profile, loading: false });
  });

  it('maps a username unique violation to username_taken and keeps the session', async () => {
    const fake = fakeClient(
      signUpHandler({
        usersInsert: () => ({
          data: null,
          error: pgError('23505', 'duplicate key value violates unique constraint "users_username_key"', 'Key (username)=(cam) already exists.'),
        }),
      }),
      null,
    );
    setClientForTests(fake.client);
    await expect(signUpAnonymous(input)).rejects.toMatchObject({ code: 'username_taken' });
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    expect(fake.calls.some((c) => c.table === 'pigeons')).toBe(false);
  });

  it('reuses the session after a failed attempt and does not sign in again', async () => {
    let attempt = 0;
    const fake = fakeClient(
      signUpHandler({
        usersInsert: (call) => {
          attempt++;
          if (attempt === 1) return { data: null, error: pgError('23505', 'users_username_key') };
          return { data: { ...profile('anon-1'), ...(call.payload as object) }, error: null };
        },
      }),
      null,
    );
    setClientForTests(fake.client);
    await expect(signUpAnonymous(input)).rejects.toMatchObject({ code: 'username_taken' });
    const out = await signUpAnonymous({ ...input, username: 'cam2' });
    expect(fake.auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(out.profile).toMatchObject({ id: 'anon-1', username: 'cam2' });
  });

  it('skips the users insert when the profile exists (the flock step failed before)', async () => {
    const fake = fakeClient(signUpHandler({ existingProfile: profile('user-1') }), 'user-1');
    setClientForTests(fake.client);
    const out = await signUpAnonymous(input);
    expect(fake.auth.signInAnonymously).not.toHaveBeenCalled();
    expect(fake.calls.some((c) => c.table === 'users' && c.op === 'insert')).toBe(false);
    expect(out.profile.id).toBe('user-1');
    expect(out.pigeons).toHaveLength(2);
  });

  it('treats a primary key conflict as a race on the same session', async () => {
    let selects = 0;
    const fake = fakeClient((call) => {
      if (call.table === 'users' && call.op === 'select') {
        selects++;
        return { data: selects === 1 ? null : profile('user-1'), error: null };
      }
      if (call.table === 'users') return { data: null, error: pgError('23505', 'duplicate key value violates unique constraint "users_pkey"') };
      if (call.table === 'pigeons' && call.op === 'select') return { data: starter('user-1'), error: null };
      return { data: null, error: null };
    }, 'user-1');
    setClientForTests(fake.client);
    await expect(signUpAnonymous(input)).resolves.toMatchObject({ profile: { id: 'user-1' } });
  });

  it('rejects a bad username before any request', async () => {
    const fake = fakeClient(signUpHandler({}), null);
    setClientForTests(fake.client);
    await expect(signUpAnonymous({ ...input, username: 'x' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(signUpAnonymous({ ...input, username: 'x'.repeat(25) })).rejects.toMatchObject({ code: 'invalid' });
    expect(fake.auth.getSession).not.toHaveBeenCalled();
  });

  it('maps an anonymous sign-in error to network', async () => {
    const fake = fakeClient(signUpHandler({}), null);
    fake.auth.signInAnonymously.mockResolvedValueOnce({ data: { user: null, session: null }, error: { message: 'disabled', status: 422 } });
    setClientForTests(fake.client);
    await expect(signUpAnonymous(input)).rejects.toMatchObject({ code: 'network' });
  });
});

const pwInput = { ...input, password: 'secret1' };

describe('validateOnboarding', () => {
  it('accepts letters, digits, - and _', () => {
    expect(() => validateOnboarding({ ...input, username: 'Cam_1-x' })).not.toThrow();
  });

  it.each(['a b', 'cam!', 'cam@x', 'café', 'a.b'])('rejects the username %j', (username) => {
    expect(() => validateOnboarding({ ...input, username })).toThrowError(expect.objectContaining({ code: 'invalid' }));
  });

  it('exports a pattern that matches the same names', () => {
    expect(USERNAME_PATTERN.test('ok_name-1')).toBe(true);
    expect(USERNAME_PATTERN.test('no name')).toBe(false);
  });

  it('checks the password length only when a password is given', () => {
    expect(() => validateOnboarding(input)).not.toThrow();
    expect(() => validateOnboarding({ ...input, password: 'x'.repeat(PASSWORD_MIN - 1) })).toThrowError(expect.objectContaining({ code: 'invalid' }));
    expect(() => validateOnboarding({ ...input, password: 'x'.repeat(PASSWORD_MIN) })).not.toThrow();
  });
});

describe('signUpWithPassword', () => {
  it('signs up with the username email and the password, then inserts the profile and the flock', async () => {
    const fake = fakeClient(signUpHandler({}), null);
    setClientForTests(fake.client);
    const out = await signUpWithPassword({ ...pwInput, username: ' Cam ' });
    expect(fake.auth.signUp).toHaveBeenCalledWith({ email: 'cam@pigeonpost.test', password: 'secret1', options: { data: { username: 'Cam' } } });
    expect(fake.auth.signInAnonymously).not.toHaveBeenCalled();
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    const usersInsert = fake.calls.find((c) => c.table === 'users' && c.op === 'insert')!;
    expect(usersInsert.payload).toMatchObject({ id: 'new-1', username: 'Cam' });
    expect(fake.calls.some((c) => c.table === 'pigeons' && c.op === 'insert')).toBe(true);
    expect(out.pigeons).toHaveLength(2);
    expect(getSessionState()).toMatchObject({ userId: 'new-1', profile: out.profile, loading: false });
  });

  it('rejects a short password and a bad username before any request', async () => {
    const fake = fakeClient(signUpHandler({}), null);
    setClientForTests(fake.client);
    await expect(signUpWithPassword({ ...pwInput, password: '12345' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(signUpWithPassword({ ...pwInput, username: 'a b' })).rejects.toMatchObject({ code: 'invalid' });
    expect(fake.auth.getSession).not.toHaveBeenCalled();
    expect(fake.auth.signUp).not.toHaveBeenCalled();
  });

  describe('errors of signUp', () => {
    const failWith = async (error: object | null, session: object | null = null) => {
      const fake = fakeClient(signUpHandler({}), null);
      fake.auth.signUp.mockResolvedValueOnce({ data: { user: null, session }, error });
      setClientForTests(fake.client);
      return { fake, result: signUpWithPassword(pwInput) };
    };

    it('maps the code user_already_exists to username_taken', async () => {
      const { result } = await failWith({ message: 'x', code: 'user_already_exists', status: 422 });
      await expect(result).rejects.toMatchObject({ code: 'username_taken' });
    });

    it('maps the text "User already registered" to username_taken', async () => {
      const { result } = await failWith({ message: 'User already registered', status: 400 });
      await expect(result).rejects.toMatchObject({ code: 'username_taken' });
    });

    it('maps weak_password to invalid', async () => {
      const { result } = await failWith({ message: 'Password is too weak', code: 'weak_password', status: 422 });
      await expect(result).rejects.toMatchObject({ code: 'invalid' });
    });

    it('maps a missing session to network and names the email confirmation', async () => {
      const { fake, result } = await failWith(null, null);
      await expect(result).rejects.toMatchObject({ code: 'network', message: expect.stringContaining('email confirmation is on') });
      expect(fake.calls.some((c) => c.table === 'users')).toBe(false);
    });

    it('maps any other error to network', async () => {
      const { result } = await failWith({ message: 'rate limit', code: 'over_request_rate_limit', status: 429 });
      await expect(result).rejects.toMatchObject({ code: 'network' });
    });
  });

  describe('the session before the sign-up', () => {
    it('with no session: calls signUp and does not sign out', async () => {
      const fake = fakeClient(signUpHandler({}), null);
      setClientForTests(fake.client);
      await signUpWithPassword(pwInput);
      expect(fake.auth.signUp).toHaveBeenCalledTimes(1);
      expect(fake.auth.signOut).not.toHaveBeenCalled();
    });

    it('with a session of the same email (any case): reuses it, no signUp, no signOut', async () => {
      const fake = fakeClient(signUpHandler({}), 'old-1', 'CAM@pigeonpost.test');
      setClientForTests(fake.client);
      const out = await signUpWithPassword(pwInput);
      expect(fake.auth.signUp).not.toHaveBeenCalled();
      expect(fake.auth.signOut).not.toHaveBeenCalled();
      expect(fake.calls.find((c) => c.table === 'users' && c.op === 'insert')!.payload).toMatchObject({ id: 'old-1' });
      expect(out.profile.id).toBe('old-1');
      expect(out.pigeons).toHaveLength(2);
    });

    it('with an anonymous session: signs out, then calls signUp', async () => {
      const fake = fakeClient(signUpHandler({}), 'anon-9');
      setClientForTests(fake.client);
      await signUpWithPassword(pwInput);
      expect(fake.auth.signOut).toHaveBeenCalledTimes(1);
      expect(fake.auth.signUp).toHaveBeenCalledTimes(1);
      expect(fake.auth.signOut.mock.invocationCallOrder[0]).toBeLessThan(fake.auth.signUp.mock.invocationCallOrder[0]);
    });

    it('with a session of another email: signs out, then calls signUp', async () => {
      const fake = fakeClient(signUpHandler({}), 'old-2', 'cam1@pigeonpost.test');
      setClientForTests(fake.client);
      await signUpWithPassword(pwInput);
      expect(fake.auth.signOut).toHaveBeenCalledTimes(1);
      expect(fake.auth.signUp).toHaveBeenCalledTimes(1);
    });
  });

  it('signs out and throws username_taken when the users insert has a username conflict', async () => {
    const fake = fakeClient(
      signUpHandler({
        usersInsert: () => ({ data: null, error: pgError('23505', 'duplicate key value violates unique constraint "users_username_key"', 'Key (username)=(cam) already exists.') }),
      }),
      null,
    );
    setClientForTests(fake.client);
    await expect(signUpWithPassword(pwInput)).rejects.toMatchObject({ code: 'username_taken' });
    expect(fake.auth.signOut).toHaveBeenCalledTimes(1);
    expect(fake.calls.some((c) => c.table === 'pigeons')).toBe(false);
  });
});

describe('signInWithPassword', () => {
  it('returns the profile', async () => {
    const fake = fakeClient((call) => ({ data: call.table === 'users' ? profile('demo-1') : null, error: null }), null);
    setClientForTests(fake.client);
    await expect(signInWithPassword('cam@pigeonpost.test', 'pw')).resolves.toMatchObject({ id: 'demo-1' });
  });

  it('maps wrong credentials to forbidden', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }), null);
    fake.auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' },
    });
    setClientForTests(fake.client);
    await expect(signInWithPassword('cam@pigeonpost.test', 'bad')).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('signInWithUsername', () => {
  it('maps the username to the demo email', async () => {
    const fake = fakeClient((call) => ({ data: call.table === 'users' ? profile('demo-2') : null, error: null }), null);
    setClientForTests(fake.client);
    await expect(signInWithUsername('  Edi ', 'edi')).resolves.toMatchObject({ id: 'demo-2' });
    expect(fake.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'edi@pigeonpost.test', password: 'edi' });
    expect(emailForUsername('NYC')).toBe('nyc@pigeonpost.test');
  });

  it('rejects an empty field without a request', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }), null);
    setClientForTests(fake.client);
    await expect(signInWithUsername(' ', 'pw')).rejects.toMatchObject({ code: 'invalid' });
    await expect(signInWithUsername('edi', '')).rejects.toMatchObject({ code: 'invalid' });
    expect(fake.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('maps wrong credentials to forbidden', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }), null);
    fake.auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' },
    });
    setClientForTests(fake.client);
    await expect(signInWithUsername('bri', 'nope')).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('isAnonymousSession', () => {
  it('reads is_anonymous from the session user', async () => {
    const fake = fakeClient(() => ({ data: null, error: null }), 'u1');
    setClientForTests(fake.client);
    await expect(isAnonymousSession()).resolves.toBe(false);
    fake.auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'u1', is_anonymous: true } } }, error: null });
    await expect(isAnonymousSession()).resolves.toBe(true);
  });
});

describe('isUsernameAvailable', () => {
  const setup = (result: FakeResult) => {
    const fake = fakeClient(() => ({ data: null, error: null }), null);
    const rpc = vi.fn(async () => result);
    setClientForTests(Object.assign(fake.client, { rpc }));
    return rpc;
  };

  it('calls the username_available RPC with the trimmed name, also with no session', async () => {
    const rpc = setup({ data: true, error: null });
    await expect(isUsernameAvailable('  Bob ')).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith('username_available', { p_name: 'Bob' });
  });

  it('returns false for a taken name', async () => {
    setup({ data: false, error: null });
    await expect(isUsernameAvailable('cam')).resolves.toBe(false);
  });

  it('throws invalid for a bad name and sends no request', async () => {
    const rpc = setup({ data: true, error: null });
    await expect(isUsernameAvailable('b')).rejects.toMatchObject({ code: 'invalid' });
    await expect(isUsernameAvailable('bob smith')).rejects.toMatchObject({ code: 'invalid' });
    await expect(isUsernameAvailable('x'.repeat(25))).rejects.toMatchObject({ code: 'invalid' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('throws network for an RPC error or an answer that is not a boolean', async () => {
    setup({ data: null, error: pgError('PGRST202', 'function not found') });
    await expect(isUsernameAvailable('bob')).rejects.toMatchObject({ code: 'network' });
    setup({ data: null, error: null });
    await expect(isUsernameAvailable('bob')).rejects.toMatchObject({ code: 'network' });
  });

  it('throws offline with no client', async () => {
    setClientForTests(null);
    await expect(isUsernameAvailable('bob')).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('geocoding and search helpers', () => {
  it('parseGeocoding maps Open-Meteo results', () => {
    const out = parseGeocoding({
      results: [
        { name: 'Cambridge', latitude: 52.2, longitude: 0.12, admin1: 'England', country: 'United Kingdom', timezone: 'Europe/London' },
        { name: 'Cambridge', latitude: 42.37, longitude: -71.1, admin1: 'Massachusetts', country: 'United States', timezone: 'America/New_York' },
        { name: 'Broken' },
      ],
    });
    expect(out).toEqual([
      { label: 'Cambridge, England, United Kingdom', lat: 52.2, lng: 0.12, tz: 'Europe/London' },
      { label: 'Cambridge, Massachusetts, United States', lat: 42.37, lng: -71.1, tz: 'America/New_York' },
    ]);
    expect(parseGeocoding({})).toEqual([]);
    expect(parseGeocoding(null)).toEqual([]);
  });

  it('escapeLike escapes the wildcards', () => {
    expect(escapeLike('a_b%c\\d')).toBe('a\\_b\\%c\\\\d');
  });

  it('searchUsers sends a prefix ilike with a limit of 10', async () => {
    const fake = fakeClient(() => ({ data: [profile('u')], error: null }));
    setClientForTests(fake.client);
    await searchUsers(' ca ');
    expect(filterValue(fake.calls[0], 'username', 'ilike')).toBe('ca%');
    expect(fake.calls[0].limit).toBe(10);
    await expect(searchUsers('  ')).resolves.toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });
});
