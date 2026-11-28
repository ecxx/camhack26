// A small fake of the parts of SupabaseClient that the U2 api modules use. Tests only.
import { vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface FakeCall {
  table: string;
  op: 'select' | 'insert' | 'update';
  payload?: unknown;
  /** select() after insert()/update(): the call returns rows. */
  returning: boolean;
  filters: { kind: 'eq' | 'in' | 'ilike' | 'lte'; column: string; value: unknown }[];
  single: 'single' | 'maybe' | null;
  order: { column: string; ascending: boolean } | null;
  limit: number | null;
}

export type FakeResult = { data: unknown; error: unknown };
export type FakeHandler = (call: FakeCall) => FakeResult | Promise<FakeResult>;

export const pgError = (code: string, message = `pg error ${code}`, details = '') => ({ code, message, details, hint: '' });

export function filterValue(call: FakeCall, column: string, kind?: FakeCall['filters'][number]['kind']): unknown {
  return call.filters.find((f) => f.column === column && (!kind || f.kind === kind))?.value;
}

function builder(table: string, handler: FakeHandler, calls: FakeCall[]) {
  const call: FakeCall = { table, op: 'select', returning: false, filters: [], single: null, order: null, limit: null };
  let started = false;
  const b = {
    select() {
      if (started) call.returning = true;
      started = true;
      return b;
    },
    insert(payload: unknown) {
      started = true;
      call.op = 'insert';
      call.payload = payload;
      return b;
    },
    update(payload: unknown) {
      started = true;
      call.op = 'update';
      call.payload = payload;
      return b;
    },
    eq(column: string, value: unknown) {
      call.filters.push({ kind: 'eq', column, value });
      return b;
    },
    in(column: string, value: unknown) {
      call.filters.push({ kind: 'in', column, value });
      return b;
    },
    ilike(column: string, value: unknown) {
      call.filters.push({ kind: 'ilike', column, value });
      return b;
    },
    lte(column: string, value: unknown) {
      call.filters.push({ kind: 'lte', column, value });
      return b;
    },
    order(column: string, opts?: { ascending?: boolean }) {
      call.order = { column, ascending: opts?.ascending ?? true };
      return b;
    },
    limit(n: number) {
      call.limit = n;
      return b;
    },
    single() {
      call.single = 'single';
      return b;
    },
    maybeSingle() {
      call.single = 'maybe';
      return b;
    },
    then<R1, R2>(onOk: (v: FakeResult) => R1, onErr?: (e: unknown) => R2) {
      calls.push(call);
      return Promise.resolve()
        .then(() => handler(call))
        .then(onOk, onErr);
    },
  };
  return b;
}

export interface FakeClient {
  client: SupabaseClient;
  calls: FakeCall[];
  auth: {
    getSession: ReturnType<typeof vi.fn>;
    signInAnonymously: ReturnType<typeof vi.fn>;
    signUp: ReturnType<typeof vi.fn>;
    signInWithPassword: ReturnType<typeof vi.fn>;
    signOut: ReturnType<typeof vi.fn>;
    onAuthStateChange: ReturnType<typeof vi.fn>;
  };
  /** Set the user of getSession(). null = signed out. */
  setUser(id: string | null, email?: string): void;
}

export function fakeClient(handler: FakeHandler, userId: string | null = 'user-1', userEmail?: string): FakeClient {
  const calls: FakeCall[] = [];
  let user = userId;
  let email = userEmail;
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: user ? { user: { id: user, email } } : null }, error: null })),
    signInAnonymously: vi.fn(async () => {
      user = 'anon-1';
      return { data: { user: { id: 'anon-1' }, session: { user: { id: 'anon-1' } } }, error: null };
    }),
    signUp: vi.fn(async (args: { email: string }) => {
      user = 'new-1';
      email = args.email;
      return { data: { user: { id: 'new-1', email }, session: { user: { id: 'new-1', email } } }, error: null };
    }),
    signInWithPassword: vi.fn(async () => ({ data: { user: { id: 'demo-1' }, session: null }, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  };
  const channel = {
    on: vi.fn(() => channel),
    subscribe: vi.fn(() => channel),
  };
  const client = {
    from: (table: string) => builder(table, handler, calls),
    auth,
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => 'ok'),
  } as unknown as SupabaseClient;
  return {
    client,
    calls,
    auth,
    setUser(id, e) {
      user = id;
      email = e;
    },
  };
}
