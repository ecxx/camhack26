# CrossedWings – Tech Plan (24–36h, 2–4 devs)

**Core idea:** each flight is a pure function of `(route, departsAt, pigeon, seed)`. The system computes the whole timeline once, when it creates the flight, and stores it. Clients only interpolate from timestamps. There is no simulation server and no cron job that moves pigeons.

**Everything is a flight.** These flights use the same flight engine: message deliveries, return trips (that carry read receipts), interceptors, and wild pigeons that answer breadcrumbs. The map shows all of them, except wild flights (§8.6). Build it once.

> **Revised after [TECH-REVIEW.md](TECH-REVIEW.md).** Flights are insert-only. When one user changes the data of another user, the change goes through an append-only table or a `security definer` RPC. Demo rehearsals use a separate clock "world". The scaffold is at the repo root. See [README.md](../README.md).

---

## 1. Recommended stack

| Layer | Pick | Why |
|---|---|---|
| Frontend | **Vite + React + TypeScript** (Tailwind) | Fast setup, and all team members know it. Next.js is too large for a map app that runs mostly in the client |
| Map | **MapLibre GL JS** (or Leaflet if the team is new to maps) | Free, smooth, vector tiles, rotation. See §4 |
| Flight engine | **Pure TS module** (`/engine`), shared | Runs in the client (see below). Write unit tests for it, because the logic is in it |
| DB | **Postgres (Supabase)** | A relational DB fits users, pigeons and flights. RLS gives the auth rules at no extra cost |
| Realtime | **Supabase Realtime** (postgres changes) | Pushes new flights, interceptions, clock changes and typing pings. No websocket code is necessary |
| Auth | Supabase anonymous sign-in + username | See §9 |
| Host | **Vercel/Netlify** (static FE) + Supabase | Free tiers. Deploy takes a few minutes |

**Default: Supabase only, no custom server.** The flight engine runs in the client that creates the flight:
- the sender, for deliveries and interceptors;
- the recipient, for return trips;
- the owner, for breadcrumb lures.

That client calls Open-Meteo, seeds the RNG and writes the finished `flights` row. A client can cheat, but this is not a problem at a hackathon. This design saves ~3h and one deploy target. Add an Edge Function later only if it is necessary (for example, for web push).

---

## 2. Architecture

### 2.1 The flight record

```
flight = {                 // INSERT-ONLY: never updated after creation
  id, kind,                // 'delivery' | 'return' | 'intercept' | 'wild'
  created_by, conversation_id?,
  message_id?, parent_flight_id?,   // return → its delivery; intercept → its target
  pigeon_id?,              // null on wild flights (the pigeon is created on arrival)
  from_user?, to_user?,
  origin, dest,            // lat/lng
  path: [[lng,lat],…],     // fixed polyline incl. scenic waypoints (≤150 points)
  timeline: [{ durMs, kmPerMs, state, label }],  // wind + events flattened; detours are stalls
  departs_at, arrives_at,  // virtual ms (see 2.3); for lost flights arrives_at = loss time
  outcome,                 // 'delivered' | 'lost' (decided at build time)
  caught_at?, catch_km?,   // intercept flights only; null = target escaped
  payload_mult, rain_mm, damage,   // §8.7–8.8
  seed, distance_km
}
// Derived, never stored: read state (flight_reads), whether a return carries a receipt,
// and a target's effective end (= its interceptor's caught_at).
```

**Position at time `t`** (client side, pure):

```ts
function positionAt(f: Flight, now: number, endedAt = Infinity) {
  // endedAt = effectiveEnd(f, children): its interceptor's caught_at, if any
  let t = Math.min(now, endedAt) - f.departs_at, km = 0;
  if (t < 0) return { km: 0, state: 'waiting' };
  for (const s of f.timeline) {            // kmPerMs = 0 for stalls
    if (t <= s.durMs) { km += s.kmPerMs * t; return { km, state: s.state }; }
    t -= s.durMs; km += s.kmPerMs * s.durMs;
  }
  return { km, state: f.outcome === 'lost' ? 'lost' : 'arrived' };
}
// lat/lng: look km up in a cached cumulative-length array for f.path
// (don't build a fresh lineString for turf.along every frame)
```

The event feed ("14:02 – distracted by a Greggs") is the timeline, filtered to the entries that started before `now`. **Never show future entries.** If you show them, the surprise is lost.

### 2.2 Out-of-order delivery
Out-of-order delivery needs no extra work. Each delivery is its own flight with its own seed, route, pigeon speed and events.
- Sort the inbox of each user by the `arrives_at` of **their own** flights.
- Show a small "sent at" stamp, so a reply visibly lands before its question.
- Give the routes a deliberate variance, so a change of order is common and not rare. Use a scenic waypoint with a probability of ~30%, and a spread of speed between personalities.

### 2.3 Shared virtual clock (time warp)
Group chats and interceptions need several people to look at the same flights. Because of this, **the warp must be global**. All clients must agree on "now". All timestamps in the DB are **virtual ms**.

```ts
// one row per world in `clock`, subscribed via Realtime
type Clock = { anchorReal: number; anchorVirtual: number; mult: number };
const now = () =>
  clock.anchorVirtual + (Date.now() + serverSkew - clock.anchorReal) * clock.mult;
```

- `serverSkew = serverNow − Date.now()`. The client measures it once on load through a `server_now()` RPC. This makes laptops with clocks that drift agree.
- A speed change goes through a `set_clock(world, mult)` RPC. The RPC sets a new anchor with the **server** clock: `anchorVirtual` = the current virtual now, `anchorReal` = the server now, `mult` = the new value. Virtual time never goes backwards.
- The RPC checks a `directors` table. The demo "director" panel calls the RPC with the presets `1×  60×  600×  3600×`.
- **Rehearsal drift:**
  - After a warp, virtual time stays ahead of real time. This makes the night-before flights land early.
  - To prevent this, `clock` uses `world_id` as its key.
  - The seed script creates a throwaway world. For the rehearsal rules, see [DEMO.md §6.1](DEMO.md#61-cautions).
  - `reset_clock(world)` sets a world back to real time at 1×. This moves time backwards, so seed the data again after it.
- **Weather uses real time.**
  - Open-Meteo covers only the period from ~92 days before to 16 days after *real* time.
  - At 3600×, virtual time goes past this range in a few minutes.
  - Sample the weather at `realNow + offset into the flight`. Limit the value to 15 days ahead.
- **Latency is multiplied.**
  - A new flight reaches other clients 0.1–0.5s later. At 3600×, this is 6–30 virtual minutes.
  - Positions are derived, so nothing breaks. But a short interceptor flight can end before anyone sees it.
  - For the clock speed of the interception beat, see [DEMO.md §1.3](DEMO.md#13-the-clock-plan).
- **Every** read of time goes through `now()`. Use a lint rule to ban `Date.now()` and `new Date()` without arguments outside the clock module.

### 2.4 Pigeon status (derived, never stored)

```ts
type PigeonStatus = 'home' | 'outbound' | 'waiting' | 'returning' | 'incoming';
// From the pigeon's latest flights at now():
//  delivery/intercept in progress   → 'outbound'
//  delivery arrived, no return yet  → 'waiting' (at recipient's window)
//  return in progress               → 'returning'
//  wild flight in progress          → 'incoming' (lured, not yet arrived)
//  else                             → 'home' (available)
```

The send buttons offer only pigeons that are `home`. This makes the number of pigeons a real resource.

---

## 3. Data model

| Table | Key fields |
|---|---|
| `users` | id, username, home_lat, home_lng, home_label, tz (IANA name, §8.10) |
| `pigeons` | id, owner_id, name, personality (`lazy`/`showoff`/`loyal`/`chaotic`/`fussy`/`disorganised`), base_speed_kmh, fed_at, source (`starter`/`wild`/`egg`/`stray`), parent_id?, egg_id? (**unique**), lure_id? (**unique**), skin |
| `conversations` | id, title, is_group, created_at |
| `conversation_members` | conversation_id, user_id |
| `messages` | id, conversation_id, sender_id, sender_tz, body, reply_to?, sent_at, is_system (for "please ignore my last message") |
| `flights` | See §2.1. Insert-only. **Unique** `(parent_flight_id, kind)`, so the system cannot create a return or an interceptor twice |
| `flight_reads` | flight_id (pk), reader_id, read_at. The recipient inserts it. The primary key makes it idempotent |
| `typing_pings` | id, conversation_id, user_id, at (append-only, keep 24h) |
| `flight_swaps` | flight_a < flight_b (each **unique**, maximum one swap for each flight), at, near_label (§8.9) |
| `lures` | id, user_id, placed_at, flight_id (the flight of the wild pigeon) |
| `eggs` | id, owner_id, parent_pigeon_id, milestone, laid_at, hatch_at. **Unique** `(parent_pigeon_id, milestone)` |
| `seed_spend` | id, user_id, kind (`feed`/`breadcrumbs`/`upgrade`), amount, at. The spend ledger (§8.6) |
| `clock` | world_id (pk, default `main`), anchor_real, anchor_virtual, mult. Only an RPC writes to it |
| `directors` | user_id. The users who can call `set_clock` / `reset_clock` |
| *stretch:* `upgrades`, `pigeon_upgrades`, `windowsill_visits`, `leagues` | |

Notes:
- **One message → N flights.** In a 1:1 chat, a message has one delivery flight. In a group, a message has one flight for each other member. Read state is for each **flight** (`flight_reads`), because each recipient reads at a different time.
- **No mutable counters.** The system derives the seed balance and the delivery counts from the flights and the spend ledger. Because of this, two clients that do the same lazy step cannot count twice.
- Hunger is derived: `hungry = clamp((now − fed_at − 12h) / 24h, 0, 1)`. The speed is multiplied by (1 − 0.25 × hungry). The system sets this value when it creates a flight. A return flight that the system creates later reads the *current* `fed_at`. This value can be slightly different. The team accepts this.
- Starter pigeons: insert 2 pigeons at signup (a DB trigger, or the client after sign-up).

### 3.1 Access rules (RLS)
- **`flights`** is insert-only, with no UPDATE policy.
  - An insert needs `created_by = auth.uid()`. A delivery, an interceptor or a wild flight also needs `from_user = auth.uid()`.
  - A return needs a creator that is the sender or the recipient of the parent flight. It must use the pigeon of the parent.
  - Select: the sender, the recipient, or any member of the conversation of the flight.
  - A `security definer` helper `is_member(cid)` checks the membership. This prevents recursive policies. It also keeps the Realtime checks for each subscriber fast.
- **`messages`:** select through a `security definer` helper `can_read_message(id)`. This allows these users:
  - the sender;
  - the recipient of a delivery that carries the message;
  - the recipient of a flight that swapped with such a delivery.

  The UI shows only messages that arrived. A determined user can read ahead through the API. The team accepts this.
- **`users`, `pigeons`:** any signed-in user can read them. The client of the recipient needs the pigeon and the tz of the sender to build a return flight. Only the owner can write to them.
- **`anon`** has no access to any table. The public tracker goes through `get_tracker()` (§8.5).
- **Unique-violation rule:** a lazy insert can hit a unique constraint (Postgres error `23505`). In this case, treat it as a success and **select the row that won again**. Never keep your locally computed copy. Two clients compute flights that are slightly different (the weather is fetched at different times, and the hunger is different). Because of this, all clients must read the one row that won.

---

## 4. Map and animation

- **MapLibre GL** + free tiles: **OpenFreeMap** (no key) or **CARTO Voyager/Positron** raster. Leaflet + OSM tiles is the lowest risk if nobody used MapLibre before. The OSM tile policy allows demo use. Do not send too many requests.
- **Geometry:** `@turf/great-circle`, `@turf/along`, `@turf/length`, `@turf/bearing`, `@turf/line-slice-along`. Straight lines are acceptable for UK routes. Use great-circle for the intercontinental "wow".
- **Scenic route:**
  - Insert 1–3 random waypoints. Offset each waypoint perpendicular from the midpoint by up to ~25% of the distance.
  - Then sample a hand-written quadratic Bézier through the offset point at ~60 points.
  - Do not use `turf.bezierSpline`. It overshoots waypoints, and its `resolution` is not a distance between points.
  - Compute `distance_km` from the final polyline. Keep the stored paths to ≤150 points.
- **Return / interception paths:** a return is the delivery path in reverse. After an interception, both pigeons fly home from the catch point. Use `lineSliceAlong(path, 0, catchKm)` in reverse.
- **Pigeon sprite:**
  - Use a MapLibre `Marker` with a DOM element (the pigeon sprite or a 2-frame CSS flap). Do not use emoji.
  - Rotate it by `turf.bearing(pos, posAhead)`. Update it in `requestAnimationFrame` from `positionAt(flight, now())`.
  - Draw the flown part of the path as a solid line and the rest as a dashed line.
  - Use a different tint for each flight kind: delivery, return (carries ✓✓) and interceptor (red, "urgent"). The map does not show wild flights (§8.6).
- Camera: a "follow pigeon" toggle with `map.easeTo`. "Watch the race" frames the chaser and the target automatically.
- Keep the rAF logic out of React state (use refs). This prevents many re-renders. Use one GeoJSON symbol layer when there are more than ~20 pigeons.

---

## 5. External APIs

| Need | Pick | Key? | Limits / notes |
|---|---|---|---|
| Wind/weather | **Open-Meteo** `/v1/forecast?latitude=..&longitude=..&hourly=wind_speed_10m,wind_direction_10m,precipitation` | No | ~10k calls/day free. It accepts lists of coordinates that are separated by commas. Sample 3–6 points along the route in one call. Cache for each (rounded coordinates, hour). `precipitation` controls weather damage (§8.8). |
| Loft time zone | **Open-Meteo** with `&timezone=auto` | No | Returns the IANA `timezone` for a coordinate. Call it once at signup for jet lag (§8.10). A tz library is not necessary. |
| Geocoding | **Open-Meteo geocoding** (`geocoding-api.open-meteo.com/v1/search?name=`) | No | Better than Nominatim for autocomplete (Nominatim: 1 req/s, needs a User-Agent, no autocomplete). Photon (komoot) is another option without a key. |
| Town names along route | **Bundled JSON** (trimmed GeoNames `cities15000`, ~1–2 MB, or a UK-only subset) | No | Used for "last seen over Swindon" and for "passing Stevenage" on the parcel tracker. It is local, so there are no API calls. |
| POIs (Greggs, wind farms) | **Overpass API** | No | Slow and not reliable. **Never call it live.** Pre-bake JSON for the demo routes, or fake it ("a Greggs near km 140"). Stretch. |
| Map tiles | OpenFreeMap / CARTO | No | |

The system samples all of these when it creates the flight, and stores them in the flight. Because of this, replays are consistent and work offline.

- Open-Meteo returns an **object** for one coordinate and an **array** for several coordinates. The parser must handle both shapes.
- Attribution footer: Open-Meteo (CC BY 4.0), GeoNames (CC BY 4.0), and "OpenFreeMap © OpenMapTiles, data from OpenStreetMap". The free tier of Open-Meteo is for non-commercial use only. This is acceptable for a hackathon.

---

## 6. Wind effect on ground speed

Each segment has these inputs:
- the airspeed of the bird, `V` (≈80 km/h × the multipliers for pigeon, upgrade, payload (§8.7) and jet lag (§8.10));
- the wind speed, `W`;
- the wind direction (meteorological: the direction that the wind comes **from**);
- the track bearing, `θ`.

```ts
const rad = (d: number) => d * Math.PI / 180;
const windTo = rad(dirFrom + 180), track = rad(bearing);
const tail  = W * Math.cos(windTo - track);   // + tailwind, - headwind
const cross = W * Math.sin(windTo - track);
const ground = Math.sqrt(Math.max(V*V - cross*cross, 0)) + tail; // crab into wind
const groundSpeed = Math.min(Math.max(ground, 5), 140);
```

Show a UI line such as "Headwind 22 km/h, -27% speed". The judges like it.

Compute `bearing` for each path segment, because it changes along a great circle. Look up the weather by position **and** hour. A segment that crosses an hour boundary then gets its own bucket.

---

## 7. Event / chaos engine

- `seed = hash(flightId)` → **mulberry32**. The same seed gives the same flight on all clients.
- Walk the route in buckets of ~10–20 km. For each bucket, roll a value from a weighted table. Personality, weather and upgrades change the table.

| Event | Base prob / bucket | Effect | Modifiers |
|---|---|---|---|
| Distracted by a Greggs | 4.5% | stall 20–90 min | lazy ×2 (stall group) |
| Toddler with bread | 3% | stall 10–30 min, -3% speed after | stall group |
| Wetherspoons beer garden | 2.5% | stall 30–120 min | stall group |
| Wind turbine dodge | 1.5% | detour: stall worth +5 km of flight | |
| Hawk / falconer | 1.5% | **lost** (4%), else scared detour: stall worth +20–60 km | gov_drone: none, fussy ×0.3 |
| Rival corporate pigeons | 2% | race: lose → delay, win → bonus | showoff ×3 |
| Flew into a tree | 0.5% | stall 5–15 min | |
| Flew into Max | 0.5% | stall 5–15 min | the same roll as the tree |
| Roundabout (Swindon joke) | 1% | detour: stall worth +8–25 km | |
| Hitched a ride on a 747 | 0.5% | hop of 40–150 km at 800 km/h, at most 70% of the remaining distance | |
| Dropped part of the scroll | 0.48% | stall 5–15 min, damage +0.1–0.25 | deliveries only |
| Married and retired | 0.02% | **retired** (the flight ends like a loss) | deliveries with `canMarry` only |
| Rain / storm | weather-driven | speed ×0.6 or grounded 1h | fussy: speed ×0.4, grounded from 4 mm/h |
| Wrong turn | 0% | detour: stall worth +10–30 km | disorganised 5% (not in the fixed totals) |
| Power line rest | 4% | 5–10 min, then +10% speed (max +30%) | needs `battery_pack` (§8.11) |

The base probabilities have fixed totals. More kinds of event do not give more events:
- The stall group (Greggs, toddler, Wetherspoons) sums to 10%. `stallMult` multiplies this group.
- The other events sum to 8%.
- The new events (Wetherspoons to marriage) use their own RNG stream, `events-more`. Thus they do not change the draws of the first five events.
- The tree and Max use one roll. Together they have the old 1% rate of the tree. Thus Max does not change the draws of the other events.

Each event does one of three actions:
- It adds timeline entries (`kmPerMs: 0, state: 'stalled'`).
- It changes later speeds.
- It ends the flight with `outcome = 'lost'`. The timeline is truncated, `arrives_at` becomes the loss time, and the label is "last seen over <nearest town>". If the nearest town is more than 80 km away, use "over the North Sea" or "over the Atlantic".

More rules:
- **Detours never change the path.** A detour is a stall with a duration of `extra_km / speed`. This keeps the distance along the path consistent.
- **There is no global loss cap.** A cap makes a flight depend on other flights. Tune the hawk probability instead.
  - Each bucket is 15 km. A hawk event has a probability of 1.5% in each bucket, and 4% of hawk events cause a loss (`HAWK_LOSS` in `timeline.ts`).
  - The measured hawk loss rate is approximately 1% for a 210 km flight and 2.2% for a 470 km flight (`events.test.ts`).
  - The marriage adds 0.02% in each bucket. The hawk loss and the marriage together have the loss rate of the old hawk table (2% × 4%).
- **Interceptors and return flights also roll events.** This gives the best drama.
- **The system does not delete lost pigeons.** The client of the sender gives each lost pigeon a slow return flight (2× duration, label "limping home").
- **A married pigeon retires.** The rules are:
  1. Only a delivery can end in a marriage, and only when the planner gets `canMarry: true`.
  2. The send flow sets `canMarry` only when the loft keeps 2 or more pigeons after the marriage (`MARRIAGE_MIN_PIGEONS` = 3).
  3. The flight ends with `outcome = 'lost'` and a last timeline entry with the event `married`. `isMarried(flight)` tests this.
  4. The pigeon gets the status `retired` at `arrives_at`. It gets no return flight. The system does not delete the row.
  5. The receipt of the sender changes to `married` at `arrives_at`.
  6. The egg sweeper lays one egg for the loft (`milestone = MARRIAGE_EGG_MILESTONE`). The chick replaces the retired pigeon.
  7. If an interceptor catches the pigeon before the marriage, the marriage did not occur. The pigeon limps home as usual.

Personality is a modifier object:
- `lazy {speed: 0.9, stallMult: 2}`
- `showoff {rivalMult: 3, scenicProb: 0.6}`
- `loyal {stallMult: 0.5, returnSpeed: 1.15}`
- `chaotic {eventMult: 1.8}`
- `fussy {rainSpeed: 0.4, stormMm: 4, hawkMult: 0.3}`
- `disorganised {speed: 1.05, wrongTurnP: 0.05}`

The default values are `rainSpeed: 0.6`, `stormMm: 8`, `hawkMult: 1` and `wrongTurnP: 0`. A fussy pigeon stops for 1 h when the rain is 4 mm/h or more. Below 8 mm/h, the label is "☔ Refused to fly in this rain". A wrong turn uses the RNG stream `wrongturn`, so it does not move the other events of a seed.

**Determinism:**
- Use separate RNG sub-streams (`events`, `events-more`, `upgrades`, `scenic`, `smudge`, `wrongturn`; a cyrb128 hash that feeds mulberry32). Then a fallback code path cannot shift later draws.
- Store each discrete outcome on the flight. Never derive it again on another client, because `Math.sin`/`cos` are not bit-identical across browsers.

---

## 8. Mechanics

### 8.1 Read receipts by pigeon (return flights)
- After a delivery lands, the pigeon is `waiting` at the window of the recipient.
- The return flight departs at `min(read_at, arrives_at + WAIT_MS)` (WAIT_MS ≈ 2h virtual). `read_at` comes from `flight_reads`.
- The pigeon carries a receipt if `read_at <= departs_at`. The system derives this value and does not store it.
- **Who creates the return flight:**
  - the **recipient** client, when the recipient opens the message. It inserts the `flight_reads` row and then the return flight;
  - the **sender** client, on load or when its timer fires, if nobody read the message and `now() > arrives_at + WAIT_MS`;
  - the **sender** client for a **lost** delivery (the "limping home" flight), and after an **interception** (both pigeons fly home from the catch point).
- `departs_at` comes from stored values. The seed is `hash(parentId + 'return')`. The system reads the weather and the hunger at creation time, so two clients can compute returns that are slightly different. The unique constraint keeps the first return. The loser selects it again (§3.1).
- **What the sender sees:**
  1. `in flight`.
  2. Nothing, because the sender cannot know the result yet.
  3. When the return lands: `✓✓ Seen` or `✓ delivered, not read`.
- The sender learns about a loss only when the pigeon limps home. The client of the sender can compute all results early, but the UI must show them only when the return flight lands.
- Groups: one receipt for each member. Each receipt arrives separately. "Seen by Sam ✓✓ · Alex's pigeon still flying home".

### 8.2 Stale typing indicator
- While the user types, insert a `typing_pings` row about every 20s. Use a throttle.
- A ping from user A becomes visible to user B at `ping.at + distance(A, B) / 80 km/h`.
- The client of B takes the latest ping that has "arrived" and shows *"A was typing… (Xh ago)"*.
- The text stays visible until the next ping arrives, or for `max(5 virtual min, 8 real seconds)`. This prevents a flash at 3600×.
- Use the straight-line distance and a fixed 80 km/h. Do not use wind.
- Keep pings append-only. If you upsert the latest ping for each user, you overwrite the pings that have not "arrived".
- A ping does not need a pigeon (pings are cheap and frequent). The work takes about 2h with Realtime or a 10s poll.

### 8.3 Unsend = interception
- An unsend is allowed only if all of these conditions are true:
  - the target delivery did not arrive (`now() < arrives_at - 60s`) and is not lost;
  - the target did not swap scrolls (§8.9);
  - the sender has a `home` pigeon.
- Create an interceptor flight with these values:
  - `kind='intercept'`;
  - `parent_flight_id = target.id`;
  - **the same path as the target**;
  - `departs_at = now()`;
  - a 1.25× "urgent" speed bonus;
  - its own seeded events.
- In the same step, insert the system message *"please ignore my last message"* (`is_system`, `reply_to` = the original). This message is for the case when the target escapes.
- Solve for the catch once, at launch. Store the result on the interceptor as `caught_at` and `catch_km` (null = escaped). Both flights are piecewise linear. Solve exactly on their merged breakpoints. Do not use steps.

```ts
// For each interval [t0, t1) where both flights have constant speed:
//   cKm0 + cv·dt = tKm0 + tv·dt   →   dt = (tKm0 − cKm0) / (cv − tv)
// The first solution with 0 ≤ dt < t1 − t0, before target.arrives_at and before the
// chaser is lost, is the catch (often mid-Greggs). Unit-test against brute-force 1s steps.
function solveCatch(target: Flight, chaser: Flight): { t: number; km: number } | null
```

- **Caught:**
  - The system updates no row. All clients derive the effective end of the target from the `caught_at` of the interceptor.
  - The client of the sender creates return flights from the catch point for both pigeons (§8.1).
  - The recipient gets a teaser notice: *"A message to you was intercepted near Stevenage."*
- **Escaped:**
  - The target delivers as normal.
  - The chaser continues and delivers the "please ignore" message. This message lands after the original.
  - An intercept flight appears in the inbox of the recipient only when `caught_at` is null.
- The system decides the outcome in advance, but the UI shows it as time passes. Because of this, everyone watches the race on the map.
- In a group, the unsend sheet lets you pick which recipients to chase. Each chase uses one free pigeon.

### 8.4 Group chat desync
- A message to a group creates one delivery flight for each other member. The sender needs the same number of `home` pigeons.
- If the sender does not have enough pigeons, the app shows: *"You need 3 free pigeons. Scatter some breadcrumbs?"* (Stretch: put the other flights in a queue until pigeons return. This increases the desync.)
- The view of each member is the messages, sorted by **their** flight's `arrives_at`. The view shows only the messages that arrived.
- **Reply placeholders:** if `reply_to` did not arrive for this viewer yet, show *"replying to a message still in the air"*. This also works in 1:1 chats.
- Limit groups to 4 members for the MVP.

### 8.5 Parcel-tracker page
- Route: `/track/:flightId`. Anyone with the link can see the page read-only, without sign-in. The page uses a `security definer` RPC `get_tracker(flight_id)` that is granted to `anon`.
  - The RPC returns the flight, its return and interceptor children, and any swap. It returns **no message body**.
  - Do not use a plain view. A view lets anyone list all flights, and Realtime does not support views.
  - The page polls the RPC every 5–10 seconds. The page computes positions locally.
- On small screens, show a milestone list with a progress bar by default. Make the map optional, because WebGL can fail on older phones.
- **Milestones** come from the timeline and the bundled town list:
  1. "Scroll collected from Cambridge".
  2. "Took to the skies".
  3. "Spotted over <town>" (each time the nearest town changes, with a minimum of ~20 km between milestones).
  4. Event entries ("Delayed: distracted by a Greggs").
  5. "Out for delivery, circling for the window" (last 10 km).
  6. Delivered / Lost / Intercepted.
- **ETA:**
  - Do not show the stored `arrives_at`, because it reveals future events.
  - Show a naive estimate, `remaining_km / current ground speed`. Recalculate it live. Add the suffix *"(unless hawks)"*.
- Show a QR code (`qrcode.react`) for the current flight on the demo screen. The judges can then follow it on their phones.

### 8.6 How to get more pigeons
- **Seeds:** the system derives them and does not store them. The value is 16 (the starting seeds), plus `Σ ceil(distance_km / 10)` over the landed return flights of the user, minus the `seed_spend` ledger. Food costs 2 seeds. Breadcrumbs cost ~10 seeds.
- **Breadcrumbs (wild pigeons):**
  - Insert a `seed_spend` row, a `lures` row, and a `kind='wild'` flight. The flight goes from a random point 20–80 km away to the loft of the user and departs at `now()`.
  - It uses the flight engine and the events in full. The work takes ~2h.
  - The map does not show the wild flight. A wild pigeon is not the pigeon of the user until it lands. Before it lands, the user sees only the status `incoming` ("Breadcrumbs out"). The user does not see its position, its route or its events.
  - When the flight lands, the client of the owner creates the pigeon with `lure_id` set. The column is unique, so this can happen only once.
  - The personality comes from `hash(lure_id)`.
  - Until the pigeon lands, the status is `incoming`. The system derives it from the lure.
- **Eggs:**
  - When the derived delivery count of a pigeon reaches a multiple of 5, insert an `eggs` row. Use `milestone = count / 5` (unique for each parent) and `hatch_at = now() + 4h`.
  - Hatch lazily. When the client of the owner sees `now() >= hatch_at`, it creates the chick with `egg_id` set (unique) and `source='egg'`.
  - The chick gets the personality of its parent with a probability of 80%. The value is drawn from `hash(egg_id)`.
- **Strays (stretch):** when a hawk causes a loss, the pigeon sometimes does not limp home. The probability is small. The pigeon arrives at the loft of another random user as a `windowsill_visit`. That user chooses to keep it or fly it home.

### 8.7 Payload weight
- `payload_mult = 1 − 0.35 × clamp((chars − 40) / 240, 0, 1)`.
  - The first 40 characters are free.
  - 280 characters is the hard cap ("that's all that fits on the scroll"). It gives ×0.65.
  - Each character between 40 and 280 counts.
  - The system applies the value to the airspeed before the wind.
- The compose box shows a live weight meter and an ETA while the user types. Example: "light · ETA 6h 05m" → "heavy · ETA 8h 40m". An icon shows before each weight.
  - Fetch the wind once, when the user picks the recipient.
  - Then compute the value locally on each keystroke.
  - The estimate does not include events. It is optimistic by design.
- Theme payoff: a short reply often overtakes the long message that it answers. Put one such case in the seed data.
- Photo attachments (stretch): Supabase Storage, ×0.75 for each photo.

### 8.8 Weather damage
- When the system builds the flight, it sums `rain_mm = Σ precipitation (mm/h) × segment hours`. It uses the Open-Meteo samples that the system already fetched.
- `damage = clamp(rain_mm × 0.04, 0, 0.4)` is the fraction of words that rain affects. Tune it so a drizzly 6h flight gives about 10%.
- The function `smudge(body, damage, seed)` is pure and makes the damaged text.
  - The seeded RNG picks the words.
  - Each picked word becomes `███` (60%) or gets two adjacent letters swapped (40%).
  - Never store the damaged text. Compute it again each time.
- Each member of a group has a flight with its own weather and seed. Because of this, **each person gets a copy with different damage**. This adds more desync at no extra cost.
- The sender sees the damaged version only when the return pigeon lands ("Your message arrived a bit soggy 💧").
- Add a timeline label when the rain of a segment is more than 1 mm/h: "⛈️ Heavy rain over Peterborough, message getting soggy". The label appears in the feed and on the tracker.

### 8.9 Mid-air gossip (scroll swaps)
- **Detection:**
  1. When the system creates a delivery or an interceptor, compare it with the other flights of this type in the air **in the same conversation**.
  2. Pre-filter by bounding box and by overlap of the time window.
  3. Step both flights with `positionAt` at intervals of 30 virtual seconds. (An interval of 1 minute can miss fast crossings.) Find the closest approach.
  4. If the distance is less than 3 km and `rng() < 0.15`, insert a `flight_swaps` row. Put the pair in canonical order (`flight_a < flight_b`).
  - At hackathon volumes (tens of flights), brute force is acceptable.
  - Two flights that the system creates at the same moment can miss each other. This is acceptable.
- **Why a separate table:** the client that creates a flight cannot update the flight of another user under RLS. Because of this, the swap is on its own row. Allow **a maximum of one swap for each flight** (unique on both columns). This keeps the logic simple.
- **Resolution:** `carriedMessage(f) = swap && swap.at < f.arrives_at ? other(swap).message_id : f.message_id`. The pigeons keep their routes. Only the scrolls change hands. The smudge uses the damage of the flight that delivers the message.
- **What users see:**
  - The recipient gets the message of someone else. The label is *"🔀 This pigeon seems to have swapped scrolls with another pigeon"*.
  - The label does not give the place of the swap. The recipient must not learn the route of a pigeon of another user.
  - The intended recipient never gets the message.
  - The return pigeon still brings back "Seen ✓✓", for a message that the friend of the sender never saw.
- **1:1 crossings:** a question and its reply fly along the same line in opposite directions. They are the most probable pair to swap. In this case, each person gets **their own message back**. This is funny. It is also the reason that the probability is low.
- **Skip** a swap if one of these conditions is true:
  - either flight ends (lost or intercepted) before `at`;
  - either flight already has an interceptor.
- Unsend is disabled on a flight that swapped (§8.3).
- **Privacy:** swaps happen only inside one conversation. A message never reaches anyone outside the chat that it was sent to.

### 8.10 Jet lag
- Store the IANA time zone of each loft at signup.
  - The geocoding results of Open-Meteo already include `timezone`. A place that the user types in needs no extra call.
  - A map pin that the user drops uses the forecast call with `timezone=auto` (§5).
  - Compute the offsets with `Intl.DateTimeFormat`, not with stored numbers. This handles DST.
- **Groggy pigeons:**
  - A delivery can cross at least 2h of UTC offset (`|offset(tzA) − offset(tzB)|` at `arrives_at`). In this case, set `jetlag_until = arrives_at + 2h × hours_crossed` (derived, not stored).
  - Each flight that departs before this time gets ×0.7 speed and a doubled stall rate ("napping on a lamppost"). This normally includes the return flight.
  - The status shows 😵‍💫.
- **Wrong timestamps:**
  - Messages show the "body clock" of the pigeon, with a marker, for example "sent 09:14 🕰️". The body clock is the local time of the sender. It comes from `messages.sender_tz`, which the system stores at send time.
  - When the user taps the stamp, the app shows the real local time.
  - The stamp is unclear by design. Keep the true time one tap away.
- UK-only routes never cross a time zone. One demo user must be far away. New York is a good choice: ~5,300 km ≈ 66h of flight, which is ~66s at 3600×.

### 8.11 Upgrades
- An upgrade is for one pigeon. The user buys it with seeds, and the purchase is permanent. The RPC `buy_upgrade` (migration `0010`) inserts the `seed_spend` row and the `pigeon_upgrades` row in one transaction.
- Each flight stores the upgrades of its pigeon at plan time (`flights.upgrades`). All clients then render the same flight, and no other user must read `pigeon_upgrades`.
- A return flight uses the upgrades of its parent flight.
- `src/engine/upgrades.ts` holds the modifiers. `combineUpgrades` multiplies the numbers and combines the flags.

| Kind | Price | Effect |
|---|---|---|
| `battery_pack` | 40 seeds | Power line event. Each 15 km bucket over land has a 4% chance. The pigeon stops for 5 to 10 min. Each stop makes the airspeed 10% faster from the next bucket. The total bonus stops at +30%. |
| `gov_drone` | 500 seeds | Airspeed ×3, and the ground speed cap is ×3 too. No random events, so no hawk loss. Rain, hunger, jet lag and the payload do not make it slower. The wind still counts. A battery pack still adds the power line stops. |

- The power line event uses its own RNG stream, `upgrades`. A pigeon with a battery pack draws two values in each bucket, also over the sea. Thus a battery pack does not change the other events of a seed.
- The drone is a mystery upgrade. The shop hides its name and price until the first flight with the drone departs. `droneRevealed(pigeonId, flights, nowMs)` derives this state. The database has no "revealed" flag.

---

## 9. Notifications and auth

- **Notifications: in-app only for the MVP.**
  - Use Realtime subscriptions and a `setTimeout` for each relevant `arrives_at`. These are: deliveries to me, my pigeons on the way home, wild pigeons and eggs that hatch.
  - Show a toast and a badge in the tab title.
  - Compute the timers again when the clock row changes, because the warp moves them.
- **Realtime setup:**
  - `postgres_changes` filters accept one column with AND only. Subscribe to `flights` without a filter and let RLS filter the rows.
  - The tables must be in the `supabase_realtime` publication.
  - Always fetch the data again on (re)subscribe, because the client misses events while a tab sleeps.
- Web Push (stretch): it needs a service worker, VAPID keys, and a server job at `arrives_at` (`pg_cron` + Edge Function). iOS requires an installed PWA. Skip it unless everything else is complete.
- **Auth:** use Supabase **anonymous sign-in** for real sign-up. The user picks a username and drops a pin for the home loft.
  - Anonymous sign-in is off by default. Turn it on.
  - The limit is ~30 sign-ups each hour for each IP. A shared wifi at a venue can reach this limit. Raise the limit.
- **Demo accounts:**
  - You cannot sign in again to an anonymous account. Because of this, the seed script creates the demo accounts with email and password. It uses `auth.admin.createUser` with the service-role key, and runs only locally.
  - The "switch user" debug menu uses `signInWithPassword`. One laptop can then play all sides of a group chat.
- **Login:** the onboarding page has a "Sign in" form with a username and a password.
  - The app makes the email from the username: `<username>@pigeonpost.test`.
  - `alice` is the director, so it uses the secret `DEMO_PASSWORD`.
  - The other demo accounts use their username as the password (for example `adrian` / `adrian`).
  - The app shell has a "Log out" button. It opens a confirm dialog. For an anonymous account, the dialog warns that the account will be lost.
  - The Auth API rejects a password with fewer than 6 characters. The seed script sets these passwords with the service-role RPC `set_demo_password` (migration `0007`). Sign-in does not check the length.

---

## 10. Demo data and offline fallback

The steps to run the demo (the live runs, the backups and the rehearsal) are in [DEMO.md](DEMO.md). This section gives only the data and the fallbacks.

1. **Seed script** (`npm run seed`).
   - It creates 4 users (for example Cambridge, Edinburgh, Bristol, New York, with at least one outside UK time for jet lag). Each user has 3–4 pigeons.
   - Then it creates flights relative to the virtual `now()`:
     - a long message that a short reply, sent after it, overtakes
     - a group copy that flew through rain (from a rainy fixture) and arrives smudged
     - two crossing flights with a seed that is known to swap scrolls
     - a jet-lagged pigeon that flies home from New York
     - one flight that just launched (the target for the interception on stage)
     - one flight in the middle of the route, stalled at a Greggs
     - a 1:1 pair that crosses, so the **reply lands before the question**
     - a **3-person group** with ~6 messages that already arrived in different orders
     - a return flight that carries "Seen ✓✓" and lands at the correct moment in the script
     - one lost flight, one wild pigeon on its way to a loft, one egg that is about to hatch
   - These beats occur only one time after a seed. The demo runs are live and do not use them. See [DEMO.md §5.1](DEMO.md#51-what-is-live-and-what-is-history).
2. **Rig the interception and the swap.** The seed script can try seeds again until it finds two seeds:
   - one where the chaser catches the target at the Greggs;
   - one where the crossing pigeons swap.

   The system is deterministic, so it plays the same in all rehearsals.
3. **Offline fallback:**
   - Commit recorded Open-Meteo responses as fixtures behind `?offline=1`. Include **one rainy route**, because the demo day can be dry.
   - Pre-cache the tiles, or keep a plain fallback style with bundled country outlines.
4. **Supabase failover:** the offline fallback covers the weather and the tiles, but not Supabase. The backup for Supabase is in [DEMO.md §6.2](DEMO.md#62-the-week-before-the-event).

---

## 11. Build order / task split

Roles for 3 people: **A** map/animation, **B** engine/data, **C** UI/chat/pigeons. With 2 people, B and C merge. With 4 people, add a demo/polish person who owns the seed script and the tracker page.

| # | Task | Owner | Hrs | Tier |
|---|---|---|---|---|
| 1 | Repo, Supabase, anon auth + username + home pin + geocoding, deploy | B | 3 | MVP |
| 2 | Flight engine: distance, wind fetch, headwind, timeline builder, seeded RNG (unit-tested) | B | 9 | MVP |
| 3 | Map + sprite interpolation + **shared clock** + director panel | A | 7 | MVP |
| 4 | Conversations (1:1 + group), compose/send (one flight for each member), inbox order for each member, reply placeholders | C | 8 | MVP |
| 5 | Event table + event feed + lost outcomes | B | 4 | MVP |
| 6 | Pigeons: starter flock, status derivation, feeding/hunger, personalities, pigeon picker | C | 3 | MVP |
| 7 | Return flights + read receipts (with wait timeout) | B | 3 | MVP |
| 8 | Stale typing indicator | C | 2 | MVP |
| 9 | Unsend interception: solver, chaser display, race camera, caught/escaped outcomes | A+B | 6 | MVP |
| 10 | Payload weight: speed multiplier, character cap, live ETA in compose | C | 1 | MVP |
| 11 | Seed script + fixed seeds + fixtures + offline mode | B | 5 | MVP |
| 12 | Polish: sprites for each flight kind, sounds, toasts | A/C | 3 | MVP |
| 12a | RLS policies, migrations, RPCs, Realtime publication | B | 4 | MVP |
| 12b | Integration and bug fixes | all | 6 | MVP |
| 12c | Demo rehearsal | all | 3 | MVP |
| | **MVP subtotal** | | **≈67** | |
| 14 | Parcel tracker page + town milestones + QR | A | 3 | Tier 1 |
| 15 | Weather damage: rain accumulation, `smudge()`, rain labels | B | 2 | Tier 1 |
| 16 | Mid-air gossip: swap detection, `flight_swaps`, delivery resolution | B | 3 | Tier 1 |
| 17 | Jet lag: tz at signup, groggy multiplier, body-clock timestamps | C | 1.5 | Tier 1 |
| 18 | Seeds + breadcrumbs (wild pigeon flights) | B | 2 | Tier 1 |
| 19 | Eggs + hatch | C | 1.5 | Tier 1 |
| 20 | Scenic routes | A | 2 | Tier 1 |
| | **Tier 1 subtotal** | | **≈15** | |
| 21 | Upgrades (battery pack, gov drone) | C | 3 | Stretch |
| 22 | Real Greggs/turbine POIs (cached Overpass) | B | 3 | Stretch |
| 23 | Windowsill strangers + strays | B/C | 3 | Stretch |
| 24 | Racing leagues / web push | – | 3–4 each | Stretch |

The review caused an increase of these hours. They now include RLS, integration and rehearsal. A team of 3 people has approximately 78 productive hours in a 36h event. **The MVP (~67h) fits, and ~10h remain for Tier 1.**

Use the 10h for the tracker and weather damage (5h). These are the most visual features. Do the rest of Tier 1 only if the team is ahead of the plan. Use this order: mid-air gossip → jet lag → scenic routes → eggs. The scaffold already covers part of #1–#3.

**For a 24h event:**
- Move #9 (interception) and #7 (receipts) down to Tier 1.
- Treat the rest of Tier 1 as stretch.

Aim for a vertical slice by hour ~8: send one message, see a pigeon fly, see it arrive.

---

## 12. Risks and gotchas

- **Clock consistency:** all code must use `now()`, never `Date.now()`. One stray call breaks the demo. Use a lint rule. Timers must schedule again when the clock row changes.
- **Timestamps:** store virtual UTC ms (bigint). Never use local strings.
- **Lazy creation races:** the first client that gets there creates returns, hatches and timeouts. Rely on the unique constraints. Treat insert conflicts (`23505`) as success, and **select the row that won again**.
- **Auth limits:** anonymous sign-ups have a limit of ~30/h for each IP (shared wifi at a venue). You cannot recover anonymous accounts. Demo accounts use email and password (§9).
- **Rehearsal drift:** a warp of `main` destroys the pre-sent flights. Rehearse in a throwaway world (§2.3).
- **Supabase:** free projects pause after about one week without use. Create or wake the project shortly before the event. Make sure that the Realtime publication is set up.
- **Venue wifi:** tiles, Supabase and Open-Meteo all need it. Use the fixtures (§10). For the local `supabase start` stack and the phone hotspot, see [DEMO.md §6.2](DEMO.md#62-the-week-before-the-event).
- **Old phones:** WebGL can fail. Because of this, the tracker shows a list view by default on small screens.
- **Interception edge cases:**
  - the target is already lost;
  - the chaser gets lost;
  - two chasers go after one target (the unique constraint blocks this);
  - the user tries an unsend a few seconds before arrival (add a guard).
- **Spoilers:** the full timelines are in the client. This is acceptable for a hackathon, but the UI must never show future entries or the true `arrives_at`.
- **Pigeon starvation:** group sends and interceptions use pigeons fast. Give demo accounts a generous starter flock. Make breadcrumbs cheap. Use a short WAIT_MS.
- **Scroll swaps:**
  - Limit swaps to one for each flight.
  - Skip flights that have interceptors.
  - Allow swaps only between senders who share a conversation (privacy).
  - Detection is O(flights in the air) for each new flight. This is acceptable below ~100.
- **Dry demo day:** weather damage needs rain. Keep a rainy fixture route.
- **Time zones:** store IANA names and compute offsets with `Intl`. Fixed offsets fail across DST.
- **Overpass is slow and not reliable:** never put it on the critical path.
- **Open-Meteo forecast horizon** is ~16 days. This is acceptable. Use the hourly index that is nearest to the time of each segment.
- **Map performance:** many markers + rAF. Use a symbol layer when there are more than ~20 pigeons.
- **Antimeridian:** turf great-circle splits across 180°. Do not use it in the demo.
- **Scope creep:** the Tamagotchi layer has no end. Hunger + personalities is enough for the MVP.
- **RLS:** the level is hackathon-grade. Users read their own rows and the rows of their conversations. The tracker view is public, except for message bodies.
- **Mobile:** the judges will open the tracker on phones. Test it at 390px.
