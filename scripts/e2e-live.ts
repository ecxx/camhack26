// Live end-to-end check of the data flow. Run with `npm run e2e` (tsx).
// Drives the real src/api functions against the LIVE Supabase project, as the demo users harriet (key cam) and callum (key edi)
// and as anon. Anon key only: no service role, no deletes, no clock changes. It writes a few rows
// (a message, a delivery flight, a second message, a system message, an interceptor) for the demo accounts.
// The breadcrumbs and eggs checks (step 2b) write nothing: a write that is allowed is a duplicate (23505).
// `npm run e2e -- --scatter` also scatters breadcrumbs as cam: it spends 10 seeds and a wild pigeon lands later.
// `npm run e2e -- --signup` also makes a new account `e2e<random>` (password sign-up), logs out and signs in again.
//   It needs "Confirm email" off in Supabase (task S20). The default run makes no account.
// `npm run e2e -- --upgrades` also runs the checks of migration 0010 (step 11, task 21). Run it AFTER `supabase db push`.
//   It needs seeds: seed the demo accounts with `npm run seed -- --rich`. It buys a battery pack (40 seeds) for a pigeon of edi.
// Env: .env.local (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) and .env.seed.local (DEMO_PASSWORD only, for harriet).
// callum signs in with its username as the password (the seed rule). In this file, `cam`/`edi`/`bri` are the keys.
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEMO_USERS } from './lib/demo';
import { feedWithOutcome, haversineKm, type Flight } from '../src/engine';
import { now } from '../src/clock';
import {
  derivePigeonStatus,
  flightFromRow,
  getTracker,
  type FlightRow,
  type FlightRec,
  type MessageRow,
  type PigeonRow,
  type UserRow,
} from '../src/api/contract';
import { setClientForTests } from '../src/api/internal';
import { isUsernameAvailable, signInWithPassword, signInWithUsername, signOut, signUpWithPassword } from '../src/api/auth';
import { findOrCreateDirect } from '../src/api/conversations';
import { sendMessage, fetchMessages } from '../src/api/messages';
import { markRead, ensureReturnFlight, returnTiming } from '../src/api/receipts';
import { unsendMessage, UNSEND_BODY } from '../src/api/unsend';
import { createStarterFlock, pigeonStatuses } from '../src/api/pigeons';
import { getSeedBalance } from '../src/api/seeds';
import { buyUpgrade, UPGRADE_CATALOG } from '../src/api/upgrades';
import { scatterBreadcrumbs } from '../src/api/lures';
import { BREADCRUMB_COST_SEEDS, type EggRow, type LureRow } from '../src/api/contract';

function loadEnv(file: string) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    /* no file */
  }
}
loadEnv('.env.local');
loadEnv('.env.seed.local');

const URL = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;
const PASSWORD = process.env.DEMO_PASSWORD;
if (!URL || !ANON || !PASSWORD) {
  console.error('Missing VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY or DEMO_PASSWORD (values are never printed).');
  process.exit(1);
}

const mk = () => createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const anonC = mk();
const camC = mk();
const ediC = mk();
const briC = mk();
const as = (c: SupabaseClient) => setClientForTests(c);

// ------------------------------------------------------------------ reporting
const results: { step: string; name: string; ok: boolean; detail: string }[] = [];
let step = '';
let skipped = false;
const scrub = (s: string) => s.split(ANON).join('<key>').split(PASSWORD).join('<pw>');
function record(name: string, ok: boolean, detail = '') {
  results.push({ step, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${step}] ${name}${detail ? ` - ${scrub(detail)}` : ''}`);
}
async function check(name: string, fn: () => Promise<string | void> | string | void) {
  try {
    const d = await fn();
    record(name, true, d ?? '');
  } catch (e) {
    const err = e as { code?: string; message?: string };
    record(name, false, `${err.code ? `${err.code}: ` : ''}${err.message ?? String(e)}`);
  }
}
function must(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const TAG = `e2e test ${new Date().toISOString().slice(0, 10)}`;
const ids = { conversation: '', messages: [] as string[], flights: [] as string[] };

async function main() {
  const camDemo = DEMO_USERS.find((u) => u.key === 'cam')!;
  const ediDemo = DEMO_USERS.find((u) => u.key === 'edi')!;
  let camProfile!: UserRow;
  let ediProfile!: UserRow;

  // 1
  step = '1 anon';
  as(anonC);
  await check('server_now RPC', async () => {
    const r = await anonC.rpc('server_now');
    if (r.error) throw r.error;
    const n = Number(r.data);
    must(Number.isFinite(n) && Math.abs(n - Date.now()) < 24 * 3600_000, `odd value ${r.data}`);
    return `skew ${Math.round(n - Date.now())} ms`;
  });
  await check('getTracker(random uuid) is null', async () => {
    const t = await getTracker(crypto.randomUUID());
    must(t === null, 'expected null');
  });
  await check('isUsernameAvailable as anon: the director name is taken, in any case (migration 0008)', async () => {
    must((await isUsernameAvailable(camDemo.username)) === false, `${camDemo.username} is available`);
    must((await isUsernameAvailable(` ${camDemo.username.toUpperCase()} `)) === false, `${camDemo.username.toUpperCase()} is available`);
  });
  await check('isUsernameAvailable as anon: a random name is free', async () => {
    const name = `free${Math.random().toString(36).slice(2, 10)}`;
    must((await isUsernameAvailable(name)) === true, `${name} is taken`);
  });

  // 2
  step = '2 sign in';
  as(camC);
  await check('sign in cam, profile row', async () => {
    camProfile = await signInWithPassword(camDemo.email, PASSWORD!);
    must(camProfile.id, 'no profile');
    return `username ${camProfile.username}`;
  });
  as(ediC);
  await check('sign in edi, profile row', async () => {
    ediProfile = await signInWithUsername(ediDemo.username, ediDemo.username);
    must(ediProfile.id, 'no profile');
    return `username ${ediProfile.username}`;
  });
  if (!camProfile || !ediProfile) return;

  // 1c: the seeded flight_swaps row (bri and edi cross near Liverpool). Read-only. TECH 8.9, task 16.
  step = '1c swaps';
  const briDemo = DEMO_USERS.find((u) => u.key === 'bri')!;
  let briProfile: UserRow | undefined;
  as(briC);
  await check('sign in bri, profile row', async () => {
    briProfile = await signInWithUsername(briDemo.username, briDemo.username);
    must(briProfile.id, 'no profile');
  });
  as(ediC);
  if (briProfile) {
    const bri = briProfile;
    type SwapRow = { flight_a: string; flight_b: string; at: number; near_label: string };
    let seeded: SwapRow | undefined;
    await check('edi can read the seeded bri/edi flight_swaps row', async () => {
      const sw = await ediC.from('flight_swaps').select('*');
      if (sw.error) throw sw.error;
      const rows = (sw.data ?? []) as SwapRow[];
      const fl = await ediC.from('flights').select('id,from_user,to_user').in('id', rows.flatMap((r) => [r.flight_a, r.flight_b]));
      if (fl.error) throw fl.error;
      const users = new Map((fl.data ?? []).map((f: { id: string; from_user: string; to_user: string }) => [f.id, new Set([f.from_user, f.to_user])]));
      seeded = rows.find((r) => {
        const a = users.get(r.flight_a);
        const b = users.get(r.flight_b);
        return !!a && !!b && a.has(bri.id) && a.has(ediProfile.id) && b.has(bri.id) && b.has(ediProfile.id);
      });
      must(seeded, `no bri/edi swap among ${rows.length} rows (is the seed loaded?)`);
      must(typeof seeded.at === 'number' && seeded.near_label.length > 0, 'bad row');
      return `${seeded.flight_a.slice(0, 8)} x ${seeded.flight_b.slice(0, 8)} near ${seeded.near_label}`;
    });
    await check('bri can read the same flight_swaps row', async () => {
      must(seeded, 'no seeded row');
      const r = await briC.from('flight_swaps').select('*').eq('flight_a', seeded.flight_a).eq('flight_b', seeded.flight_b);
      if (r.error) throw r.error;
      must((r.data ?? []).length === 1, `${(r.data ?? []).length} rows`);
    });
    await check('anon cannot read flight_swaps', async () => {
      const r = await anonC.from('flight_swaps').select('*');
      must(r.error != null || (r.data ?? []).length === 0, `anon saw ${(r.data ?? []).length} rows`);
      return r.error ? `error ${r.error.code}` : '0 rows';
    });
  }

  // 2b: breadcrumbs and eggs (tasks 18, 19). RLS refusals and unique rules only, no new rows.
  step = '2b lures and eggs';
  as(camC);
  const camLures = ((await camC.from('lures').select('*').eq('user_id', camProfile.id)).data ?? []) as LureRow[];
  const camEggs = ((await camC.from('eggs').select('*').eq('owner_id', camProfile.id)).data ?? []) as EggRow[];
  await check('cam can read own lures and eggs; each lure has a wild flight to cam', async () => {
    for (const l of camLures) {
      const f = (await camC.from('flights').select('*').eq('id', l.flight_id).maybeSingle()).data as FlightRow | null;
      must(f && f.kind === 'wild' && f.to_user === camProfile.id && f.from_user === null, `lure ${l.id}: bad flight`);
    }
    return `${camLures.length} lures, ${camEggs.length} eggs`;
  });
  await check('RLS refuses a lure without a wild flight of mine', async () => {
    const id = crypto.randomUUID();
    const r = await camC.from('lures').insert({ id, user_id: camProfile.id, placed_at: Math.round(now()), flight_id: id });
    must(r.error, 'insert succeeded');
    return `code ${r.error.code}`;
  });
  await check('RLS refuses an egg of a pigeon of another user', async () => {
    const other = ((await camC.from('pigeons').select('id').eq('owner_id', ediProfile.id).limit(1)).data ?? [])[0] as { id: string } | undefined;
    must(other, 'edi has no pigeon');
    const t = Math.round(now());
    const r = await camC.from('eggs').insert({ owner_id: camProfile.id, parent_pigeon_id: other.id, milestone: 999, laid_at: t, hatch_at: t + 1 });
    must(r.error, 'insert succeeded');
    return `code ${r.error.code}`;
  });
  if (camLures[0]) {
    await check('a second lure for the same wild flight gives 23505', async () => {
      const l = camLures[0];
      const r = await camC.from('lures').insert({ id: crypto.randomUUID(), user_id: camProfile.id, placed_at: l.placed_at, flight_id: l.flight_id });
      must(r.error?.code === '23505', `got ${r.error?.code ?? 'success'}`);
    });
  } else record('a second lure for the same wild flight gives 23505', true, 'SKIP: cam has no lure');
  if (camEggs[0]) {
    await check('a second egg for the same (parent, milestone) gives 23505', async () => {
      const e = camEggs[0];
      const r = await camC.from('eggs').insert({ owner_id: camProfile.id, parent_pigeon_id: e.parent_pigeon_id, milestone: e.milestone, laid_at: e.laid_at, hatch_at: e.hatch_at });
      must(r.error?.code === '23505', `got ${r.error?.code ?? 'success'}`);
    });
  } else record('a second egg for the same (parent, milestone) gives 23505', true, 'SKIP: cam has no egg');
  if (process.argv.includes('--signup')) {
    // Own client: the new account must not replace the session of cam or edi.
    const newC = mk();
    as(newC);
    const username = `e2e${Math.random().toString(36).slice(2, 10)}`;
    const password = `pw-${crypto.randomUUID()}`;
    const camLoft = camProfile;
    step = '2c sign up';
    await check('signUpWithPassword makes a profile and 2 starter pigeons', async () => {
      const out = await signUpWithPassword({
        username,
        password,
        homeLat: camLoft.home_lat,
        homeLng: camLoft.home_lng,
        homeLabel: camLoft.home_label,
        tz: camLoft.tz,
      });
      must(out.profile.username === username, 'wrong username');
      must(out.pigeons.length === 2, `${out.pigeons.length} pigeons`);
      return `username ${username}`;
    });
    await check('log out, then signInWithUsername with the same password', async () => {
      await signOut();
      const p = await signInWithUsername(username, password);
      must(p.username === username, 'wrong profile');
    });
    await check('a wrong password gives forbidden', async () => {
      await signOut();
      try {
        await signInWithUsername(username, `${password}x`);
      } catch (e) {
        must((e as { code?: string }).code === 'forbidden', `code ${(e as { code?: string }).code}`);
        return;
      }
      throw new Error('sign-in succeeded');
    });
    await signOut().catch(() => undefined);
    as(camC);
    step = '2b lures and eggs';
  }
  if (process.argv.includes('--scatter')) {
    await check('scatterBreadcrumbs: seed_spend, wild flight and lure (same id)', async () => {
      const before = await getSeedBalance();
      if (before < BREADCRUMB_COST_SEEDS) return `SKIP: balance ${before}`;
      const { lure, flight } = await scatterBreadcrumbs();
      ids.flights.push(flight.flight.id);
      must(lure.id === flight.flight.id && lure.flight_id === flight.flight.id, 'lure id is not the flight id');
      must(flight.flight.kind === 'wild' && flight.flight.pigeonId === null, 'not a wild flight');
      must(flight.meta.toUser === camProfile.id && flight.meta.fromUser === null && flight.meta.conversationId === null, 'bad meta');
      const km = haversineKm(flight.meta.origin, [camProfile.home_lng, camProfile.home_lat]);
      must(km >= 15 && km <= 85, `origin ${km.toFixed(1)} km from home`);
      const row = (await camC.from('lures').select('*').eq('id', lure.id).maybeSingle()).data as LureRow | null;
      must(row, 'lure row not readable');
      const after = await getSeedBalance();
      must(after === before - BREADCRUMB_COST_SEEDS, `balance ${before} -> ${after}`);
      return `lure ${lure.id}, ${km.toFixed(1)} km, lands ${new Date(flight.flight.arrivesAt).toISOString()} (virtual)`;
    });
  }

  // 11: upgrades (migration 0010, task 21). Off by default. It runs before step 3, because it needs
  // no home pigeons and a SKIP in step 3 stops the run.
  if (process.argv.includes('--upgrades')) await upgradeChecks(ediC, camC, anonC);

  // 3: pick a sender with 2 home pigeons (the test sends one message and chases it with a second pigeon).
  step = '3 pigeons';
  type Side = { name: string; c: SupabaseClient; profile: UserRow };
  const sides: Side[] = [
    { name: 'cam', c: camC, profile: camProfile },
    { name: 'edi', c: ediC, profile: ediProfile },
  ];
  const homePigeons = async (s: Side) => {
    const p = ((await s.c.from('pigeons').select('*').eq('owner_id', s.profile.id)).data ?? []) as PigeonRow[];
    const fl = (((await s.c.from('flights').select('*')).data ?? []) as FlightRow[]).map(flightFromRow);
    return { all: p, homes: pigeonStatuses(p, fl, now()).filter((x) => x.status === 'home').map((x) => x.pigeon) };
  };
  let found: { side: Side; homes: PigeonRow[] } | undefined;
  const counts: string[] = [];
  for (const s of sides) {
    as(s.c);
    let h = await homePigeons(s);
    if (h.all.length === 0) {
      await createStarterFlock();
      h = await homePigeons(s);
    }
    counts.push(`${s.name} ${h.homes.length}/${h.all.length} home`);
    if (!found && h.homes.length >= 2) found = { side: s, homes: h.homes };
  }
  if (!found) {
    console.log(`SKIP  [${step}] no demo account has 2 home pigeons (${counts.join(', ')}).`);
    console.log('      Wait until the pigeons land, or reset the demo data: npm run seed -- --world rehearsal');
    skipped = true;
    return;
  }
  const sender = found.side;
  const homes = found.homes;
  const recip = sides.find((s) => s !== sender)!;
  record(`sender ${sender.name} has 2 home pigeons`, true, counts.join(', '));

  // 4
  step = '4 conversation';
  as(sender.c);
  let convId = '';
  await check('findOrCreateDirect twice gives the same id', async () => {
    const a = await findOrCreateDirect(recip.profile.id);
    const b = await findOrCreateDirect(recip.profile.id);
    must(a.id === b.id, `ids differ ${a.id} ${b.id}`);
    convId = a.id;
    ids.conversation = a.id;
    return a.id;
  });
  await check('find_or_create_direct RPC exists (migration 0006)', async () => {
    const r = await sender.c.rpc('find_or_create_direct', { p_other: recip.profile.id });
    if (r.error) throw r.error;
    must((r.data as { id?: string })?.id === convId, 'RPC gave another conversation');
  });
  if (!convId) return;

  // 5
  step = '5 send';
  let msg1: MessageRow | undefined;
  let flight1: Flight | undefined;
  let flight1Rec: FlightRec | undefined;
  let interceptFlight: Flight | undefined;
  await check('sendMessage -> message + one delivery flight', async () => {
    const r = await sendMessage({
      conversationId: convId,
      body: `${TAG} #1`,
      pigeonByRecipient: { [recip.profile.id]: homes[0].id },
    });
    msg1 = r.message;
    ids.messages.push(r.message.id);
    must(r.flights.length === 1, `${r.flights.length} flights`);
    flight1Rec = r.flights[0];
    flight1 = flight1Rec.flight;
    ids.flights.push(flight1.id);
    return `message ${r.message.id}, flight ${flight1.id}`;
  });
  await check('delivery flight shape', async () => {
    must(flight1 && flight1Rec, 'no flight');
    const f = flight1;
    must(f.kind === 'delivery', `kind ${f.kind}`);
    must(flight1Rec.meta.fromUser === sender.profile.id && flight1Rec.meta.toUser === recip.profile.id, 'from/to wrong');
    must(f.pigeonId === homes[0].id, 'pigeon is not the sender pigeon');
    must(f.arrivesAt > f.departsAt, 'arrivesAt <= departsAt');
    must(f.path.length > 1, `path length ${f.path.length}`);
    const direct = haversineKm([sender.profile.home_lng, sender.profile.home_lat], [recip.profile.home_lng, recip.profile.home_lat]);
    const ratio = f.distanceKm / direct;
    must(Math.abs(ratio - 1) <= 0.3, `distanceKm ${f.distanceKm.toFixed(0)} vs haversine ${direct.toFixed(0)}`);
    return `${f.distanceKm.toFixed(0)} km (haversine ${direct.toFixed(0)}), ${f.path.length} points, ${((f.arrivesAt - f.departsAt) / 3600_000).toFixed(1)} h`;
  });
  if (!flight1 || !msg1) return;
  const flightId = flight1.id;
  const m1 = msg1;

  // 6
  step = '6 RLS + tracker';
  await check(`${recip.name} can select the flight`, async () => {
    const r = await recip.c.from('flights').select('id').eq('id', flightId);
    if (r.error) throw r.error;
    must((r.data ?? []).length === 1, `${(r.data ?? []).length} rows`);
  });
  await check('anon cannot select the flight', async () => {
    const r = await anonC.from('flights').select('id').eq('id', flightId);
    must(r.error != null || (r.data ?? []).length === 0, `anon saw ${(r.data ?? []).length} rows`);
    return r.error ? `error ${r.error.code}` : '0 rows';
  });
  await check('anon getTracker has the flight and no message body', async () => {
    as(anonC);
    const t = await getTracker(flightId);
    must(t && t.flight.id === flightId, 'no tracker payload');
    const json = JSON.stringify(t);
    must(!json.includes(TAG), 'body found in the tracker JSON');
    must(!/"body"/.test(json), 'a body key is in the tracker JSON');
    return `labels ${t.fromLabel} -> ${t.toLabel}`;
  });

  // 7
  step = '7 receipts';
  as(recip.c);
  await check('markRead creates a flight_reads row', async () => {
    const r = await markRead(flightId);
    must(r.flight_id === flightId && r.reader_id === recip.profile.id, 'row mismatch');
    const sel = await recip.c.from('flight_reads').select('*').eq('flight_id', flightId);
    must((sel.data ?? []).length === 1, 'row not found');
  });
  await check('markRead again is idempotent', async () => {
    const r = await markRead(flightId);
    must(r.flight_id === flightId, 'row mismatch');
  });
  await check('ensureReturnFlight: not due before landing (null)', async () => {
    const r = await ensureReturnFlight(flightId);
    must(r === null, 'a return was created before the delivery landed');
    const t = returnTiming({ parent: flight1!, readAt: now(), interceptChild: null });
    must(t != null && t.dueAt === flight1!.arrivesAt, 'returnTiming: dueAt is not arrivesAt');
    return `null (lands in ${((flight1!.arrivesAt - now()) / 3600_000).toFixed(1)} h); reason ${t.reason}`;
  });
  await check('ensureReturnFlight on a landed delivery gives one return (23505 rule)', async () => {
    const rows = ((await recip.c.from('flights').select('*').eq('kind', 'return')).data ?? []) as FlightRow[];
    const existing = rows.find((r) => r.parent_flight_id && r.from_user === recip.profile.id);
    if (!existing) return 'skipped (no landed delivery with a return)';
    const r = await ensureReturnFlight(existing.parent_flight_id!);
    must(r?.flight.id === existing.id, 'did not return the existing return row');
    return `same row ${existing.id}`;
  });

  // 8: unsend message #1 with the second home pigeon (all checks on flight 1 are done).
  step = '8 unsend';
  as(sender.c);
  await check('unsendMessage -> system message + intercept flight', async () => {
    const r = await unsendMessage({ messageId: m1.id, targets: [{ deliveryFlightId: flightId, pigeonId: homes[1].id }] });
    ids.messages.push(r.systemMessage.id);
    must(r.systemMessage.is_system && r.systemMessage.body === UNSEND_BODY, 'system message wrong');
    must(r.systemMessage.reply_to === m1.id, 'reply_to wrong');
    must(r.intercepts.length === 1, `${r.intercepts.length} intercepts`);
    const ic = r.intercepts[0].flight;
    interceptFlight = ic;
    ids.flights.push(ic.id);
    must(ic.kind === 'intercept' && ic.parentFlightId === flightId, 'intercept shape wrong');
    must(ic.pigeonId === homes[1].id, 'chaser pigeon wrong');
    must((ic.caughtAt == null) === (ic.catchKm == null), `caughtAt ${ic.caughtAt} catchKm ${ic.catchKm}`);
    return `system ${r.systemMessage.id}, intercept ${ic.id}, ${ic.caughtAt != null ? `caught at ${ic.catchKm?.toFixed(0)} km` : 'escaped'}`;
  });
  await check('second unsend of the same target fails', async () => {
    try {
      await unsendMessage({ messageId: m1.id, targets: [{ deliveryFlightId: flightId, pigeonId: homes[1].id }] });
    } catch (e) {
      return `rejected: ${(e as { code?: string }).code}`;
    }
    throw new Error('second unsend succeeded');
  });

  // 9
  step = '9 seeds';
  await check('getSeedBalance returns a number', async () => {
    const n = await getSeedBalance();
    must(typeof n === 'number' && Number.isFinite(n), `got ${String(n)}`);
    return `balance ${n}`;
  });

  // 10
  step = '10 pure';
  await check('derivePigeonStatus: outbound until the catch, then waiting', async () => {
    const ic = interceptFlight;
    must(ic, 'no intercept flight (step 8 failed)');
    const fl = (((await sender.c.from('flights').select('*')).data ?? []) as FlightRow[]).map(flightFromRow);
    const t = now();
    const a = derivePigeonStatus(homes[0].id, fl, t);
    const b = derivePigeonStatus(homes[1].id, fl, t);
    const caught = ic.caughtAt != null && t >= ic.caughtAt;
    const want = caught ? 'waiting' : 'outbound';
    must(a === want && b === want, `statuses ${a}, ${b}; wanted ${want}; caughtAt ${ic.caughtAt}`);
    // Time-independent check of the state just before the catch.
    const t0 = (ic.caughtAt ?? ic.departsAt) - 1;
    if (t0 >= ic.departsAt) {
      const a0 = derivePigeonStatus(homes[0].id, fl, t0);
      const b0 = derivePigeonStatus(homes[1].id, fl, t0);
      must(a0 === 'outbound' && b0 === 'outbound', `before the catch: statuses ${a0}, ${b0}; wanted outbound; caughtAt ${ic.caughtAt}`);
      return `${a}, ${b} (outbound before the catch)`;
    }
    return `${a}, ${b} (caught at departure, pre-catch check skipped)`;
  });
  await check('feedWithOutcome has no entry after now', async () => {
    const t = now();
    const feed = feedWithOutcome(flight1!, t);
    must(feed.every((e) => e.atMs <= t), 'an entry is in the future');
    return `${feed.length} entries`;
  });
  await check('fetchMessages sees the message and the system message', async () => {
    const rows = await fetchMessages(sender.c, convId);
    must(rows.some((r) => r.body === `${TAG} #1`) && rows.some((r) => r.is_system && r.reply_to === m1.id), 'missing');
  });
}

/** Step 11. Needs migration 0010 and `npm run seed -- --rich`. Buys a battery pack for one pigeon of edi (permanent). */
async function upgradeChecks(ediClient: SupabaseClient, camClient: SupabaseClient, anonClient: SupabaseClient) {
  step = '11 upgrades';
  as(ediClient);
  // pigeons_select is `using (true)`: filter by owner, or the list has the pigeons of all users.
  const ediId = (await ediClient.auth.getSession()).data.session?.user.id;
  if (!ediId) {
    record('edi is signed in', false, 'no session');
    return;
  }
  const mine = (
    ((await ediClient.from('pigeons').select('id').eq('owner_id', ediId).order('id')).data ?? []) as { id: string }[]
  ).map((p) => p.id);
  const rows = async () =>
    (((await ediClient.from('pigeon_upgrades').select('pigeon_id, kind, spend_id')).data ?? []) as { pigeon_id: string; kind: string; spend_id: number }[]);
  const spends = async () =>
    (((await ediClient.from('seed_spend').select('id').eq('kind', 'upgrade')).data ?? []) as { id: number }[]).length;
  let bought: string | undefined;

  await check('the prices in buy_upgrade (migration 0010) are the same as UPGRADE_CATALOG', () => {
    const sql = readFileSync('supabase/migrations/0010_upgrades.sql', 'utf8');
    for (const info of Object.values(UPGRADE_CATALOG)) {
      const m = sql.match(new RegExp(`when '${info.kind}' then (\\d+)`));
      must(m, `no price for ${info.kind} in the RPC`);
      must(Number(m[1]) === info.price, `${info.kind}: RPC ${m[1]}, catalog ${info.price}`);
    }
  });
  await check('a purchase with enough seeds makes one spend row and one upgrade row', async () => {
    const have = await rows();
    const pid = mine.find((id) => !have.some((r) => r.pigeon_id === id && r.kind === 'battery_pack'));
    must(pid, 'every pigeon of edi has a battery pack already (nothing to buy)');
    const balance = await getSeedBalance();
    must(balance >= UPGRADE_CATALOG.battery_pack.price, `balance ${balance}: run npm run seed -- --rich`);
    const s0 = await spends();
    await buyUpgrade(pid, 'battery_pack');
    bought = pid;
    const s1 = await spends();
    const after = await rows();
    must(s1 === s0 + 1, `spend rows ${s0} -> ${s1}`);
    must(after.length === have.length + 1 && after.some((r) => r.pigeon_id === pid && r.kind === 'battery_pack'), 'no upgrade row');
    return `balance ${balance} -> ${await getSeedBalance()}`;
  });
  await check('a second purchase of the same kind gives conflict (23505) and no new spend row', async () => {
    must(bought, 'no purchase in the previous check');
    const s0 = await spends();
    const bal0 = await getSeedBalance();
    try {
      await buyUpgrade(bought, 'battery_pack');
    } catch (e) {
      const code = (e as { code?: string }).code;
      must(code === 'conflict', `code ${code}`);
      must((await spends()) === s0 && (await getSeedBalance()) === bal0, 'the spend was not rolled back');
      return 'conflict, spend rolled back';
    }
    throw new Error('second purchase succeeded');
  });
  await check('a purchase with too few seeds gives invalid (23514)', async () => {
    const pid = mine.find((id) => id !== bought) ?? mine[0];
    must(pid, 'edi has no pigeon');
    const balance = await getSeedBalance();
    if (balance >= UPGRADE_CATALOG.gov_drone.price) return `skipped: balance ${balance} is enough for the drone (a purchase would be permanent)`;
    try {
      await buyUpgrade(pid, 'gov_drone');
    } catch (e) {
      const code = (e as { code?: string }).code;
      must(code === 'invalid', `code ${code}`);
      return `balance ${balance}: invalid`;
    }
    throw new Error('purchase with too few seeds succeeded');
  });
  await check('a purchase for a pigeon of another user gives forbidden (42501)', async () => {
    as(camClient);
    const pid = mine[0];
    try {
      await buyUpgrade(pid, 'battery_pack');
    } catch (e) {
      const code = (e as { code?: string }).code;
      must(code === 'forbidden', `code ${code}`);
      return 'forbidden';
    } finally {
      as(ediClient);
    }
    throw new Error('cam bought an upgrade for a pigeon of edi');
  });
  await check('another user (cam) and anon cannot read the pigeon_upgrades rows of edi', async () => {
    const ids = (await rows()).map((r) => r.pigeon_id);
    must(ids.length > 0, 'edi sees no upgrade rows');
    const seen = async (c: SupabaseClient) => ((await c.from('pigeon_upgrades').select('id').in('pigeon_id', ids)).data ?? []).length;
    const a = await seen(camClient);
    const b = await seen(anonClient);
    must(a === 0 && b === 0, `cam sees ${a}, anon sees ${b}`);
  });
  await check('an authenticated user cannot insert into seed_grants', async () => {
    const me = (await ediClient.auth.getSession()).data.session?.user.id;
    const res = await ediClient.from('seed_grants').insert({ user_id: me, amount: 1, reason: 'e2e', at: 0 });
    must(res.error, 'insert succeeded');
    return `rejected: ${res.error.code}`;
  });
}

await main();
const fails = results.filter((r) => !r.ok);
console.log('\nSummary');
console.log(`  PASS ${results.length - fails.length}   FAIL ${fails.length}${skipped ? '   (stopped early: SKIP)' : ''}`);
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  [${r.step}] ${r.name}`);
console.log('\nCreated');
console.log(`  conversation: ${ids.conversation}`);
console.log(`  messages:     ${ids.messages.join(', ')}`);
console.log(`  flights:      ${ids.flights.join(', ')}`);
process.exit(fails.length ? 1 : 0);
