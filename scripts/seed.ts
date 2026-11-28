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
//     DEMO_PASSWORD=...            (the password of `cam`, the director)
//
// Passwords: `cam` uses DEMO_PASSWORD. Every other demo account uses its username (`edi` / `edi`).
// The Auth API rejects a password under 6 characters, so the script sets those with the
// service-role RPC `set_demo_password` (migration 0007).
//
// What it makes (TECH.md section 10): 4 demo users, 17 pigeons, 5 conversations (three 1:1 chats,
// a chat with New York, a 3-person group), their messages, and the delivery and return flights.
// The flights are built with the engine and the recorded fixtures, relative to the virtual "now"
// of the chosen clock world. The rigged seeds come from scripts/rigged-seeds.json (rig-seeds.ts).
//
// Re-running is safe. The script first deletes the previous seed data of the 4 demo accounts
// (and only theirs), then inserts the same rows again. All ids come from (world, label).
// Not seeded: seed_spend rows (the balance is derived from landed returns). With --rich: seed_grants rows.
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEMO_USERS, usesSharedPassword } from './lib/demo';
import { MIN } from './lib/flights';
import { buildScenario, detId, round, swapPairOnly, type Scenario } from './lib/scenario';
import { loadRigged } from './lib/script';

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
  const rows = sc.flights.map((f) => {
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
    },
  ]);
  for (const f of sc.facts) console.log('  -', f);
  console.log('\nNot seeded (not built yet):', sc.skipped.join('; '));
}

// ---------------------------------------------------------------- database
const chunk = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function must<T>(label: string, p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${label}: ${error.message}`);
  return (data ?? []) as NonNullable<T>;
}

async function ensureUser(sb: SupabaseClient, sharedPassword: string, u: (typeof DEMO_USERS)[number]): Promise<string> {
  const shared = usesSharedPassword(u.username);
  // A new account without the shared password gets a random strong password first. set_demo_password replaces it below.
  const password = shared ? sharedPassword : `${crypto.randomUUID()}A1!`;
  const { data, error } = await sb.auth.admin.createUser({
    email: u.email,
    password,
    email_confirm: true,
    user_metadata: { username: u.username },
  });
  let id = data?.user?.id;
  if (error) {
    // Already exists: look it up. Then set the shared password again (DEMO_PASSWORD can change).
    const { data: list, error: e2 } = await sb.auth.admin.listUsers({ perPage: 1000 });
    if (e2) throw e2;
    id = list.users.find((x) => x.email === u.email)?.id;
    if (!id) throw error;
    if (shared) {
      const { error: e3 } = await sb.auth.admin.updateUserById(id, { password: sharedPassword });
      if (e3) throw new Error(`set password of ${u.username}: ${e3.message}`);
    }
  }
  if (!shared) {
    const { error: e4 } = await sb.rpc('set_demo_password', { p_user: id, p_password: u.username });
    if (e4) throw new Error(`set password of ${u.username}: ${e4.message} (is migration 0007_demo_passwords.sql on the database?)`);
  }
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

async function insertAll(sb: SupabaseClient, sc: Scenario) {
  const ins = async (table: string, rows: object[], size = 200) => {
    for (const c of chunk(rows, size)) await must(`insert ${table}`, sb.from(table).insert(c).select());
    console.log(`  inserted ${rows.length} ${table}`);
  };
  await ins('pigeons', sc.pigeons);
  await ins('eggs', sc.eggs);
  await ins('conversations', sc.conversations);
  await ins('conversation_members', sc.members);
  await ins('messages', sc.messages);
  // Parents before children (deliveries, then returns): the parent FK is checked per statement.
  const order = { delivery: 0, intercept: 1, return: 2, wild: 3 } as const;
  const flights = [...sc.flights].sort((a, b) => order[a.flight.kind] - order[b.flight.kind]);
  await ins('flights', flights.map((f) => f.row), 8);
  await ins('lures', sc.lures);
  await ins('flight_reads', sc.reads);
  await ins('flight_swaps', sc.swaps);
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
    const userIds = Object.fromEntries(DEMO_USERS.map((u) => [u.username, detId(`dry:user:${u.username}`)]));
    const sc = buildScenario({ world: WORLD, now, userIds, rigged, targetDepartsInMin: TARGET_IN_MIN, swapTag: SWAP_NOW ? `:now${now}` : undefined });
    if (SWAP_NOW) return insertSwapPair(null, sc);
    printSummary(sc);
    if (RICH) console.log(`\n--rich: would insert ${DEMO_USERS.length} seed_grants rows of ${RICH_SEEDS} seeds (one for each demo account).`);
    console.log('\nAll rows validated with flightToInsert. Nothing was written.');
    return;
  }

  loadEnv('.env.seed.local');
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
    userIds[u.username] = await ensureUser(sb, password, u);
    console.log(`user ${u.username} -> ${userIds[u.username]} (password: ${usesSharedPassword(u.username) ? 'DEMO_PASSWORD' : 'the username'})`);
  }

  if (USERS_ONLY) {
    await must('directors', sb.from('directors').upsert({ user_id: userIds.cam }).select());
    console.log(`director -> cam (${userIds.cam})\nDone (--users-only): no seed data was changed.`);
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
  await resetDemoData(sb, Object.values(userIds));
  await insertAll(sb, sc);
  if (RICH) await insertGrants(sb, userIds, now);

  // The 'cam' demo account drives the clock (set_clock / reset_clock check this table).
  await must('directors', sb.from('directors').upsert({ user_id: userIds.cam }).select());
  console.log(`director -> cam (${userIds.cam})`);
  console.log(`Done. cam uses DEMO_PASSWORD. The other demo users use their username as the password. Virtual now was ${now}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
