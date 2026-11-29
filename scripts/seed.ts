// Demo seed. Run with `npm run seed` (tsx). Uses the SERVICE ROLE key, so it
// reads .env.seed.local and must never be imported by the app.
//
//   npm run seed -- --dry-run                    build and validate everything, write nothing
//   npm run seed                                 seed the throwaway world "rehearsal"
//   npm run seed -- --world demo2                seed another throwaway world
//   npm run seed -- --world main --yes-main      seed the main world (the night before the demo)
//   npm run seed -- --target-departs-in 5        the interception target departs 5 virtual min after now
//   npm run seed -- --users-only                 create the demo accounts and set their passwords, touch no other data
//   npm run seed -- --swap-now                   insert ONE new swapped pair (bri <-> edi, near Liverpool) that is in the
//                                                air now: the swap was 5 virtual min ago. No reset. Not for the main world.
//
//   npm run seed -- --rich                       also give each demo account 600 seeds (a seed_grants row, migration 0010):
//                                                enough for one government drone and one battery pack. Re-running does not add more.
//
//   .env.seed.local:
//     SUPABASE_URL=https://xxxx.supabase.co
//     SUPABASE_SERVICE_ROLE_KEY=...
//     DEMO_PASSWORD=...            (the password of `alice`, the director)
//
// Passwords: the director `alice` uses DEMO_PASSWORD. Every other demo account uses its username
// (`adrian` / `adrian`). The Auth API rejects a password under 6 characters, so the script sets all of
// them with the service-role RPC `set_demo_password` (migration 0007).
//
// Accounts: scripts/lib/demo.ts. An account under an earlier name (legacyEmails, for example harriet or cam)
// is renamed in place (same user id, new email and username), so the director row stays. The accounts in
// RETIRED_EMAILS are deleted with their data.
//
// Seeds: a demo user with `seeds` (adrian: 1000) gets one seed_grants row that brings the balance at the
// virtual now of the world to that value. The script signs in as the user (anon key from .env.local) and reads
// seed_balance() from the server. Returns that land later add to it, as in the app.
//
// What it makes (TECH.md section 10): 10 demo users (4 stage accounts and 6 background users), their
// pigeons (2 starters each, chicks from eggs, wild pigeons from lures), the conversations, messages,
// flights, reads, eggs, lures and seed_spend rows (feeds and breadcrumbs). Every row is a state that the
// app can reach: scripts/lib/scenario.ts checkFeasible() throws before anything is written if one is not.
// The flights are built with the engine and the recorded fixtures, relative to the virtual "now"
// of the chosen clock world. The rigged seeds come from scripts/rigged-seeds.json (rig-seeds.ts).
//
// Re-running is safe. The script first deletes the previous seed data of the demo accounts
// (and only theirs), then inserts the same rows again. All ids come from the label, so every world gets the same rows.
// seed_grants rows (the `seeds` top-up and --rich) are an admin grant, not a user action.
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEMO_USERS, DIRECTOR_KEY, RETIRED_EMAILS, passwordOf, usesDemoPassword } from './lib/demo';
import { HOUR as HOUR_MS, MIN } from './lib/flights';
import { buildScenario, detId, round, seedBalanceAt, swapPairOnly, type Scenario } from './lib/scenario';
import { loadRigged } from './lib/script';
import { STARTING_SEEDS } from '../src/api/contract';

// ---------------------------------------------------------------- CLI
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const DRY = flag('--dry-run');
const USERS_ONLY = flag('--users-only');
const WORLD = opt('--world', 'rehearsal');
const TARGET_IN_MIN = Number(opt('--target-departs-in', '0'));
const SWAP_NOW = flag('--swap-now');
const RICH = flag('--rich');
const RICH_SEEDS = 600;

if (SWAP_NOW && WORLD === 'main') {
  console.error('Refusing --swap-now in the "main" world. Use the "rehearsal" world for the swap icon test.');
  process.exit(1);
}

if (WORLD === 'main' && !flag('--yes-main')) {
  console.error('Refusing to seed the "main" world. Rehearse in a throwaway world, or pass --yes-main.');
  process.exit(1);
}

function loadEnv(file: string) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    /* no file: rely on the real environment */
  }
}

// ---------------------------------------------------------------- summary
const rel = (ms: number, now: number) => {
  const d = Math.round((ms - now) / MIN);
  const sign = d < 0 ? '-' : '+';
  const a = Math.abs(d);
  return `${sign}${Math.floor(a / 60)}h${String(a % 60).padStart(2, '0')}m`;
};

function printSummary(sc: Scenario) {
  const n = sc.now;
  console.log(`\nworld "${sc.world}", virtual now ${n} (${new Date(n).toISOString()})${DRY ? ' [DRY RUN: nothing is written]' : ''}\n`);
  // Only the flights that are in the air at now or that landed in the last hour (the full list is long).
  const rows = sc.flights.filter((f) => f.flight.arrivesAt >= n - HOUR_MS).map((f) => {
    const events = [...new Set(f.flight.timeline.filter((s) => s.event).map((s) => s.event))].join(',');
    return {
      flight: f.label,
      kind: f.flight.kind,
      departs: rel(f.flight.departsAt, n),
      arrives: rel(f.flight.arrivesAt, n),
      outcome: f.flight.outcome,
      km: Math.round(f.flight.distanceKm),
      dmg: +f.flight.damage.toFixed(2),
      events,
    };
  });
  console.log(`flights in the air at now, or landed in the last hour (${rows.length} of ${sc.flights.length}):`);
  console.table(rows);
  const byKind = (k: string) => sc.flights.filter((f) => f.flight.kind === k).length;
  console.table([
    {
      users: DEMO_USERS.length,
      pigeons: sc.pigeons.length,
      conversations: sc.conversations.length,
      members: sc.members.length,
      messages: sc.messages.length,
      deliveries: byKind('delivery'),
      returns: byKind('return'),
      intercepts: byKind('intercept'),
      reads: sc.reads.length,
      wild: byKind('wild'),
      lures: sc.lures.length,
      eggs: sc.eggs.length,
      swaps: sc.swaps.length,
      spends: sc.spends.length,
    },
  ]);
  for (const f of sc.facts) console.log('  -', f);
  console.log('\nNot seeded:', sc.skipped.join('; '));
}

// ---------------------------------------------------------------- database
const chunk = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function must<T>(label: string, p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${label}: ${error.message}`);
  return (data ?? []) as NonNullable<T>;
}

async function ensureUser(sb: SupabaseClient, demoPassword: string, u: (typeof DEMO_USERS)[number]): Promise<string> {
  const { data: list, error: e0 } = await sb.auth.admin.listUsers({ perPage: 1000 });
  if (e0) throw e0;
  let id = list.users.find((x) => x.email === u.email)?.id;
  const legacy = id ? undefined : list.users.find((x) => x.email && u.legacyEmails.includes(x.email));
  if (legacy) {
    // The same account under its old name (for example harriet@pigeonpost.test): rename it in place. The user id stays.
    id = legacy.id;
    const { error: e1 } = await sb.auth.admin.updateUserById(id, { email: u.email, email_confirm: true, user_metadata: { username: u.username } });
    if (e1) throw new Error(`rename ${legacy.email} -> ${u.email}: ${e1.message}`);
    console.log(`renamed ${legacy.email} -> ${u.email}`);
  }
  if (!id) {
    // A new account gets a random strong password first. set_demo_password replaces it below.
    const { data, error } = await sb.auth.admin.createUser({
      email: u.email,
      password: `${crypto.randomUUID()}A1!`,
      email_confirm: true,
      user_metadata: { username: u.username },
    });
    if (error || !data.user) throw new Error(`create ${u.username}: ${error?.message}`);
    id = data.user.id;
  }
  const { error: e4 } = await sb.rpc('set_demo_password', { p_user: id, p_password: passwordOf(u, demoPassword) });
  if (e4) throw new Error(`set password of ${u.username}: ${e4.message} (is migration 0007_demo_passwords.sql on the database?)`);
  const { error: pErr } = await sb.from('users').upsert({
    id,
    username: u.username,
    home_lat: u.lat,
    home_lng: u.lng,
    home_label: u.label,
    tz: u.tz,
  });
  if (pErr) throw pErr;
  return id!;
}

/** Ids of the retired demo accounts (RETIRED_EMAILS) that still exist. */
async function retiredIds(sb: SupabaseClient): Promise<{ id: string; email: string }[]> {
  const { data: list, error } = await sb.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return list.users.filter((x) => x.email && RETIRED_EMAILS.includes(x.email)).map((x) => ({ id: x.id, email: x.email! }));
}

/** Delete the retired accounts after the reset removed their data (public.users goes with auth.users by cascade). */
async function deleteRetired(sb: SupabaseClient, retired: { id: string; email: string }[]) {
  for (const r of retired) {
    const { error } = await sb.auth.admin.deleteUser(r.id);
    if (error) throw new Error(`delete ${r.email}: ${error.message}`);
    console.log(`  deleted the retired account ${r.email}`);
  }
}

/** Virtual now of a world. A missing throwaway world is created at real time, 1x (same as reset_clock). */
async function worldNow(sb: SupabaseClient, world: string): Promise<number> {
  const rows = await must('read clock', sb.from('clock').select('world_id').eq('world_id', world));
  if (!rows.length) {
    if (world === 'main') throw new Error('The main clock row is missing. Run the migrations.');
    const sn = Number(await must('server_now', sb.rpc('server_now')));
    await must('create clock world', sb.from('clock').insert({ world_id: world, anchor_real: sn, anchor_virtual: sn, mult: 1 }).select());
    console.log(`created clock world "${world}" at real time, 1x`);
  }
  return Number(await must('now_virtual', sb.rpc('now_virtual', { p_world: world })));
}

/**
 * Reset: delete the previous seed data of the DEMO accounts only. The app never deletes rows (INTERFACE rule 5),
 * because Realtime does not filter DELETE events by RLS. A seed reset is different: it is an explicit
 * admin action, limited to the 4 demo accounts, and logged. Open browser tabs must be reloaded afterwards.
 * Eggs and lures of the demo accounts are deleted first (pigeons from eggs or lures first, then eggs, lures, wild flights).
 */
async function resetDemoData(sb: SupabaseClient, userIds: string[]) {
  const demo = new Set(userIds);
  const inDemo = (v: string | null) => v == null || demo.has(v);
  const log = (what: string, n: number) => console.log(`  reset: deleted ${n} ${what}`);

  // Flights that the demo accounts made between themselves. Children first (unique parent FK).
  const flights = await must(
    'select flights',
    sb.from('flights').select('id, kind, from_user, to_user, created_by').in('created_by', userIds),
  );
  const mine = flights.filter((f) => inDemo(f.from_user) && inDemo(f.to_user));

  // Preflight: stop BEFORE any delete if a row that the reset keeps still points at a row that it deletes.
  // flights.pigeon_id, eggs and lures have no ON DELETE rule, so a late FK error would leave a half-reset database.
  const mineIds = new Set(mine.map((f) => f.id));
  const demoPigeons = (await must('select pigeons', sb.from('pigeons').select('id').in('owner_id', userIds))).map((p) => p.id);
  const pigeonUse = demoPigeons.length
    ? await must('select pigeon flights', sb.from('flights').select('id, pigeon_id').in('pigeon_id', demoPigeons))
    : [];
  const blocking = pigeonUse.filter((f) => !mineIds.has(f.id));
  const eggs = (await must('select eggs', sb.from('eggs').select('id, owner_id, parent_pigeon_id').in('owner_id', userIds))).map((e) => e.id);
  const lures = (await must('select lures', sb.from('lures').select('id').in('user_id', userIds))).map((l) => l.id);
  // Rows of other users that point at a demo pigeon, egg or lure would also block the delete.
  const foreignEggs = demoPigeons.length
    ? await must('select foreign eggs', sb.from('eggs').select('id, owner_id').in('parent_pigeon_id', demoPigeons))
    : [];
  const foreignChicks = eggs.length || lures.length
    ? await must(
        'select foreign chicks',
        sb.from('pigeons').select('id, owner_id, egg_id, lure_id').or(
          [eggs.length ? `egg_id.in.(${eggs.join(',')})` : '', lures.length ? `lure_id.in.(${lures.join(',')})` : '']
            .filter(Boolean)
            .join(','),
        ),
      )
    : [];
  const blockingEggs = foreignEggs.filter((e) => !demo.has(e.owner_id));
  const blockingChicks = foreignChicks.filter((p) => !demo.has(p.owner_id));
  if (blocking.length || blockingEggs.length || blockingChicks.length) {
    throw new Error(
      `Reset stopped before any delete: ${blocking.length} flights outside the demo set use demo pigeons ` +
        `(${blocking.slice(0, 5).map((f) => f.id).join(', ')}), ${blockingEggs.length} eggs of other users ` +
        `and ${blockingChicks.length} pigeons of other users point at demo eggs or lures. ` +
        'Remove these rows by hand, then run the seed again.',
    );
  }

  for (const kind of ['return', 'intercept', 'delivery'] as const) {
    const ids = mine.filter((f) => f.kind === kind).map((f) => f.id);
    for (const c of chunk(ids, 100)) await must(`delete ${kind} flights`, sb.from('flights').delete().in('id', c).select('id'));
    log(`${kind} flights`, ids.length);
  }
  // Eggs and lures: break the circle pigeon -> egg/lure, then delete eggs and lures, then pigeons.
  await must('detach chicks', sb.from('pigeons').update({ egg_id: null, lure_id: null }).in('owner_id', userIds).select('id'));
  for (const c of chunk(eggs, 100)) await must('delete eggs', sb.from('eggs').delete().in('id', c).select('id'));
  log('eggs', eggs.length);
  for (const c of chunk(lures, 100)) await must('delete lures', sb.from('lures').delete().in('id', c).select('id'));
  log('lures', lures.length);
  const pg = await must('delete pigeons', sb.from('pigeons').delete().in('owner_id', userIds).select('id'));
  log('pigeons', pg.length);
  const wild = mine.filter((f) => f.kind === 'wild').map((f) => f.id);
  if (wild.length) await must('delete wild flights', sb.from('flights').delete().in('id', wild).select('id'));
  log('wild flights', wild.length);
  // seed_grants (migration 0010). A database without the migration has no table: skip then.
  const gr = await sb.from('seed_grants').delete().in('user_id', userIds).select('id');
  if (gr.error && gr.error.code !== '42P01' && gr.error.code !== 'PGRST205') throw new Error(`delete seed_grants: ${gr.error.message}`);
  log('seed_grants rows', gr.data?.length ?? 0);
  log('seed_spend rows', (await must('delete seed_spend', sb.from('seed_spend').delete().in('user_id', userIds).select('id'))).length);
  log('typing_pings rows', (await must('delete typing_pings', sb.from('typing_pings').delete().in('user_id', userIds).select('id'))).length);

  // Conversations (members, messages and flight_reads go with them by cascade). Only if ALL members are demo accounts.
  const convs = await must('select conversations', sb.from('conversations').select('id').in('created_by', userIds));
  const members = convs.length
    ? await must('select members', sb.from('conversation_members').select('conversation_id, user_id').in('conversation_id', convs.map((c) => c.id)))
    : [];
  const safe = convs.filter((c) => members.filter((m) => m.conversation_id === c.id).every((m) => demo.has(m.user_id))).map((c) => c.id);
  if (safe.length < convs.length) console.warn(`  reset: kept ${convs.length - safe.length} conversations that have a non-demo member`);
  for (const c of chunk(safe, 50)) await must('delete conversations', sb.from('conversations').delete().in('id', c).select('id'));
  log('conversations (with their messages)', safe.length);
}

/**
 * Insert the scenario. Open app tabs run sweepers that react to new rows at once (Realtime): a landed delivery
 * with no return gets a timeout return, a hatched egg with no chick gets a chick, a landed lure gets a wild pigeon.
 * So each group of rows that the app would complete on its own goes in ONE statement, or is linked at once:
 *   - a delivery and its return are in the same insert (the parent FK is checked at the end of the statement);
 *   - the reads of a chunk follow it at once; if a client read a message first, the seed keeps its own read_at;
 *   - a chick is linked to its egg, and a wild pigeon to its lure, right after the egg or lure is inserted.
 * Reload the open tabs after a seed anyway. verifySeed() lists any row that a client made during the seed.
 */
async function insertAll(sb: SupabaseClient, sc: Scenario) {
  const ins = async (table: string, rows: object[], size = 200) => {
    for (const c of chunk(rows, size)) await must(`insert ${table}`, sb.from(table).insert(c).select());
    console.log(`  inserted ${rows.length} ${table}`);
  };
  const link = async (rows: typeof sc.pigeons) => {
    for (const p of rows) await must('link pigeon', sb.from('pigeons').update({ egg_id: p.egg_id, lure_id: p.lure_id }).eq('id', p.id).select('id'));
  };
  // users.created_at = the virtual sign-up time (the same as real time in the main world at 1x).
  for (const u of sc.users) {
    await must('set users.created_at', sb.from('users').update({ created_at: new Date(u.signupAt).toISOString() }).eq('id', u.id).select('id'));
  }
  // pigeons -> eggs -> pigeons.egg_id: insert the pigeons without the links, then the eggs, then link the chicks.
  // Parents before chicks (parent_id), so the pigeons go in the order of created_at.
  const pigeons = [...sc.pigeons].sort((a, b) => a.created_at.localeCompare(b.created_at));
  await ins('pigeons', pigeons.map((p) => ({ ...p, egg_id: null, lure_id: null })));
  await ins('eggs', sc.eggs);
  await link(sc.pigeons.filter((p) => p.egg_id));
  await ins('conversations', sc.conversations);
  await ins('conversation_members', sc.members);
  await ins('messages', sc.messages);

  // Flights: families (a delivery with its return), in time order. Wild flights go with their lure below.
  const byParent = new Map<string, typeof sc.flights>();
  for (const f of sc.flights) if (f.row.parent_flight_id) (byParent.get(f.row.parent_flight_id) ?? byParent.set(f.row.parent_flight_id, []).get(f.row.parent_flight_id)!).push(f);
  const families = sc.flights.filter((f) => !f.row.parent_flight_id && f.row.kind !== 'wild').map((f) => [f, ...(byParent.get(f.row.id) ?? [])]);
  const readsOf = new Map(sc.reads.map((r) => [r.flight_id, r]));
  let fixedReads = 0;
  let nFlights = 0;
  let batch: typeof sc.flights = [];
  const flush = async () => {
    if (!batch.length) return;
    await must('insert flights', sb.from('flights').insert(batch.map((f) => f.row)).select('id'));
    nFlights += batch.length;
    const reads = batch.map((f) => readsOf.get(f.row.id)).filter((r): r is NonNullable<typeof r> => !!r);
    if (reads.length) {
      await must('insert flight_reads', sb.from('flight_reads').upsert(reads, { onConflict: 'flight_id', ignoreDuplicates: true }).select('flight_id'));
      const got = await must('select flight_reads', sb.from('flight_reads').select('flight_id, read_at').in('flight_id', reads.map((r) => r.flight_id)));
      for (const g of got as { flight_id: string; read_at: number }[]) {
        const want = readsOf.get(g.flight_id)!;
        if (Number(g.read_at) !== want.read_at) {
          await must('fix flight_reads', sb.from('flight_reads').update({ read_at: want.read_at, reader_id: want.reader_id }).eq('flight_id', g.flight_id).select('flight_id'));
          fixedReads++;
        }
      }
    }
    batch = [];
  };
  for (const fam of families) {
    if (batch.length + fam.length > 8) await flush();
    batch.push(...fam);
  }
  await flush();
  console.log(`  inserted ${nFlights} flights (each delivery with its return) and ${sc.reads.length} flight_reads`);
  if (fixedReads) console.warn(`  WARNING: ${fixedReads} reads were made first by an open app tab; the seed set its own read_at again`);
  // Wild flights: flight, lure, then the wild pigeon's link at once.
  for (const l of sc.lures) {
    const f = sc.flights.find((x) => x.row.id === l.flight_id)!;
    await must('insert wild flight', sb.from('flights').insert(f.row).select('id'));
    await must('insert lure', sb.from('lures').insert(l).select('id'));
    await link(sc.pigeons.filter((p) => p.lure_id === l.id));
  }
  console.log(`  inserted ${sc.lures.length} wild flights with their lures`);
  await ins('flight_swaps', sc.swaps);
  await ins('seed_spend', sc.spends);
}

/** After the insert: rows of the demo accounts that are not in the scenario (an open app tab made them). */
async function verifySeed(sb: SupabaseClient, sc: Scenario) {
  const ids = Object.values(sc.userIds);
  const want = new Set(sc.flights.map((f) => f.row.id));
  const flights = (await must('verify flights', sb.from('flights').select('id, kind, created_by').in('created_by', ids))) as { id: string; kind: string; created_by: string }[];
  const extraFlights = flights.filter((f) => !want.has(f.id));
  const pigeons = (await must('verify pigeons', sb.from('pigeons').select('id').in('owner_id', ids))) as { id: string }[];
  const extraPigeons = pigeons.filter((p) => !sc.pigeons.some((x) => x.id === p.id));
  const eggs = (await must('verify eggs', sb.from('eggs').select('id').in('owner_id', ids))) as { id: string }[];
  const extraEggs = eggs.filter((e) => !sc.eggs.some((x) => x.id === e.id));
  const missing = sc.flights.filter((f) => !flights.some((x) => x.id === f.row.id));
  if (extraFlights.length || extraPigeons.length || extraEggs.length || missing.length) {
    const name = (id: string) => DEMO_USERS.find((u) => sc.userIds[u.key] === id)?.username ?? id;
    console.warn(
      `  WARNING: the database differs from the scenario: ${extraFlights.length} extra flights ` +
        `(${[...new Set(extraFlights.map((f) => `${f.kind} by ${name(f.created_by)}`))].join(', ')}), ` +
        `${extraPigeons.length} extra pigeons, ${extraEggs.length} extra eggs, ${missing.length} missing flights. ` +
        'An open app tab made them. Close the tabs of the demo accounts and run the seed again.',
    );
  } else {
    console.log(`  verified: the database has exactly the ${flights.length} flights, ${pigeons.length} pigeons and ${eggs.length} eggs of the scenario`);
  }
}

/**
 * The seed balance that the app shows: seed_balance() called as the user (it reads auth.uid()). The top-up asks
 * the server, so it always matches the live formula (for example the STARTING_SEEDS of migration 0011).
 * Without VITE_SUPABASE_ANON_KEY (.env.local), it falls back to the scenario model plus STARTING_SEEDS.
 */
async function serverBalance(url: string, demoPassword: string, u: (typeof DEMO_USERS)[number], sc: Scenario): Promise<number> {
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!anon) return STARTING_SEEDS + seedBalanceAt(sc, sc.userIds[u.key], sc.now) + (RICH ? RICH_SEEDS : 0);
  const c = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error: e1 } = await c.auth.signInWithPassword({ email: u.email, password: passwordOf(u, demoPassword) });
  if (e1) throw new Error(`sign in as ${u.username}: ${e1.message}`);
  const n = Number(await must(`seed_balance of ${u.username}`, c.rpc('seed_balance')));
  await c.auth.signOut();
  return n;
}

/**
 * `seeds` of a demo user: one grant that brings seed_balance() at now to that value. A grant applies in all
 * worlds (no world column), so seed one world only when you use this.
 */
async function insertTopUps(sb: SupabaseClient, url: string, demoPassword: string, sc: Scenario) {
  for (const u of DEMO_USERS) {
    if (u.seeds == null) continue;
    const have = await serverBalance(url, demoPassword, u, sc);
    const amount = u.seeds - have;
    if (amount <= 0) {
      console.log(`  ${u.username} already has ${have} seeds (target ${u.seeds}): no top-up`);
      continue;
    }
    await must('insert seed_grants', sb.from('seed_grants').insert({ user_id: sc.userIds[u.key], amount, reason: `seed: ${u.seeds} seeds`, at: sc.now }).select());
    console.log(`  ${u.username}: ${have} seeds + a grant of ${amount} = ${u.seeds} seeds at now`);
  }
}

/** --rich: one grant of RICH_SEEDS seeds for each demo account. A grant applies in all worlds (no world column). */
async function insertGrants(sb: SupabaseClient, userIds: Record<string, string>, now: number) {
  const rows = Object.values(userIds).map((user_id) => ({ user_id, amount: RICH_SEEDS, reason: 'seed --rich', at: now }));
  const { error } = await sb.from('seed_grants').insert(rows).select();
  if (error) throw new Error(`insert seed_grants: ${error.message} (is migration 0010_upgrades.sql on the database?)`);
  console.log(`  inserted ${rows.length} seed_grants (${RICH_SEEDS} seeds each)`);
}

/**
 * --swap-now: insert only a new swapped pair at the virtual now of the world. No reset. The conversation
 * bri-edi and its members are kept when they exist. The pigeons (Wallace of bri, Irn of edi) must exist.
 */
async function insertSwapPair(sb: SupabaseClient | null, sc: Scenario) {
  const pair = swapPairOnly(sc);
  for (const f of pair.flights) {
    console.log(`  ${f.label}: ${f.row.id}, departs ${rel(f.flight.departsAt, sc.now)}, arrives ${rel(f.flight.arrivesAt, sc.now)}`);
  }
  for (const s of pair.swaps) console.log(`  swap near ${s.near_label} at ${rel(s.at, sc.now)}`);
  if (!sb) {
    console.log('\n[DRY RUN] The swap pair is valid. Nothing was written.');
    return;
  }
  const pigeonIds = [...new Set(pair.flights.map((f) => f.row.pigeon_id).filter((x): x is string => !!x))];
  const found = await must('select swap pigeons', sb.from('pigeons').select('id').in('id', pigeonIds));
  if (found.length !== pigeonIds.length) {
    throw new Error(`The swap pigeons are missing in world "${sc.world}". Run the full seed of this world first.`);
  }
  await must('upsert conversation', sb.from('conversations').upsert(pair.conversations, { onConflict: 'id', ignoreDuplicates: true }).select());
  await must(
    'upsert members',
    sb.from('conversation_members').upsert(pair.members, { onConflict: 'conversation_id,user_id', ignoreDuplicates: true }).select(),
  );
  await must('insert messages', sb.from('messages').insert(pair.messages).select());
  await must('insert flights', sb.from('flights').insert(pair.flights.map((f) => f.row)).select());
  await must('insert flight_swaps', sb.from('flight_swaps').insert(pair.swaps).select());
  console.log(`Done (--swap-now): 2 messages, 2 flights and 1 swap row in world "${sc.world}". Nothing was deleted.`);
}

// ---------------------------------------------------------------- main
async function main() {
  const rigged = loadRigged();

  if (DRY) {
    // No env, no database. Real time stands in for the world clock. User ids are placeholders.
    const now = round(Date.now());
    const userIds = Object.fromEntries(DEMO_USERS.map((u) => [u.key, detId(`dry:user:${u.key}`)]));
    const sc = buildScenario({ world: WORLD, now, userIds, rigged, targetDepartsInMin: TARGET_IN_MIN, swapTag: SWAP_NOW ? `:now${now}` : undefined });
    if (SWAP_NOW) return insertSwapPair(null, sc);
    printSummary(sc);
    for (const u of DEMO_USERS) if (u.seeds != null) console.log(`\n${u.username}: ${seedBalanceAt(sc, userIds[u.key], now)} seeds earned at now; a grant tops it up to ${u.seeds}.`);
    if (RICH) console.log(`\n--rich: would insert ${DEMO_USERS.length} seed_grants rows of ${RICH_SEEDS} seeds (one for each demo account).`);
    console.log('\nAll rows validated with flightToInsert. Nothing was written.');
    return;
  }

  loadEnv('.env.seed.local');
  loadEnv('.env.local'); // VITE_SUPABASE_ANON_KEY: the top-up reads seed_balance() as the user
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (put them in .env.seed.local).');
    process.exit(1);
  }
  // No default: the repo is on GitHub, so a committed password would open the director account to anyone.
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 8) {
    console.error('Set DEMO_PASSWORD (8+ chars) in .env.seed.local.');
    process.exit(1);
  }
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const userIds: Record<string, string> = {};
  for (const u of DEMO_USERS) {
    userIds[u.key] = await ensureUser(sb, password, u);
    console.log(`user ${u.username} -> ${userIds[u.key]} (password: ${usesDemoPassword(u) ? 'DEMO_PASSWORD' : 'the username'})`);
  }
  const director = DEMO_USERS.find((u) => u.key === DIRECTOR_KEY)!;

  if (USERS_ONLY) {
    await must('directors', sb.from('directors').upsert({ user_id: userIds[DIRECTOR_KEY] }).select());
    console.log(`director -> ${director.username} (${userIds[DIRECTOR_KEY]})\nDone (--users-only): no seed data was changed.`);
    return;
  }

  const now = round(await worldNow(sb, WORLD));
  if (SWAP_NOW) {
    const pairSc = buildScenario({ world: WORLD, now, userIds, rigged, targetDepartsInMin: TARGET_IN_MIN, swapTag: `:now${now}` });
    console.log(`\nInserting a swapped pair in world "${WORLD}" at virtual now ${now} (no reset)...`);
    await insertSwapPair(sb, pairSc);
    return;
  }
  const sc = buildScenario({ world: WORLD, now, userIds, rigged, targetDepartsInMin: TARGET_IN_MIN });
  printSummary(sc);

  console.log(`\nResetting the seed data of the demo accounts, then inserting (world "${WORLD}")...`);
  const retired = await retiredIds(sb);
  await resetDemoData(sb, [...Object.values(userIds), ...retired.map((r) => r.id)]);
  await deleteRetired(sb, retired);
  await insertAll(sb, sc);
  if (RICH) await insertGrants(sb, userIds, now);
  await insertTopUps(sb, url, password, sc);
  await verifySeed(sb, sc);

  // The director account drives the clock (set_clock / reset_clock check this table).
  await must('directors', sb.from('directors').upsert({ user_id: userIds[DIRECTOR_KEY] }).select());
  console.log(`director -> ${director.username} (${userIds[DIRECTOR_KEY]})`);
  console.log(`Done. ${director.username} uses DEMO_PASSWORD. The other demo users use their username as the password. Virtual now was ${now}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
