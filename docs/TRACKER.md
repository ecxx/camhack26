# PigeonPost: Task Tracker

This document gives all of the tasks for the project and the status of each task. Update the status when it changes. The task numbers in section 3 are the same as the numbers in [TECH.md §11](TECH.md).

**Last update:** 2026-11-28

### Status key
| Symbol | Meaning |
|---|---|
| ✅ | Done |
| 🔄 | In progress |
| ⬜ | Not started |
| 👤 | A team member must do this manually (for example, in the Supabase dashboard) |
| ⛔ | Blocked (the note gives the cause) |

In the Notes column, "⛔ Wait" identifies the part of a task that cannot start before the interface contract is complete (task S18). "✅ Start now" identifies the part that can start now.

---

## 1. Planning and documents

| # | Task | Status | Notes |
|---|---|---|---|
| P1 | Write the product concept ([IDEA.md](IDEA.md)) | ✅ | |
| P2 | Write the technical plan ([TECH.md](TECH.md)) | ✅ | |
| P3 | Review the technical plan ([TECH-REVIEW.md](TECH-REVIEW.md)) | ✅ | |
| P4 | Apply the review to TECH.md | ✅ | |
| P5 | Move the parked ideas to [BACKLOG.md](BACKLOG.md) | ✅ | |
| P6 | Move all of the documents into `docs/` | ✅ | `README.md` stays at the repo root. |
| P7 | Add the ASD-STE100 rule to `CLAUDE.md` | ✅ | |
| P8 | Rewrite all of the documents in ASD-STE100 | ✅ | Some headings changed: IDEA.md §3.1 is "Messages", and IDEA.md §3.4 and TECH.md §8.6 are "How to get more pigeons". |
| P9 | Select the final name of the product | ⬜ | See [IDEA.md §7](IDEA.md). |

---

## 2. Setup

Do these tasks before the build starts. Most of them are manual tasks in the Supabase dashboard.

| # | Task | Status | Notes |
|---|---|---|---|
| S1 | Make the project scaffold (tooling, migrations, engine core, map slice) | ✅ | Typecheck, 48 tests, lint and build pass. TypeScript is 5.9, because `typescript-eslint` does not support TypeScript 7. |
| S2 | Make a Supabase project in the London (eu-west-2) region | ✅ | A free project pauses after one week without activity. Open the dashboard in the week before the event. |
| S3 | Enable anonymous sign-ins (Authentication → Sign In / Providers) | ✅ | |
| S4 | Increase the rate limit for anonymous sign-ins (Authentication → Rate Limits) | ✅ | The default limit is 30 for each hour for each IP address. All users on the venue wifi have the same IP address. |
| S5 | Put the project URL and the anon key in `.env.local` | ✅ | |
| S6 | Put the service-role key in `.env.seed.local` | ✅ | Do not use the `VITE_` prefix for this key. Do not commit this file. |
| S7 | Install the Supabase CLI. Then do `supabase login` and `supabase link` | ✅ | |
| S8 | Apply the migrations (`supabase db push`) | ✅ | The three migrations are on the remote database. |
| S9 | Add the team members to the Supabase organization | ✅ | |
| S10 | Add the demo director account to the `directors` table | ✅ | The seed script made the `cam` account the director. |
| S11 | Make sure that the Email provider is on (Authentication → Sign In / Providers) | ✅ | The demo accounts use an email and a password. The provider is on by default. |
| S12 | Make sure that each team member has Node 22 LTS | ✅ | |
| S13 | Make the first commit and push it to GitHub (`ecxx/camhack26`) | ✅ | The first commit is on `main`. |
| S14 | Add `vercel.json` with a rewrite of all routes to `index.html` | ✅ | |
| S15 | Import the repo into Vercel. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` | 👤 | Add the variables for Production and for Preview. |
| S16 | Set the Supabase Site URL to the Vercel URL (Authentication → URL Configuration) | 👤 | Do this after S15. |
| S17 | Install Docker Desktop or OrbStack | 👤 | Optional. It is necessary for the local backup stack (D4). |
| S18 | Write the interface contract (`docs/INTERFACE.md`, `src/api/contract.ts`) | ✅ | The "⛔ Wait" parts in section 3 can start now. Each owner fills in the stubs in `src/api/contract.ts`. |

---

## 3. Build tasks

The team has two people:
- **U1** (flights): the engine, the map, the clock, interception, the seed script and the demo.
- **U2** (app): sign-in, chat, the inbox, pigeons, receipts, the typing indicator and the database rules.

Each person works on a separate branch and merges to `main` with a pull request. The hours are the estimates from [TECH.md §11](TECH.md).

**Branches (2026-11-28):**
- `u1/flights`: all of the U1 work, and U2 wave 1. It is on GitHub. The pull request to `main` is open or ready to open.
- `u2/app`: U2 wave 1 only. It does not have the U1 functions. Merge `main` into it after the U1 pull request.
- `main`: the interface contract only.

**Next steps:**
1. U2: conversations, `sendMessage` and `useMessages` (task 4).
2. Merge `u1/flights` to `main`. Then merge `main` into `u2/app`.
3. U2: `markRead` and `ensureReturnFlight` (task 7). Then `unsendMessage` (task 9).
4. Run the seed script one time in the `rehearsal` world. Then test `/director` and `/track` with real flights.
5. Deploy (S15, S16). Then rehearse (12c).

### 3.1 MVP

| # | Task | Owner | Hrs | Status | Notes |
|---|---|---|---|---|---|
| 1 | Repo, Supabase, anonymous auth, username, home pin, geocoding, deploy | U2 | 3 | 🔄 | Done (`u2/app`): anonymous sign-up, the onboarding page, the place search, the demo user switch, `useSession`, `useUsers` and `searchUsers`. To do: the deploy (S15, S16). |
| 2 | Flight engine: distance, wind, headwind, timeline builder, seeded RNG, unit tests | U1 | 9 | ✅ | The scaffold did the engine core. `src/api/plan.ts` has `planFlight`, `planReturnFlight`, `planInterceptFlight`, `canIntercept` and `derivePigeonStatus`, with 18 tests. |
| 3 | Map, sprite interpolation, shared clock, director panel | U1 | 7 | ✅ | `/director` shows live flights from `useMyFlights()`, with a Live / Demo switch and the demo sign-in. Pigeon names of other owners do not show: U2 needs a hook such as `usePigeonsByIds`. Not yet tested with live data in a browser. |
| 4 | Conversations (1:1 and group), compose, send, inbox order, reply placeholders | U2 | 8 | 🔄 | Done (`u2/app`): the chat components with test data, the `/preview` page and `buildViewerMessages`. To do: `useConversations`, `findOrCreateDirect`, `createGroup`, `sendMessage`, `useMessages` and the real chat page. The core demo loop needs this task. |
| 5 | Event table, event feed, lost outcomes | U1 | 4 | ✅ | `feedWithOutcome` adds the end entry (delivered, lost, intercepted). The map keeps an ended pigeon visible for a short time. `events.test.ts` measures the event rates. |
| 6 | Pigeons: starter flock, status, hunger, personalities, pigeon picker | U2 | 3 | 🔄 | Done (`u2/app`): `usePigeons`, `createStarterFlock`, `usePigeonStatuses`, `renamePigeon`, the pigeon picker and the status badges. To do: `feedPigeon` (it needs the seed functions). |
| 7 | Return flights and read receipts (with the wait timeout) | U2 | 3 | 🔄 | Done: `deriveReceipt` and the receipt tick UI (U2), and `planReturnFlight` (U1). To do: `markRead`, `ensureReturnFlight` and `useReturnSweeper`. For a lost or caught parent, the caller must set `fromKm`. |
| 8 | Stale typing indicator | U2 | 2 | 🔄 | Done (`u2/app`): `typingVisibleAt`, `pickTypingIndicator` and the typing indicator UI. To do: `sendTypingPing` and `useTypingIndicator`. |
| 9 | Unsend interception: solver, chaser on the map, race camera, outcomes | U1 | 6 | 🔄 | Done: `planInterceptFlight`, `canIntercept` and the race camera (U1), and `buildInterceptTeasers` (U2). `canIntercept` does not check swaps, so the caller must check `flight_swaps`. ⛔ Wait: `unsendMessage` (U2). |
| 10 | Payload weight: speed multiplier, character limit, live ETA in the compose box | U2 | 1 | 🔄 | Done: the speed multiplier in the engine (U1). The compose box has the 280-character limit, the weight label and the live ETA (U2). To do: connect the compose box to `sendMessage`. |
| 11 | Seed script, seed search for the demo, fixtures, offline mode | U1 | 5 | 🔄 | Done: `rig-seeds.ts`, real fixtures, and `seed.ts` (`--dry-run`, `--world`). To do: the first live run, with `npm run seed -- --world rehearsal`. ⛔ Wait: eggs, lures and swaps (tasks 16, 18, 19). |
| 12 | Polish: sprites for each flight kind, sounds, toasts | Both | 3 | ⬜ | |
| 12a | RLS policies, migrations, RPCs, Realtime publication | U2 | 4 | 🔄 | Done (`u2/app`): migration `0006` (member, starter and seed limits, and `find_or_create_direct`). Make sure that `0006` is on the live database. |
| 12b | Integration and bug fixes | Both | 6 | 🔄 | `u1/flights` contains U2 wave 1. The merge had no conflicts. Two fixes went into `src/api/pigeons.ts` and its tests (a caught target pigeon is `waiting` from `caughtAt`). |
| 12c | Demo rehearsal | Both | 3 | ⬜ | Rehearse in a test clock world. Do not use the `main` world. |
| | **MVP total** | | **≈67** | | |

### 3.2 Tier 1

Do these tasks in this order if there is time. The first three tasks have the highest priority.

| # | Task | Owner | Hrs | Status | Notes |
|---|---|---|---|---|---|
| 13 | Compare-timelines view and desync score | U2 | 3 | ⬜ | Priority 1. The engine already has `desyncScore`. |
| 14 | Parcel tracker page, town milestones, QR code | U1 | 3 | ✅ | `/track/:flightId` uses `getTracker`, with milestones, a progress bar, an ETA "(unless hawks)", an optional map and a QR code. It polls every 7 s. Not yet tested with a real flight. |
| 15 | Weather damage: rain total, `smudge()`, rain labels | U1 | 2 | ✅ | `smudge()` is done. The rain label is "⛈️ Heavy rain over <town>". The rainy fixture gives damage 0.19. U2 must call `smudge(body, flight.damage, flight.seed)` with the flight that delivers the message. |
| 16 | Mid-air gossip: swap detection, `flight_swaps`, delivery rules | U1 | 3 | ⬜ | Priority 2 |
| 17 | Jet lag: time zone at signup, slow multiplier, body-clock timestamps | U2 | 1.5 | ⬜ | Priority 3. Onboarding already saves `tz`. The engine functions `offsetHoursBetween` and `jetlagUntil` are stubs. |
| 20 | Scenic routes | U1 | 2 | ⬜ | Priority 4. `buildFlight` already makes one scenic detour, with the odds of each personality. TECH §4 asks for 1–3 waypoints. |
| 18 | Seeds and breadcrumbs (wild pigeon flights) | U2 | 2 | ⬜ | Priority 5 |
| 19 | Eggs and hatch | U2 | 1.5 | ⬜ | Priority 6 |
| | **Tier 1 total** | | **≈18** | | |

### 3.3 Stretch

| # | Task | Owner | Hrs | Status |
|---|---|---|---|---|
| 21 | Upgrades (battery pack, government drone) | C | 3 | ⬜ |
| 22 | Real Greggs and wind turbine locations (cached Overpass data) | B | 3 | ⬜ |
| 23 | Windowsill strangers and stray pigeons | B/C | 3 | ⬜ |
| 24 | Racing leagues and web push | – | 3–4 each | ⬜ |

---

## 4. Demo preparation

| # | Task | Status | Notes |
|---|---|---|---|
| D1 | Record the Open-Meteo fixtures for the demo routes (with one rainy route) | ✅ | Run `npm run record-fixtures`. Record again the day before the demo. See `fixtures/open-meteo/README.md`. |
| D2 | Find the seeds for the interception at the Greggs and for the scroll swap | 🔄 | Done: `npm run rig-seeds` finds the interception, the reply, the Greggs and the lost flight. ⛔ Wait: the swap seed needs task 16. |
| D3 | Send the pre-sent messages on the night before the demo | ⬜ | Use the `main` clock world at 1×. |
| D4 | Make a local `supabase start` stack with the seed data, as a backup | ⬜ | |
| D5 | Record a 60-second screen capture, as a backup | ⬜ | |
| D6 | Test the tracker page on a phone (390 px width) | ⬜ | |
| D7 | Rehearse the demo script ([IDEA.md §6](IDEA.md)) | ⬜ | Same as task 12c. |
| D8 | Prepare a phone hotspot as a second network | ⬜ | |
