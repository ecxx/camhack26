// Demo seed. Run with `npm run seed` (tsx). Uses the SERVICE ROLE key, so it
// reads .env.seed.local and must never be imported by the app.
//
//   .env.seed.local:
//     SUPABASE_URL=https://xxxx.supabase.co
//     SUPABASE_SERVICE_ROLE_KEY=...
//     DEMO_PASSWORD=...            (shared password for the 4 demo accounts)
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
// The engine is pure TS, so scripts can reuse it directly:
// import { buildFlight, solveCatch } from '../src/engine';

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
loadEnv('.env.seed.local');

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (put them in .env.seed.local).');
  process.exit(1);
}
const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

// No default: the repo is on GitHub, so a committed password would open the demo accounts to anyone.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD || DEMO_PASSWORD.length < 8) {
  console.error('Set DEMO_PASSWORD (8+ chars) in .env.seed.local.');
  process.exit(1);
}

const DEMO_USERS = [
  { username: 'cam', email: 'cam@pigeonpost.test', lat: 52.2053, lng: 0.1218, label: 'Cambridge', tz: 'Europe/London' },
  { username: 'edi', email: 'edi@pigeonpost.test', lat: 55.9533, lng: -3.1883, label: 'Edinburgh', tz: 'Europe/London' },
  { username: 'bri', email: 'bri@pigeonpost.test', lat: 51.4545, lng: -2.5879, label: 'Bristol', tz: 'Europe/London' },
  { username: 'nyc', email: 'nyc@pigeonpost.test', lat: 40.7128, lng: -74.006, label: 'New York', tz: 'America/New_York' },
];

async function ensureUser(u: (typeof DEMO_USERS)[number]): Promise<string> {
  const { data, error } = await sb.auth.admin.createUser({
    email: u.email,
    password: DEMO_PASSWORD,
    email_confirm: true,
    user_metadata: { username: u.username },
  });
  let id = data?.user?.id;
  if (error) {
    // Already exists: look it up.
    const { data: list, error: e2 } = await sb.auth.admin.listUsers({ perPage: 1000 });
    if (e2) throw e2;
    id = list.users.find((x) => x.email === u.email)?.id;
    if (!id) throw error;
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

async function main() {
  // Virtual "now" comes from the clock row (never Date.now()) so flights are laid out relative to it.
  const { data: clock, error: cErr } = await sb.rpc('now_virtual');
  if (cErr) throw cErr;
  console.log('virtual now:', clock);

  const ids: Record<string, string> = {};
  for (const u of DEMO_USERS) {
    ids[u.username] = await ensureUser(u);
    console.log(`user ${u.username} -> ${ids[u.username]}`);
  }

  // TODO: starter pigeons (3-4 each, varied personalities)
  // TODO: conversations: 1:1 cam<->edi, 3-person group cam/edi/bri
  // TODO: flights laid out relative to virtual now (see TECH.md section 10):
  //   - long message overtaken by a short reply
  //   - rainy-fixture group copy that arrives smudged
  //   - crossing flights with a seed known to swap (scripts/rig-seeds.ts)
  //   - jet-lagged pigeon returning from New York
  //   - freshly launched target for the on-stage interception (rigged to be caught at the Greggs)
  //   - return flight carrying "Seen" landing at the scripted moment
  //   - one lost pigeon, one wild pigeon incoming, one egg about to hatch
  // TODO: re-lay the pre-sent flights relative to virtual now after any clock reset
  // The 'cam' demo account drives the clock (set_clock / reset_clock check this table).
  const { error: dErr } = await sb.from('directors').upsert({ user_id: ids.cam });
  if (dErr) throw dErr;
  console.log(`director -> cam (${ids.cam})`);
  console.log('Seed skeleton done. Demo users share the password in DEMO_PASSWORD.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
