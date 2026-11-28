// Live end-to-end check of the data flow. Run with `npm run e2e` (tsx).
// Drives the real src/api functions against the LIVE Supabase project, as the demo users cam and edi
// and as anon. Anon key only: no service role, no deletes, no clock changes. It writes a few rows
// (a message, a delivery flight, a second message, a system message, an interceptor) for the demo accounts.
// Env: .env.local (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) and .env.seed.local (DEMO_PASSWORD only).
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
import { signInWithPassword } from '../src/api/auth';
import { findOrCreateDirect } from '../src/api/conversations';
import { sendMessage, fetchMessages } from '../src/api/messages';
import { markRead, ensureReturnFlight, returnTiming } from '../src/api/receipts';
import { unsendMessage, UNSEND_BODY } from '../src/api/unsend';
import { createStarterFlock, pigeonStatuses } from '../src/api/pigeons';
import { getSeedBalance } from '../src/api/seeds';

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
const as = (c: SupabaseClient) => setClientForTests(c);

// ------------------------------------------------------------------ reporting
const results: { step: string; name: string; ok: boolean; detail: string }[] = [];
let step = '';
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
  const camDemo = DEMO_USERS.find((u) => u.username === 'cam')!;
  const ediDemo = DEMO_USERS.find((u) => u.username === 'edi')!;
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
    ediProfile = await signInWithPassword(ediDemo.email, PASSWORD!);
    must(ediProfile.id, 'no profile');
    return `username ${ediProfile.username}`;
  });
  if (!camProfile || !ediProfile) return;

  // 3
  step = '3 pigeons';
  as(camC);
  const loadCam = async () => {
    const p = ((await camC.from('pigeons').select('*').eq('owner_id', camProfile.id)).data ?? []) as PigeonRow[];
    const fl = (
      ((await camC.from('flights').select('*').in('pigeon_id', p.map((x) => x.id))).data ?? []) as FlightRow[]
    ).map(flightFromRow);
    return { pigeons: p, status: pigeonStatuses(p, fl, now()) };
  };
  let camState = await loadCam();
  await check('cam has at least 2 home pigeons', async () => {
    let homes = camState.status.filter((s) => s.status === 'home');
    const info = `${camState.pigeons.length} pigeons, ${homes.length} home`;
    if (homes.length < 2) {
      if (camState.pigeons.length === 0) {
        await createStarterFlock();
        camState = await loadCam();
        homes = camState.status.filter((s) => s.status === 'home');
      } else {
        throw new Error(`${info}; createStarterFlock does nothing when the user has pigeons (and the cap is 4)`);
      }
    }
    must(homes.length >= 2, `${info} after the starter flock`);
    return `${info} -> ${homes.length} home`;
  });
  const homes = camState.status.filter((s) => s.status === 'home').map((s) => s.pigeon);

  // 4
  step = '4 conversation';
  let convId = '';
  await check('findOrCreateDirect twice gives the same id', async () => {
    const a = await findOrCreateDirect(ediProfile.id);
    const b = await findOrCreateDirect(ediProfile.id);
    must(a.id === b.id, `ids differ ${a.id} ${b.id}`);
    convId = a.id;
    ids.conversation = a.id;
    return a.id;
  });
  if (!convId || homes.length < 2) return;

  // 5
  step = '5 send';
  let msg1: MessageRow | undefined;
  let flight1: Flight | undefined;
  let flight1Rec: FlightRec | undefined;
  await check('sendMessage -> message + one delivery flight', async () => {
    const r = await sendMessage({
      conversationId: convId,
      body: `${TAG} #1`,
      pigeonByRecipient: { [ediProfile.id]: homes[0].id },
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
    must(flight1Rec.meta.fromUser === camProfile.id && flight1Rec.meta.toUser === ediProfile.id, 'from/to wrong');
    must(f.pigeonId === homes[0].id, 'pigeon is not cam pigeon');
    must(f.arrivesAt > f.departsAt, 'arrivesAt <= departsAt');
    must(f.path.length > 1, `path length ${f.path.length}`);
    const direct = haversineKm([camProfile.home_lng, camProfile.home_lat], [ediProfile.home_lng, ediProfile.home_lat]);
    const ratio = f.distanceKm / direct;
    must(Math.abs(ratio - 1) <= 0.3, `distanceKm ${f.distanceKm.toFixed(0)} vs haversine ${direct.toFixed(0)}`);
    return `${f.distanceKm.toFixed(0)} km (haversine ${direct.toFixed(0)}), ${f.path.length} points, ${((f.arrivesAt - f.departsAt) / 3600_000).toFixed(1)} h`;
  });
  if (!flight1 || !msg1) return;
  const flightId = flight1.id;

  // 6
  step = '6 RLS + tracker';
  await check('edi can select the flight', async () => {
    const r = await ediC.from('flights').select('id').eq('id', flightId);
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
  as(ediC);
  await check('markRead creates a flight_reads row', async () => {
    const r = await markRead(flightId);
    must(r.flight_id === flightId && r.reader_id === ediProfile.id, 'row mismatch');
    const sel = await ediC.from('flight_reads').select('*').eq('flight_id', flightId);
    must((sel.data ?? []).length === 1, 'row not found');
  });
  await check('markRead again is idempotent', async () => {
    const r = await markRead(flightId);
    must(r.flight_id === flightId, 'row mismatch');
  });
  await check('ensureReturnFlight: not due before landing (null) or a valid return', async () => {
    const r = await ensureReturnFlight(flightId);
    if (r === null) {
      const t = returnTiming({ parent: flight1!, readAt: now(), interceptChild: null });
      must(t != null, 'returnTiming null');
      return `null (delivery lands in ${((flight1!.arrivesAt - now()) / 3600_000).toFixed(1)} h); returnTiming reason ${t.reason}, dueAt = arrivesAt (${t.dueAt === flight1!.arrivesAt})`;
    }
    ids.flights.push(r.flight.id);
    must(r.flight.kind === 'return' && r.flight.parentFlightId === flightId, 'not a return of the delivery');
    must(r.flight.pigeonId === homes[0].id, 'wrong pigeon');
    must(r.meta.fromUser === ediProfile.id && r.meta.toUser === camProfile.id, 'from/to wrong');
    const p = r.flight.path;
    must(p.length > 1, 'path too short');
    const first = p[0];
    const last = p[p.length - 1];
    must(haversineKm(last, [camProfile.home_lng, camProfile.home_lat]) < 5, 'return does not end at cam home');
    must(haversineKm(first, flight1!.path[flight1!.path.length - 1]) < 5, 'return does not start at edi end');
    const again = await ensureReturnFlight(flightId);
    must(again?.flight.id === r.flight.id, 'second call gave another row');
    return `return ${r.flight.id}`;
  });
  await check('ensureReturnFlight on an existing landed delivery returns the existing return (if any)', async () => {
    const rows = ((await ediC.from('flights').select('*').eq('kind', 'return')).data ?? []) as FlightRow[];
    const existing = rows.find((r) => r.parent_flight_id && r.from_user && r.to_user);
    if (!existing) return 'skipped (no existing return visible to edi)';
    const r = await ensureReturnFlight(existing.parent_flight_id!);
    must(r?.flight.id === existing.id, 'did not return the existing return row');
    return `same row ${existing.id}`;
  });

  // 8
  step = '8 unsend';
  as(camC);
  let msg2: MessageRow | undefined;
  let flight2: Flight | undefined;
  await check('second message with another home pigeon', async () => {
    const r = await sendMessage({
      conversationId: convId,
      body: `${TAG} #2`,
      pigeonByRecipient: { [ediProfile.id]: homes[1].id },
    });
    msg2 = r.message;
    ids.messages.push(r.message.id);
    flight2 = r.flights[0].flight;
    ids.flights.push(flight2.id);
    return `message ${r.message.id}, flight ${flight2.id}`;
  });
  if (msg2 && flight2) {
    const m2 = msg2;
    const f2 = flight2;
    const third = camState.pigeons.map((p) => p.id).filter((id) => id !== homes[0].id && id !== homes[1].id);
    const chaserId = homes[2]?.id ?? third[0];
    await check('unsendMessage -> system message + intercept flight', async () => {
      must(chaserId, 'cam has no third pigeon to chase with (needs 3 pigeons, 1 outbound for each delivery)');
      const r = await unsendMessage({
        messageId: m2.id,
        targets: [{ deliveryFlightId: f2.id, pigeonId: chaserId }],
      });
      ids.messages.push(r.systemMessage.id);
      must(r.systemMessage.is_system && r.systemMessage.body === UNSEND_BODY, 'system message wrong');
      must(r.systemMessage.reply_to === m2.id, 'reply_to wrong');
      must(r.intercepts.length === 1, `${r.intercepts.length} intercepts`);
      const ic = r.intercepts[0].flight;
      ids.flights.push(ic.id);
      must(ic.kind === 'intercept' && ic.parentFlightId === f2.id, 'intercept shape wrong');
      must((ic.caughtAt == null) === (ic.catchKm == null), `caughtAt ${ic.caughtAt} catchKm ${ic.catchKm}`);
      return `system ${r.systemMessage.id}, intercept ${ic.id}, ${ic.caughtAt != null ? `caught at ${ic.catchKm?.toFixed(0)} km` : 'escaped'}`;
    });
    await check('second unsend of the same target fails', async () => {
      try {
        await unsendMessage({ messageId: m2.id, targets: [{ deliveryFlightId: f2.id, pigeonId: chaserId ?? homes[0].id }] });
      } catch (e) {
        return `rejected: ${(e as { code?: string }).code}`;
      }
      throw new Error('second unsend succeeded');
    });
  }

  // 9
  step = '9 seeds';
  await check('getSeedBalance returns a number', async () => {
    const n = await getSeedBalance();
    must(typeof n === 'number' && Number.isFinite(n), `got ${String(n)}`);
    return `balance ${n}`;
  });

  // 10
  step = '10 pure';
  await check('derivePigeonStatus of the step 5 pigeon is outbound', async () => {
    const own = ((await camC.from('flights').select('*').eq('pigeon_id', homes[0].id)).data ?? []) as FlightRow[];
    const fl = own.map(flightFromRow);
    const s = derivePigeonStatus(homes[0].id, fl, now());
    must(s === 'outbound', `status ${s}`);
  });
  await check('feedWithOutcome has no entry after now', async () => {
    const t = now();
    const feed = feedWithOutcome(flight1!, t);
    must(feed.every((e) => e.atMs <= t), 'an entry is in the future');
    return `${feed.length} entries`;
  });
  await check('fetchMessages sees both bodies', async () => {
    const rows = await fetchMessages(camC, convId);
    must(rows.some((r) => r.body === `${TAG} #1`) && rows.some((r) => r.body === `${TAG} #2`), 'missing');
  });
}

await main();
const fails = results.filter((r) => !r.ok);
console.log('\nSummary');
console.log(`  PASS ${results.length - fails.length}   FAIL ${fails.length}`);
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  [${r.step}] ${r.name}`);
console.log('\nCreated');
console.log(`  conversation: ${ids.conversation}`);
console.log(`  messages:     ${ids.messages.join(', ')}`);
console.log(`  flights:      ${ids.flights.join(', ')}`);
process.exit(fails.length ? 1 : 0);
