# CrossedWings: the technical summary

This document is a short summary of how CrossedWings works. For the full plan, see [TECH.md](../TECH.md). For the feature rules and the numbers, see [FEATURES.md](FEATURES.md).

---

## 1. The main rule

**A flight is a pure function.** The inputs are the route, the departure time, the pigeon, the weather and a seed. The output is the full timeline of the flight.

- The client that creates a flight computes the full timeline one time.
- The client writes the finished flight to the database. Nobody changes it after that.
- All clients compute the position of the pigeon from the timeline and the clock.
- There is no simulation server and no cron job.

---

## 2. The stack

| Layer | Item |
|---|---|
| Frontend | Vite, React 19, TypeScript, Tailwind |
| Map | MapLibre GL with OpenFreeMap tiles. Turf does the geometry. |
| Flight engine | Pure TypeScript in `src/engine/`. It has no I/O. |
| Database | Supabase Postgres, with RLS |
| Live updates | Supabase Realtime |
| Auth | Supabase anonymous sign-in and username/password sign-in |
| Weather | Open-Meteo (no key) |
| Hosting | Vercel (static). The URL is https://crossedwings.vercel.app. |
| Tests | Vitest (unit), `npm run e2e` (live database), a headless browser (see [HANDOFF-TESTS.md](../HANDOFF-TESTS.md)) |

There is no custom server. All of the logic runs in the browser or in the database.

---

## 3. The code layout

| Folder | Contents |
|---|---|
| `src/engine/` | The flight engine: timeline, wind, weather lookup, events, personalities, upgrades, catch solver, swap detection, rain damage, jet lag. |
| `src/api/` | The data layer. `contract.ts` is the interface between the two developers (see [INTERFACE.md](../INTERFACE.md)). `plan.ts` builds each kind of flight. |
| `src/clock/` | The shared virtual clock. |
| `src/map/` | The map, the pigeon sprites and the director panel. |
| `src/tracker/` | The public parcel tracker. |
| `src/pages/`, `src/components/`, `src/ui/` | The screens and the UI parts. |
| `supabase/migrations/` | The schema, the RLS rules and the RPCs (`0001` to `0011`). |
| `scripts/` | The seed script, the seed rig, the fixture recorder and the live e2e test. |
| `fixtures/` | Recorded Open-Meteo data and the town list. |

---

## 4. How a flight is built

`buildFlight()` in `src/engine/timeline.ts` does these steps:

1. Make the path. This is a great circle, or a scenic curve through 1–3 offset points. The path has a maximum of 150 points.
2. Get the weather. `weatherForPath()` sends one Open-Meteo request for 5 points on the path. If the request fails, it uses the nearest recorded fixture. If that fails, it uses calm weather.
3. Compute the airspeed: 80 km/h × payload × personality × hunger × upgrades × jet lag × the flight kind.
4. Walk the path in 15 km buckets. For each bucket:
   1. Find the weather at the middle of the bucket.
   2. Apply the wind triangle to get the ground speed (5–140 km/h).
   3. Roll the events (see [FEATURES.md §3](FEATURES.md)).
   4. Add the segments to the timeline: `flying`, `stalled` or `detour`.
5. Stop early if a hawk takes the pigeon or the pigeon marries. The outcome is then `lost`.
6. Return the flight: path, timeline, `departsAt`, `arrivesAt`, outcome, rain and damage.

A detour never changes the path. It is a stall with the duration of the extra distance.

### 4.1 Position at a time

`positionAt(flight, now)` adds up the timeline segments until `now`. Each segment has a constant speed in km for each ms. The client then finds the point on the path at that distance. The map does this in `requestAnimationFrame`.

The event feed shows only the segments that started before `now`. Thus the UI never shows a future event.

### 4.2 Determinism

- The random numbers come from mulberry32, with a cyrb128 hash of the seed. The seed is normally the flight id.
- Each kind of roll has its own stream: `events`, `events-more`, `wrongturn`, `upgrades`, `scenic`, `smudge`, `swap`, `hatch`, `personality`, `wild`.
- Thus a new event or a different code path does not move the other rolls of a seed.
- The client stores each result on the flight. Other clients never compute it again. This prevents differences in floating-point maths between browsers.

### 4.3 Interception

`solveCatch()` finds the exact time that the chaser catches the target. The two flights are piecewise linear on the same path. Thus the solver finds the answer on each interval between the breakpoints. It does not use time steps. The client stores `caught_at` and `catch_km` on the interceptor at launch.

### 4.4 Scroll swaps

When a client creates a delivery or an interceptor, it compares the flight with the other flights in the air in the same conversation. It steps the two flights every 30 virtual seconds to find the closest approach. If the distance is less than 3 km and the roll is less than 0.15, it inserts a `flight_swaps` row.

---

## 5. The shared clock

All times in the database are **virtual ms**. All clients use one formula:

```ts
now = anchorVirtual + (Date.now() + serverSkew - anchorReal) * mult
```

- The `clock` table has one row for each world. The default world is `main`.
- The director calls the RPC `set_clock`. It sets a new anchor from the server time. Thus virtual time never goes backwards.
- Each client measures `serverSkew` one time with the RPC `server_now`.
- Realtime sends each clock change to all clients.
- A lint rule bans `Date.now()` outside `src/clock/`.
- The weather uses **real** time, because Open-Meteo has a limit of 16 days ahead.

A warp of `main` moves all of the flights of the demo accounts. For the rehearsal rules, see [DEMO.md §6.1](../DEMO.md#61-cautions).

---

## 6. The data model

| Table | Contents |
|---|---|
| `users` | Username, loft position, time zone. |
| `pigeons` | Owner, name, personality, speed, `fed_at`, source (starter, wild, egg). |
| `pigeon_upgrades` | The upgrades of each pigeon. |
| `conversations`, `conversation_members` | Chats and groups (maximum 4 members). |
| `messages` | Body, sender, `reply_to`, `sender_tz`. |
| `flights` | Insert-only. Path, timeline, times, outcome, catch, damage, upgrades. |
| `flight_reads` | One row when the recipient reads a delivery. |
| `flight_swaps` | One row for each swapped pair. |
| `typing_pings` | Append-only typing pings. |
| `lures`, `eggs` | Breadcrumbs and eggs. |
| `seed_spend`, `seed_grants` | The seed ledger. |
| `clock`, `directors` | The shared clock and the users who can change it. |

**The database stores no derived state.** The client computes these values from the flights and the clock:
- the status of each pigeon;
- the read receipts;
- the effective end of an intercepted flight;
- the seed balance (the RPC `seed_balance()`);
- the rain damage of the text (`smudge()`).

---

## 7. Lazy creation

Some flights must start at a time when nobody clicks a button. Examples are a return flight, a wild pigeon that lands and an egg that hatches. The first client that sees the due time creates the row. Sweepers in the app shell do this.

The database has unique keys that prevent duplicates. For example, `(parent_flight_id, kind)` on `flights`. If an insert fails with error `23505`, the client treats it as a success. It then reads the row that won. It never keeps its own copy.

---

## 8. Security (RLS)

- `flights` is insert-only. A client can only insert a flight that it created.
- A user can read a flight only when the user is in the conversation of the flight.
- A user can read a message only when the user sent it, received it or received it by a swap.
- `anon` has no access to the tables. The public tracker uses the RPC `get_tracker()`. This RPC never returns a message body.
- Writes to the data of another user go through a `security definer` RPC or an append-only table.
- Database triggers check the group size, the starter pigeons and the seed balance.

The level of security is correct for a hackathon. A user can read flight timelines ahead of time through the API.

---

## 9. Demo tools

| Command | Action |
|---|---|
| `npm run seed` | Make the demo users, pigeons, chats and flights. Use `--world` for a test world. Use `--dry-run` to see the plan. |
| `npm run rig-seeds` | Find the seeds for the scripted demo beats (a catch at a Greggs, a swap, a reply that lands first). |
| `npm run record-fixtures` | Record the Open-Meteo data for the demo routes, with one rainy route. |
| `npm run e2e` | Test the data flow against the live database. |
| `npm test` | Run the unit tests. |

The flights are deterministic. Thus a rigged seed plays the same in each rehearsal.
