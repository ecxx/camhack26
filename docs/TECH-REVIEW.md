# TECH.md review

## Verdict

**Yes, with changes.** The stack (Vite/React/TS, Supabase, MapLibre, turf, Open-Meteo, pure `/engine`) is suitable for the project. The design "flight = stored pure function, clients interpolate" is good. It fits all in-scope features.

All Must-fix items and the accepted Should-fix items are now applied to TECH.md.

The weak points are all in the Supabase model where only the client has logic. RLS cannot do column-level rules or cross-user rules without help. Several "lazy creation" paths are not idempotent. There are also two traps for the clock and the demo, and a few small formula errors. None of them is large, but each one can cause a failure on demo day.

The feature coverage is complete on paper. Must fix #6 and Should fix list the gaps.

---

## Must fix

### M1. RLS cannot express "recipient updates the sender's flight" or "sender updates the target flight"
Postgres RLS works at row level only. Column grants apply to each role, and all users have the role `authenticated`. Because of this, you cannot write "the recipient can change only `read_at`". Two sections break in this way:
- §8.1: the recipient sets `read_at` on a flight that the sender owns.
- §8.3: the sender sets `ended_at`/`outcome` on the target flight.

**Change TECH.md: make flights immutable and move the changes into append-only rows.**
- `flights`: insert-only. Add `created_by uuid default auth.uid()` and `conversation_id`. Do not add an UPDATE policy.
- Put the read state in a new table `flight_reads(flight_id pk, reader_id, read_at)`.
  - Insert policy: `reader_id = auth.uid() and exists (select 1 from flights f where f.id = flight_id and f.to_user = auth.uid())`.
  - The primary key makes it idempotent.
  - The system derives `carries_receipt` of the return flight from this row. It does not store it.
- Do not store the interception outcome on the target.
  - The `intercept` flight carries `catch_km` and `caught_at` (null = escaped). The sender creates this flight, and the sender owns the target.
  - The system derives the effective end of the target: `ended_at = child_intercept?.caught_at`.
  - `positionAt` takes `effectiveEnd(f, children)`.
  - This removes the only UPDATE that the sender needed.
- Insert policy on flights, with one `with check` for each kind:
  ```sql
  create policy flights_ins on flights for insert to authenticated with check (
    created_by = auth.uid() and (
      (kind in ('delivery','intercept','wild') and from_user = auth.uid()) or
      (kind = 'return' and exists (select 1 from flights p where p.id = parent_flight_id
         and auth.uid() in (p.from_user, p.to_user)
         and pigeon_id = p.pigeon_id))
    ));
  ```
  The recipient (read) or the sender (timeout, lost, interception) creates the return flights. Both are parties to the parent.
- SELECT policy: `auth.uid() in (from_user, to_user) or conversation_id in (select conversation_id from conversation_members where user_id = auth.uid())`.
  - Group members need the flights of each other for compare-timelines.
  - Put the membership subquery in a `security definer` helper `is_member(cid)`.
  - Policies that query tables with RLS recurse or become slow. Realtime also evaluates the policy once for each subscriber for each change.
- `users` and `pigeons`: all authenticated users can read them. The client of the recipient needs the pigeon statistics and the tz of the sender to build the return flight. Only the owner can write to them.
- For all actions that must be atomic or cross-user, use a `security definer` RPC. Do not add more policy workarounds. See M2 and M3.

### M2. Public tracker: a view bypasses RLS and lets anyone list every flight
A plain view runs with the rights of its owner. If you grant the view to `anon`, anyone can list all flights (`select * from public_flights`). This defeats the claim that the UUID is unguessable. Realtime also does not support views.

**Change TECH.md §8.5:** use an RPC, `get_tracker(flight_id uuid) returns jsonb`, `security definer`, `grant execute to anon`.
- The RPC returns the flight, its child return/intercept flight, its swap row and the town-milestone inputs.
- It returns no `body`, no `message_id`, and it gives no way to list flights.
- Remove all table access from `anon`.
- The tracker polls the RPC every 5-10s of real time. It does not need Realtime, because it computes positions locally.
- Judges on phones do not sign in, because they use the anon key.

### M3. Lazy-creation races: several are not idempotent
A unique `(parent_flight_id, kind)` prevents duplicate flights. But these problems remain:
1. **Seeds award** (`users.seeds += n` "when a return lands"). When two clients run it, the system counts twice or skips it. The same problem exists for `pigeons.deliveries` (the egg trigger). **Fix:** derive the values.
   - `seeds = Σ ceil(distance_km/10) over landed return flights − Σ spend rows`. Use a `seed_spend(id, user_id, kind, amount)` ledger.
   - Delivery count = the count of the landed deliveries of the pigeon.
   - Egg: `eggs unique(parent_pigeon_id, milestone)` where `milestone = deliveries / 5`.
2. **Hatching and wild arrival:** make the pigeon row deterministic from its parent.
   - Use `pigeons.egg_id unique` and `pigeons.lure_id unique`. Derive the personality from `hash(egg_id/lure_id)`.
   - Create the pigeon lazily on arrival with `on conflict do nothing`.
   - Do not insert a pigeon with an empty owner and update it later. This needs an UPDATE policy on rows without an owner.
   - Derive the `incoming` status from the `lures` row and its flight.
3. **The loser of a conflict must select the row of the winner again.** It must never use its own locally computed flight.
   - §8.1 claims that a late or duplicate insert gives an identical flight. This is false. The weather is fetched at different real times, and the hunger is read from the current `fed_at`.
   - This is not a problem if exactly one row wins and all clients read that row. State this rule explicitly.
   - In the Supabase client, treat error code `23505` as "go and fetch".
4. **Double use of a pigeon:** nothing prevents two tabs or devices from using the same `home` pigeon.
   - For the demo, accept this.
   - Or do the send in one RPC (`send_flights(jsonb[])`). The RPC takes `select ... for update` on the pigeon rows and checks the status.
   - The status check needs the derived rule. Because of this, keep it in the client and accept the race.
5. **No creator for lost flights:** §8.1 covers only read and timeout. For `outcome='lost'` and for interception, the sender creates the "limping home" flight or the "return from catch point" flight. Add this to §8.1 and §8.3 (the client of the sender, on load or when `now() > ended`).

### M4. Clock: rehearsal permanently damages the pre-sent flights, and weather needs a clamp to real time
- Virtual time is `anchorVirtual + realElapsed × mult`. After any warp, even in a rehearsal, virtual time stays ahead of real time. The night-before flights then land early, or they landed before the demo. The rule "leave it at 1× until the demo" does not prevent this.
  **Change TECH.md §2.3 and §10:**
  - (a) Rehearse on a separate Supabase project or a separate clock row. The key of `clock` is `world_id`. The seed script creates a new world.
  - (b) Add a director "reset to real time" that sets `anchorVirtual = real now, mult = 1`. Warn that this moves virtual time backwards, and seed the data again after it.
  - (c) In the seed script, lay out the pre-sent flights again relative to the virtual `now()`. The plan in §10 already does this for the seed data. Make it also cover the real pre-send flights.
- Open-Meteo is queried by virtual time. But it has data only from about 92 days before to 16 days after **real** time. At 3600×, a few minutes put virtual time days ahead. At 600× for an hour, virtual time is 25 days ahead.
  - **Fix:** `weatherTime = min(virtualTime, realNow + 15d)`.
  - For the demo, use `realNow + (virtualTime − virtualNowAtSend)`. A flight that starts after a warp then gets sensible weather.
  - Simplest: sample the weather at `real_now + offset_into_flight`, and ignore the virtual drift.
- Set the clock row through the RPC `set_clock(mult)` with the server `now()`.
  - Do not compute `anchorVirtual = now()` on the client of the director. The skew error is multiplied by the mult.
  - Allow only directors. Use a `directors(user_id)` table that the RPC checks. Do not use RLS on `clock`.
- A client creates a flight at its `now()`. The flight arrives through Realtime after about 0.1-0.5s of real time. At 3600×, this is 6-30 virtual minutes. Because of this, `departs_at` is already in the past when other clients see the flight.
  - This is acceptable (the system derives positions).
  - But a short flight (an interception) can be over when it arrives.
  - Limit the warp for interceptions to 600× during the live interception beat, or accept the rewind. Put this in §10.
- Formula check: `anchorVirtual + (Date.now() + serverSkew − anchorReal) × mult` is correct if `serverSkew = serverNow − Date.now()`. Define the sign in the doc.
  - The ban of `Date.now()` with lint is correct.
  - Also ban `new Date()` without arguments and `performance.timeOrigin`.
  - ESLint: `no-restricted-properties` for `Date.now` and `no-restricted-syntax` for `NewExpression[callee.name='Date'][arguments.length=0]`.
- The `setTimeout` limit is 2^31 ms (about 24.8 days). This is acceptable. Limit the timers and schedule them again when the clock changes, as the doc says.

### M5. Anonymous sign-in and demo accounts
- Anonymous sign-ins have a default rate limit of **30 each hour for each IP**. Supabase recommends CAPTCHA. A hackathon venue has one shared IP. Raise the limit in the dashboard. Do not make the tracker require sign-in.
- Anonymous users have no credentials. If the user clears the storage or changes the device, the account is lost. The "switch user" menu on one laptop cannot sign in again to the anonymous users that the system created before.
  - **Change TECH.md §9:** the seed script creates the 4 demo users with the service role (`auth.admin.createUser` with email and password). The debug menu calls `signInWithPassword`.
  - Use anonymous sign-in only for real sign-up.
  - Keep the service role key in the local seed script. Never put it in the Vite env.
- Enable "Allow anonymous sign-ins" in the Auth settings. It is off by default. Add this to task #1.

### M6. Absent or unclear designs
- **The loss cap "~1 per 8 flights" (§7) breaks the claim that a flight is a pure function.** The cap depends on other flights. **Fix:** remove it and tune the hawk probability of each flight (for example 2% × 8 buckets × 10% ≈ the expected loss rate). Or pass `recentLosses` as a stored input on the flight row.
- **Detours are not geometry.** `positionAt` measures km along a fixed `path`. Because of this, model "detour +5 km / +20–60 km" as a penalty in time only (a segment with `kmPerMs = 0` for `extra_km / speed`). State this. If you do not, the km-along-path model and `distance_km` become different.
- **The "please ignore" message of an escaped chaser:** it needs a `messages` row (is_system, reply_to) that the system creates at launch. It also needs a rule: an `intercept` flight appears in the inbox of the recipient only if `caught_at is null`. §8.3 and §2.2 do not state this.
- **Message bodies in the `messages` table:** the SELECT policy must not be "any conversation member". If it is, recipients (and swap targets) can read messages in flight directly from the API.
  - Use: `sender_id = auth.uid() or exists (select 1 from flights f where f.message_id = id and f.to_user = auth.uid())`.
  - For swaps, add `or exists (select 1 from flight_swaps s join flights f on f.id in (s.flight_a, s.flight_b) where f.to_user = auth.uid() and messages.id in (carried message ids))`.
  - This is awkward. A cleaner option is a `get_inbox()` security-definer RPC that applies the arrival, swap and interception rules on the server with `now_virtual()`.
  - Pick one for the hackathon: the policy above (the UI filters on arrival). Accept that a determined user can read ahead.
- **Seed spend, food:** there is no `feed` formula and no price. Add: `hungry = clamp((now − fed_at − 12h)/24h, 0, 1)`, speed ×(1 − 0.25·hungry). Feeding costs 2 seeds.
- **Personalities:** the data model lists `loyal`/`chaotic`, but §7 defines only `lazy`/`showoff`. Add two modifier objects, or remove them from the enum.
- **Nearest-town labels over the sea:** "last seen over Swindon" on a transatlantic route names Cornwall. Add `if nearest > 80 km → "over the Atlantic"`.

---

## Should fix

1. **Realtime setup.**
   - Add the tables to the `supabase_realtime` publication (`alter publication supabase_realtime add table flights, messages, clock, typing_pings, flight_reads, flight_swaps, lures, eggs;`).
   - `postgres_changes` filters accept a condition on one column and cannot use OR. Subscribe to `flights` without a filter and let RLS filter. Or open two subscriptions (`from_user=eq.me`, `to_user=eq.me`).
   - RLS does not filter DELETE events. Never delete rows. The design already follows this rule.
   - Realtime is single-threaded for each project. This is acceptable at this scale.
   - Always fetch the data again on (re)subscribe, because the client misses events while the tab sleeps.
2. **Typing indicator under warp.** "Visible for a few virtual minutes" is visible for only a few milliseconds at 3600×. Use `visible_until = max(arrival + 5 virtual min, arrival + 8 real s × mult)`, or use the time until the next ping arrives. Pings use a fixed 80 km/h and the straight-line distance. They do not use wind.
3. **The payload formula has a dead zone.** `1 − (chars−40)/600` reaches the clamp 0.65 at 250 characters. The last 30 characters add nothing. Use `1 − 0.35 × (chars−40)/240` for 40..280.
4. **Swap detection scope.**
   - Limit the candidates to flights in the same `conversation_id`. This also fixes the RLS visibility problem and matches the resolution that IDEA proposes.
   - Limit the candidates also to `kind in ('delivery','intercept')`. Returns carry receipts, not scrolls.
   - A closest approach that samples every 1 min can miss two fast flights that cross at an angle. Use the continuous closest approach of segment to segment, or sample at 30s.
   - Two clients that create crossing flights at the same time can both miss each other. This is acceptable, but state that it is intentional.
   - `flight_swaps` insert policy: `auth.uid() in (select created_by from flights where id in (flight_a, flight_b))`. Add a check `flight_a < flight_b`, so the pair is canonical. Add a unique index on each column.
5. **Swap and intercept order:** the swap resolution says that the interceptor "chases the message that the pigeon carries". But the system creates the interceptor from the `message_id` of the target.
   - Define: the interceptor targets a flight, and the "please ignore" system message carries the original `message_id`.
   - If a swap exists on the target at launch, disable unsend for it (the simplest rule).
6. **solveCatch.**
   - A fixed 30s step can skip a catch when the overlap is very short. It also costs `O(duration/step)` for each call.
   - Both functions are piecewise-linear. Solve exactly on the merged list of breakpoints: for each interval, solve `ckm0 + cv·dt = gkm0 + gv·dt`.
   - The function is pure. The creator runs it once and stores the result (`caught_at`). Because of this, float drift across clients does not matter.
   - Handle these cases:
     - The target is already lost before the departure of the chaser. Return null and block the unsend.
     - The chaser state `'lost'`. Check it at time `t`, not only at the end of the timeline.
7. **`positionAt`.** It is correct as written. Edge cases:
   - (a) For flights with `ended_at`, return the state `'intercepted'` when `now ≥ ended_at`.
   - (b) The `lost` check after the timeline uses `f.outcome`. Because of this, truncate the timeline of lost flights at the loss point, and set `arrives_at = loss time`.
   - (c) `t <= s.dur_ms` with a segment of zero duration is acceptable.
   - Build the cumulative km for each path once (cache a `lineString` and its cumulative lengths for each flight). Do not call `turf.along` on a new `lineString` for each frame.
8. **The wind formula** is correct (meteorological "from" → `+180`, `tail = W·cos`, `cross = W·sin`, crab angle through `√(V²−cross²)`). Notes:
   - Open-Meteo gives the 10 m wind in km/h by default. This matches `V` in km/h. Convert to km/ms later.
   - Compute `bearing` for each path segment (the bearing changes along a great circle). Look up the weather by position **and** hour.
   - A segment that crosses an hour boundary needs its own bucket. Or snap the buckets to ≤ 10 km and look up each one.
   - If `cross ≥ V`, the system clamps the bird to the 5 km/h minimum. This is acceptable, but write it in a log.
9. **Jet lag.**
   - Store `sender_tz` on the message, so "sent 09:14 🕰️" stays correct when a user changes home.
   - The return flight departs inside the groggy window by construction. Because of this, the rule works.
   - State the exact formula: `offsetHours = |offset(tzA, t) − offset(tzB, t)|`. Compute it with `Intl.DateTimeFormat` at `arrives_at`.
   - The geocoding result of Open-Meteo already includes `timezone`. For places that the user types in, no extra call is necessary.
   - For homes that the user picks with a map pin, use the forecast call with `timezone=auto`, or the `tz-lookup` package.
10. **Smudge** is deterministic only if the RNG stream is separate.
    - Derive the sub-streams `rng(seed, 'events')`, `'scenic'`, `'smudge'`. Then an absent weather fetch (the fallback path) cannot shift the smudge draws.
    - The seed hash must be a specified function (for example cyrb128 or xmur3 → `mulberry32`). Code that uses `Math.imul` is bit-exact across engines.
    - `Math.sin/cos/exp` are **not** spec-exact across V8 and JavaScriptCore. Never branch on a trig result in code that different clients run again.
    - Store all discrete decisions (events, swaps, catch). Do not compute them again. The design already stores them. State this.
11. **Scenic route with `bezierSpline`.**
    - Its `resolution` option is a time parameter (default 10000). It is not a distance between points. The curve can overshoot the waypoints.
    - Use a hand-written quadratic Bézier through the offset waypoint, sampled to ~60 points. Then compute `distance_km` from the final polyline.
    - Simplify the stored paths to ≤ ~150 points. The `flights` row then stays small.
12. **Hunger set at creation** reads the *current* `fed_at`. For a return flight that the system creates later, this value can be different from the `fed_at` at `departs_at`. Store the `fed_at` history, or accept it. State that the team accepts it.
13. **Tracker spoiler:** the RPC returns the full timeline. A curious judge can read future events in devtools. This is acceptable. Only the UI filter is important.
14. **Attribution:** Open-Meteo data is CC BY 4.0. GeoNames is CC BY 4.0. OpenFreeMap needs "OpenFreeMap © OpenMapTiles, data from OpenStreetMap" (the style shows it). Add a footer line. The free tier of Open-Meteo is for non-commercial use only. This is acceptable for a hackathon.
15. **Supabase free projects pause after about one week without use.** Create the project a few days before the event. Keep a local `supabase start` dump as a fallback.

---

## Estimates (§11)

The estimates are plausible for a senior solo developer on each line. They are optimistic for the team as a whole. These are realistic figures for 3 people:

| Task | TECH.md | Realistic |
|---|---|---|
| #2 engine (weather, timeline builder, events, RNG, tests) | 5 | 8-10 |
| #3 map + clock + director | 5 | 7-8 |
| #4 chat, group send, inbox order, placeholders | 5 | 8 |
| #9 interception end to end | 4 | 6 |
| #1 auth + home pin + geocoding | 2 | 3-4 |
| #11 seed script (seed selection, fixtures, offline) | 3 | 5 |
| RLS, migrations, publication, RPCs (**not listed**) | 0 | 3-4 |

With these figures, the MVP is about 55-60 h, not 40. The MVP + Tier 1 is about 85-90 h. A team of 3 people has approximately 3 × 26 productive hours in a 36 h event, which is about 78 h. So **Tier 1 is only partly possible**, and the cut order in §11 is correct.

Keep the compare view, the tracker and weather damage. Add explicit lines for these tasks:
- integration and bug fixes (about 6 h);
- the mobile layout of the tracker (1 h);
- demo rehearsal (about 3 h).

## Not in §12 (risks)
- The limit for anonymous sign-in on a shared IP (M5), and anonymous accounts that you cannot recover.
- Rehearsal drift of the virtual clock (M4), and the Open-Meteo horizon against the warp.
- Supabase project pause. The Realtime publication is not enabled. Realtime misses events after a tab sleeps.
- Venue wifi: tiles, Supabase and Open-Meteo all depend on it. The offline fallback covers weather and tiles, but not Supabase. Consider a local `supabase start` with a laptop hotspot as the failover.
- Phones of the judges: WebGL for MapLibre on old iOS. Give the tracker a light view without a map (a milestone list and a progress bar) as the default on small screens.
- `Math` trig differences across browsers (Should fix 10).
- The system must treat a unique violation (23505) as a success, and the loser must fetch the row again.

---

## Verified OK

- **Open-Meteo forecast:** `latitude=a,b&longitude=c,d` with commas is supported. A single location returns an object. **Multiple locations return a list**, so the parser must handle both shapes.
  - `timezone=auto` returns `timezone` (IANA), `utc_offset_seconds` and the abbreviation.
  - Hourly `precipitation` is in mm. It is the sum of the **previous hour**.
  - `wind_direction_10m` is in degrees. It is the direction that the wind comes from.
  - `forecast_days` is 0-16. `past_days` is 0-92. https://open-meteo.com/en/docs
- **Open-Meteo free limits:** 600/min, 5,000/h, 10,000/day, 300,000/month. Non-commercial use. CC BY 4.0 attribution. The value "~10k/day" in TECH.md is correct. https://open-meteo.com/en/pricing
- **Open-Meteo geocoding:** the results include `latitude`, `longitude`, `country`, `country_code`, **`timezone`**. `count` is 1-100. One character returns nothing. Two characters match exactly. Three or more characters use prefix match (start autocomplete at ≥3 characters). https://open-meteo.com/en/docs/geocoding-api
- **OpenFreeMap:** no key. The MapLibre style URL is `https://tiles.openfreemap.org/styles/liberty` (also bright, positron). https://openfreemap.org/quick_start/
- **Supabase anonymous sign-in:** `signInAnonymously()`. You must enable it. The role is `authenticated` with the `is_anonymous` JWT claim. The default limit is 30/h/IP. CAPTCHA is recommended. The accounts are lost when the storage is cleared or the device changes. https://supabase.com/docs/guides/auth/auth-anonymous
- **Supabase Realtime `postgres_changes`:**
  - The system checks RLS for each subscriber (the cost grows with the number of subscribers).
  - RLS does not filter DELETE events.
  - Filters are a set of conditions on a single column (eq, neq, lt, gt, in ≤100, and so on) with AND only.
  - The server processes events in one thread. Because of this, the docs advise Broadcast above about 3,000 concurrent subscribers. This is acceptable for the demo.
  - https://supabase.com/docs/guides/realtime/postgres-changes
- **GeoNames `cities15000`:** population > 15,000 or capitals. About 25,000 entries. CC BY 4.0 (attribution is necessary). Trim it to `name, lat, lon, country, population` (about 1 MB JSON), as TECH.md says. https://download.geonames.org/export/dump/readme.txt
- **turf v7:**
  - The per-module packages `@turf/along`, `great-circle`, `bearing`, `length`, `line-slice-along`, `bezier-spline` all exist. They are at 7.4.0 on npm.
  - `along(line, distance, {units})` uses km by default.
  - `greatCircle` returns a `MultiLineString` across the antimeridian (as §12 notes).
  - `lineSliceAlong(line, startKm, stopKm)` is the correct name.
- **Wind-triangle math** in §6 (tail, cross, crab angle, clamp).
- **Clock formula**, and the re-anchor never moves virtual time backwards (with the skew sign convention).
- **Virtual ms in bigint:** the values are much less than 2^53, so `number` in JS is safe.
- **MapLibre `Marker` with DOM element plus rAF** is acceptable up to about 20 pigeons.

---

## Recommended scaffold

The versions are the values that `npm view` reported when the review was written. Check them again when you run `npm i`. The TypeScript and Vite major versions are recent. If a problem occurs, use the versions that the `create-vite` react-ts template pins.

```
pigeonpost/
  package.json
  vite.config.ts            # react plugin + @tailwindcss/vite + vitest config (test.environment: 'node')
  tsconfig.json
  eslint.config.js          # ban Date.now / new Date() outside src/clock
  .env.local                # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY  (service key NEVER here)
  supabase/
    config.toml             # `supabase init`; enable anonymous sign-ins
    migrations/
      0001_schema.sql       # tables + unique constraints
      0002_rls.sql          # policies, is_member(), get_tracker(), set_clock(), server_now()
      0003_realtime.sql     # alter publication supabase_realtime add table ...
  scripts/
    seed.ts                 # run with tsx; uses SERVICE ROLE; imports ../src/engine
    rig-seeds.ts            # search seeds for "chaser catches at the Greggs" and "swap happens"
  fixtures/
    open-meteo/*.json       # recorded responses incl. one rainy route (used by ?offline=1)
    towns.json              # trimmed cities15000
  src/
    engine/                 # PURE: no React, no supabase, no fetch, no Date.now
      index.ts
      rng.ts                # hash (cyrb128/xmur3) -> mulberry32, sub-streams
      geo.ts                # path build (great circle, scenic), cumulative km, nearest town
      wind.ts               # groundSpeed(V, W, dirFrom, bearing)
      timeline.ts           # buildFlight(inputs, weather) -> Flight (events, stalls, losses)
      position.ts           # positionAt, effectiveEnd, statusOf(pigeon, flights, now)
      catch.ts              # solveCatch (exact piecewise solve)
      swap.ts               # closestApproach, detectSwap
      smudge.ts  payload.ts  jetlag.ts  desync.ts  # Kendall tau
      types.ts
      __tests__/*.test.ts   # Vitest: golden flights per seed, property tests (km monotone, positionAt continuous, same seed => same flight)
    clock/                  # only place allowed to read Date.now(); useNow(), now(), setClock(), skew sync
    api/                    # supabase client, typed queries, Realtime subscriptions, openMeteo.ts (fetch + cache + offline fixtures)
    map/                    # MapLibre setup, PigeonMarker, rAF loop (refs, not React state)
    features/
      auth/ chat/ pigeons/ compose/ tracker/ compare/ director/
    pages/                  # Home, Conversation, Tracker (/track/:id), Director
    main.tsx
```

Packages:

```
dependencies
  react@19.3.1  react-dom@19.3.1  react-router-dom@7.18.7
  @supabase/supabase-js@2.119.2
  maplibre-gl@6.20.0
  @turf/along @turf/great-circle @turf/bearing @turf/length @turf/line-slice-along @turf/helpers   (all 7.4.0; add @turf/distance and @turf/destination for scenic offsets)
  qrcode.react@4.2.0            # QR for the tracker (absent from TECH.md)
  zustand@5.1.0                 # optional: clock and UI state outside React renders
devDependencies
  vite@8.4.0  @vitejs/plugin-react@6.3.0  typescript@7.0.2
  tailwindcss@4.3.5  @tailwindcss/vite@4.3.5
  vitest@5.1.2                  # engine tests; node environment is enough
  jsdom@31.0.1 @testing-library/react@16.3.3   # only if you test hooks/components
  tsx@4.23.15                   # seed and rig-seeds scripts (they import src/engine directly)
  eslint@10.16.0
  supabase@3.4.0                # CLI: migrations, local stack
  @types/geojson
```

Test notes:
- `src/engine` has no runtime imports except turf and its own files. Because of this, Vitest, the Vite app, `scripts/seed.ts` (through `tsx`) and, if necessary later, a Deno Edge Function can all share it.
- Test the invariants that protect the demo:
  - `positionAt` is monotone in `t`.
  - `Σ timeline km == path length` (±1e-6).
  - The same `(inputs, seed)` gives a byte-identical flight JSON.
  - `solveCatch` agrees with brute-force 1 s steps on 1,000 random flight pairs.
  - `smudge` is stable for a fixed seed.
  - `payload_mult(40)=1`, `payload_mult(280)=0.65`.
- Run `vitest run` in a pre-push hook. Add a check that does not need CI: `npm run test && npm run build`.
