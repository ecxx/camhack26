# CrossedWings: Task Tracker

This document gives all of the tasks for the project and the status of each task. Update the status when it changes. The task numbers in section 3 are the same as the numbers in [TECH.md §11](TECH.md).

**Last update:** 2026-11-29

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
| P9 | Select the final name of the product | ✅ | The name is "CrossedWings" (2026-11-28). See [IDEA.md §7](IDEA.md). |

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
| S15 | Import the repo into Vercel. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` | ✅ | Done on 2026-11-29. The URL is https://crossedwings.vercel.app. The variables are set for Production and for Preview. |
| S16 | Set the Supabase Site URL to the Vercel URL (Authentication → URL Configuration) | ✅ | Done on 2026-11-29. |
| S17 | Install Docker Desktop or OrbStack | 👤 | Optional. It is necessary for the local backup stack (D4). |
| S18 | Write the interface contract (`docs/INTERFACE.md`, `src/api/contract.ts`) | ✅ | The "⛔ Wait" parts in section 3 can start now. Each owner fills in the stubs in `src/api/contract.ts`. |
| S19 | Apply migration `0007_demo_passwords.sql` (`npx supabase db push`). Then run `npm run seed -- --users-only` | ✅ | Migration `0007` is on the live database. The login of `edi`, `bri` and `nyc` (password = username) works (checked 2026-11-28). |
| S20 | Turn off "Confirm email" (Authentication → Sign In / Providers → User Signups). Increase the rate limit for sign-ups and sign-ins | 👤 | "Confirm email" is off (2026-11-28). The rate limit is not changed yet. Do it before the event. See [HANDOFF-U2.md §4.4](HANDOFF-U2.md). |
| S21 | Apply migration `0008_username_available.sql` (`npx supabase db push`). Then run `npm run e2e` | ✅ | Done on 2026-11-28. For task 1b. The migration adds one function and changes no table. The two `isUsernameAvailable` checks in step 1 of `npm run e2e` must pass. |
| S22 | Apply migration `0009_more_personalities.sql` (`npx supabase db push`) | ✅ | Done on 2026-11-28. For task 25. The check on `pigeons.personality` now permits `fussy` and `disorganised`. |
| S23 | Apply migration `0010_upgrades.sql` (`npx supabase db push`). Then run `npm run seed -- --rich` and `npm run e2e -- --upgrades` | ✅ | Done on 2026-11-28. The 7 checks of step 11 pass. For task 21. The migration adds `pigeon_upgrades`, `seed_grants`, `flights.upgrades` and the RPC `buy_upgrade`. It also changes `seed_balance()`. The app works before the migration, because a flight with no upgrades does not send the `upgrades` column. |

---

## 3. Build tasks

The team has two people:
- **U1** (flights): the engine, the map, the clock, interception, the seed script and the demo.
- **U2** (app): sign-in, chat, the inbox, pigeons, receipts, the typing indicator and the database rules.

Each person works on a separate branch and merges to `main` with a pull request. The hours are the estimates from [TECH.md §11](TECH.md).

**Branches (2026-11-28):** `main` contains all of the U1 and U2 work. Make new branches from `main`. See [HANDOFF-U1.md](HANDOFF-U1.md) and [HANDOFF-U2.md](HANDOFF-U2.md) for the split of the next work. The UI redesign is on `main` (task 12d). You can change the UI again. Follow the design rules in `design/README.md`.

### 3.1 MVP

| # | Task | Owner | Hrs | Status | Notes |
|---|---|---|---|---|---|
| 1 | Repo, Supabase, anonymous auth, username, home pin, geocoding, deploy | U2 | 3 | ✅ | The code is complete: sign-in, onboarding, place search, session gate, the login form, the logout button and the demo user switch. Login: `alice` (the director) uses `DEMO_PASSWORD`, the other demo accounts use their username as the password (S19). The Vercel deploy is live at https://crossedwings.vercel.app (S15 and S16, 2026-11-29). |
| 1a | A password at sign-up: `signUpWithPassword`, a password field, a username character rule | U2 | 2 | ✅ | Code done: `signUpWithPassword`, `PASSWORD_MIN` (6), `USERNAME_PATTERN`, the password field and unit tests. The `--signup` flag of `npm run e2e` passes on the live database. The browser test passes (2026-11-28): sign-up, log out, sign in again, a second context, a taken name and a wrong password ([TEST-RESULTS.md §8](TEST-RESULTS.md)). Plan: [HANDOFF-U2.md §4](HANDOFF-U2.md). |
| 1b | Check that the username is free on the first sign-up step (not at the last step) | U2 | 1 | ✅ | Done (branch `u2/username-check`): migration `0008_username_available.sql` (RPC `username_available`, for `anon` and `authenticated`), `isUsernameAvailable` in `src/api/auth.ts`, and the check on the name step (400 ms debounce, in `src/pages/usernameCheck.ts`). Unit tests pass. Migration `0008` is on the live database (task S21), and `npm run e2e` passes (2026-11-28). Plan: [HANDOFF-U2.md §3.1](HANDOFF-U2.md). |
| 2 | Flight engine: distance, wind, headwind, timeline builder, seeded RNG, unit tests | U1 | 9 | ✅ | The scaffold did the engine core. `src/api/plan.ts` has `planFlight`, `planReturnFlight`, `planInterceptFlight`, `canIntercept` and `derivePigeonStatus`, with 18 tests. If the weather call fails, `weatherForPath` uses the recorded fixture with the nearest route (`nearestFixture`). |
| 3 | Map, sprite interpolation, shared clock, director panel | U1 | 7 | ✅ | `/secrets/director` shows live flights from `useMyFlights()`, with a Live / Demo switch. It uses `usePigeonsByIds(ids)` for the pigeon names. The demo sign-in is at `/secrets/users`. Browser test T1 and T8 pass (2026-11-28, [TEST-RESULTS.md](TEST-RESULTS.md)). Bugs B1 and B2 (blank labels and blank flight panel on the director map) are fixed and checked in a browser. Bug N1 (2026-11-29): the "Demo flights" map was empty in a world ahead of real time. `useDemoWorld` now builds the demo world again after a clock jump. It is fixed and checked in a browser ([TEST-RESULTS.md §11](TEST-RESULTS.md)). |
| 4 | Conversations (1:1 and group), compose, send, inbox order, reply placeholders | U2 | 8 | ✅ | The code and the unit tests are complete. The pages are `/inbox`, `/new` and `/chat/:id`. The old `/c/:id` route redirects to `/chat/:id`. Browser test T3 and T6 pass against the live database (2026-11-28). |
| 5 | Event table, event feed, lost outcomes | U1 | 4 | ✅ | `feedWithOutcome` adds the end entry (delivered, lost, intercepted). The map keeps an ended pigeon visible for a short time. `events.test.ts` measures the event rates. |
| 6 | Pigeons: starter flock, status, hunger, personalities, pigeon picker | U2 | 3 | ✅ | The code is complete. The page is `/loft`. The old `/pigeons` route redirects to `/loft`. Browser test T3 passes against the live database (2026-11-28). U1 checked the hunger values (2026-11-28). The rule `clamp((now − fed_at − 12h) / 24h, 0, 1)` is in `hungry()` in `personality.ts`. The loft and `hungerSpeedMult` use it with the virtual clock. Starter pigeons, seed pigeons, wild pigeons, hatched pigeons and the feed all write a virtual `fed_at`. Example: Pavarotti has `fed_at` 1796086261113. The `rehearsal` clock is 1797001247892. The age is 254 h, so the expected hunger is 1 and the loft shows "starving". The cause is the 600× warp of the `rehearsal` world after the seed. This is correct. A pigeon of the `main` world was fed less than 9 virtual hours before, so its hunger is 0. No bug found. A new unit test checks the boundaries. |
| 7 | Return flights and read receipts (with the wait timeout) | U2 | 3 | ✅ | The code is complete (`markRead`, `ensureReturnFlight`, `useReturnSweeper`). `src/api/receipts.ts` calls `planReturnFlight` directly. `src/api/returnFallback.ts` is deleted (branch `u1/remove-fallbacks`). Browser test T4 passes against the live database (2026-11-28). Bugs B4 and B5 (a `409` on `flight_reads` and on `flights`) are fixed and checked in a browser. |
| 8 | Stale typing indicator | U2 | 2 | ✅ | The code and the unit tests are complete. Browser test T5 with two users passes (2026-11-28). |
| 9 | Unsend interception: solver, chaser on the map, race camera, outcomes | U1 | 6 | ✅ | The code is complete: `planInterceptFlight`, `canIntercept` and the race camera (U1), and `unsendMessage` (U2). `unsendMessage` now plans the interceptors before the first insert. `src/api/messages.ts` and `src/api/unsend.ts` call the contract planners directly. `src/api/planFallback.ts` is deleted (branch `u1/remove-fallbacks`). The unit tests replace the planners with `vi.mock('../plan')`. A mock of `../contract` does not work, because `contract.ts` re-exports `sendMessage` and `unsendMessage` (a circular import). Browser test T7 passes for the outcomes "Caught" and "Not caught" (2026-11-28). With a lead, the race shows on the map. Bug B7: the Unsend sheet said "can catch up" when the gap was too large. It is fixed and checked in a browser. Bug N2 (2026-11-29): the sheet used the base speed and ignored hunger and personality. The sheet now uses `airspeedKmh`, the same formula as `buildFlight`. It is fixed and checked in a browser. |
| 10 | Payload weight: speed multiplier, character limit, live ETA in the compose box | U2 | 1 | ✅ | The weight meter, the 280-character limit and the ETA are complete. `useRouteWind` gives the tailwind for the ETA. The compose box passes it to `estimateEta` as `tailKmh`. Browser test T3 passes. Bug B6: the ETA in the chat bubble uses the base speed only. It is fixed and checked in a browser. The regression test passed on 2026-11-29. |
| 11 | Seed script, seed search for the demo, fixtures, offline mode | U1 | 5 | 🔄 | Done: `rig-seeds.ts`, real fixtures, `seed.ts` (`--dry-run`, `--world`) and `npm run e2e` (a live test of the data flow). The seed has a wild pigeon, a lure and an egg. The scenario has a swapped pair. On 2026-11-29 the seed changed: 12 accounts with real names (4 stage accounts and 8 background users), and every row is a state that the app can reach. `checkFeasible()` in `scripts/lib/scenario.ts` checks this before the seed writes. The `main` world of the live database has this seed (2026-11-29 02:44 UTC). The 10 old test accounts are deleted. On 2026-11-29 at 10:18 UTC the seed changed again: 10 accounts (`alice`, `adrian`, `eason`, `max`, `agam`, `andrew`, `leo`, `peter`, `samuel` and `aidan`). `alice` uses `DEMO_PASSWORD`. Every other password is the username. `adrian` has 1000 seeds. The seed deleted `zara` and `lena`. The `main` world has this seed. |
| 12 | Polish: sprites for each flight kind, sounds, toasts | Both | 3 | ⬜ | The redesign added a toast system (`useToast` in `src/ui/Shell.tsx`) and toast copy (`src/copy/templates.ts`). The app has no sounds. Branch `brand/crossed-wings` renames the product to CrossedWings. It also gives a whimsical tone to all of the player text. It adds a 404 page. Branch `u1/ui-micro-tweaks` removes the status lines from the loft, the inbox and the tracker QR card. It closes the gap between the cost and the icon on the feed button. When breadcrumbs are out, the scatter button is disabled and shows "Crumbs are out". Only the UI does this check. The API does not stop a second scatter. A headless browser test passes (2026-11-28). The UI has no emoji now (2026-11-29). The time stamp, the swap label and the toast close button use icons. The engine labels have no emoji. `flightFromRow` removes the emoji from the old labels in the database. The test `noEmoji.test.ts` finds any new emoji in `src`. A copy pass (2026-11-29) shortens the empty-state text and removes the notes on the loft cards. The seed rule is now a bubble on the seed jar. The "Seen" line is aligned, and the map has a cartoon style (`goofUpStyle` in `src/map/mapStyle.ts`). The classified tracker keeps the old style. The favicon is now the pigeon logo (`public/favicon.svg`). Branch `ui/login-tooltips` (2026-11-29) changes the sign-up and sign-in pages. The mode toggle is now a button ("Fly home" or "Make a loft") on the left of the main button. All tooltips use the styled `TooltipLayer` (`src/ui/Tooltip.tsx`) and the `data-tip` attribute. The test `noNativeTitle.test.ts` finds any new `title` attribute on a DOM element. The parcel tracker link opens in a new tab. |
| 12a | RLS policies, migrations, RPCs, Realtime publication | U2 | 4 | ✅ | Migrations `0001` to `0009` are on the live database. `npm run e2e` checks the RLS rules and the `find_or_create_direct` and `username_available` RPCs. |
| 12b | Integration and bug fixes | Both | 6 | 🔄 | `main` contains all of the U1 and U2 work (2026-11-28). The merge had one conflict, in this file. Two fixes went into `src/api/pigeons.ts` (a caught target pigeon is `waiting` from `caughtAt`). PR #1 (login and logout) is on `main`. On `b00d0fb`: typecheck, lint, 329 tests, the build, the seed dry run and the rig check pass. |
| 12d | Port the UI redesign from `design/` into the app | Both | – | ✅ | On `main` (2026-11-28). Typecheck, lint, 323 tests and the build pass. All dev tools are under `/secrets/` (`/secrets/director`, `/secrets/users`, `/secrets/kit`). The player screens have no dev controls. `src/map/maplibre.ts` sets the MapLibre worker URL. Without it, no map loads. The director clock works in a browser. Not done: swap and jet-lag cards, breadcrumbs, eggs, the seed ledger and the message preview in the inbox list. These need new data from `src/api`. |
| 12c | Demo rehearsal | Both | 3 | ⬜ | Same as D7. Each run is live, with no seed before a run. Rehearse two runs with the procedure between runs ([DEMO.md §5.3](DEMO.md#53-between-runs)). See [DEMO.md §6](DEMO.md#6-preparation-checklist). |
| | **MVP total** | | **≈67** | | |

### 3.2 Tier 1

Do these tasks in this order if there is time. The first three tasks have the highest priority.

| # | Task | Owner | Hrs | Status | Notes |
|---|---|---|---|---|---|
| 14 | Parcel tracker page, town milestones, QR code | U1 | 3 | ✅ | `/track/:flightId` uses `getTracker`, with milestones, a progress bar, an ETA "(unless hawks)", an optional map and a QR code. It polls every 7 s. Browser test T2 passes with real flights (2026-11-28). M1: the flight panel covered the map at 390 px. It is fixed and checked in a browser. |
| 15 | Weather damage: rain total, `smudge()`, rain labels | U1 | 2 | ✅ | `smudge()` is done. The rain label is "Heavy rain over <town>". The rainy fixture gives damage 0.19. U2 part: `buildViewerMessages` sets `ViewerMessage.body`, `ViewerMessage.rain` and `Receipt.rain` (INTERFACE §8.2.1). The chat shows `ViewerMessage.body`. Browser test T9 passes in part (2026-11-28): the recipient sees the smudged body, and the sender sees "soggy". |
| 16 | Mid-air gossip: swap detection, `flight_swaps`, delivery rules | U1 | 3 | 🔄 | U1 side done: `closestApproach`, `detectSwap`, `planSwap`, `carriedMessageId`, the map icon and the seed. The tracker shows the swap. RLS `can_swap_flights` is correct (no new migration). U2 side: code done on branch `u2/swaps`. The browser test with the seeded pair (`bri` and `edi`) passes for the chat (2026-11-28): swap label, swap card, no "Liverpool", no Unsend, no console error. The swap icon on the map is tested (2026-11-28, [TEST-RESULTS.md §9](TEST-RESULTS.md)). `npm run seed -- --swap-now` inserts a swapped pair that is in the air. Both users get the swap marker at the swap point. The icon is visible for `bri`. For `edi`, the pin of Irn covered it (bug M2, z-order). M2 is fixed: the swap marker is above the pins that are not selected (branch `u1/swap-icon-z`). Plan: [HANDOFF-U2.md §5](HANDOFF-U2.md).<br>• `useSwaps` and `storeSwaps` are in `src/api/swaps.ts`. `sendMessage`, `retryDeliveries` and `unsendMessage` call `storeSwaps`.<br>• `buildViewerMessages` uses `carriedMessageId`. The chat shows the swap label and the swap card.<br>• `Home.tsx` passes `swaps` to the map.<br>• Unsend is not possible for a swapped flight.<br>• Unit tests and the e2e check of the seeded row are done. |
| 17 | Jet lag: time zone at signup, slow multiplier, body-clock timestamps | U1 | 1.5 | ✅ | Priority 3. The code is complete (branch `u1/jetlag-flows`).<br>• U1 engine part: `offsetHoursBetween`, `jetlagUntil`, `isPigeonJetLagged`, and `jetLagged?` in the plan inputs.<br>• The loft (`Pigeons.tsx`) shows the jet lag.<br>• Flows: `pigeonJetLagged` in `src/api/jetlag.ts` gives `jetLagged` to `sendMessage`, `retryDeliveries`, `unsendMessage` (before the first insert) and `ensureReturnFlight` (the parent is in `known`). A failed request gives `false`.<br>• Timestamps: `stampView` in `src/components/chat/stamp.ts`. The chat shows "sent 09:14" and a `clock` icon when the body clock and the time zone of the viewer differ. A tap shows the local time of the viewer. The viewer zone is the profile `tz`, else the browser zone.<br>• Unit tests are done.<br>• The live test passed on 2026-11-29, with two new accounts (New York and UK) in the world `qa-jetlag` ([TEST-RESULTS.md §11](TEST-RESULTS.md)). The return flight was ×0.7. The loft showed the "jet-lagged" chip. The second live test (2026-11-29, world `qa-jetlag2`, [TEST-RESULTS.md §12](TEST-RESULTS.md)) also passed. The UK loft showed the chip in the jet lag window. The compose ETA of a jet-lagged pigeon cannot occur: the pigeon is not at home until the jet lag ends. |
| 20 | Scenic routes | U1 | 2 | ✅ | `buildFlight` draws 1–3 waypoints from the `scenic` stream. Each waypoint is offset up to 25% of the distance. A quadratic Bézier passes through each waypoint. The path has 150 points or fewer. The rig is re-run: 3 rigged seeds changed. |
| 18 | Seeds and breadcrumbs (wild pigeon flights) | U2 | 2 | ✅ | On `main` (branch `u2/breadcrumbs-eggs`). `src/api/lures.ts`: `scatterBreadcrumbs`, `useLures`, `useLureSweeper` (INTERFACE §11.1.1). `/loft` has the scatter button and a "Breadcrumbs out" card for each lure in the air. The sweeper in `Shell` inserts the wild pigeon when the flight lands. A lost lure shows "No pigeon came". Browser test: a scatter, the landing and the wild pigeon (one time) pass. The "followed the crumbs" toast and the lost path were seen in the browser on 2026-11-29 ("No pigeon came"). |
| 25 | Two new personalities: fussy and disorganised | U1 | 1 | ✅ | The code and the unit tests are complete. The branch `u1/fussy-disorganised` is merged into `main` (commit `7369edc`). A fussy pigeon flies at 0.4× speed in rain, stops for 1 h from 4 mm/h, and gets 0.3× the hawk events. A disorganised pigeon flies at 1.05× speed and takes wrong turns (5% for each bucket, +10–30 km). Migration `0009_more_personalities.sql` changes the check on `pigeons.personality`. It was `0008` first, but task 1b has `0008` on the live database, so it is now `0009`. The migration is on the live database (task S22). Browser test (2026-11-29, in part): the loft shows a `fussy` pigeon, and the tracker shows a `disorganised` pigeon, with no console error. The second browser test passed (2026-11-29, [TEST-RESULTS.md §12](TEST-RESULTS.md)). The loft shows `fussy` and `disorganised` pigeons. A live tracker showed a wrong turn ("Took a wrong turn over Cardiff, +22 km"). |
| 19 | Eggs and hatch | U2 | 1.5 | ✅ | On `main` (branch `u2/breadcrumbs-eggs`). `src/api/eggs.ts`: `useEggs`, `useEggSweeper` and the pure rules (INTERFACE §11.1.1). The sweeper lays an egg for the latest milestone only (5 delivered deliveries each), and hatches the chick at `hatch_at`. `/loft` shows an egg card with the parent and the time until the egg hatches. Browser test: the chicks of Gordon, Pavarotti and Biscuit exist one time each. The hatch toast was seen in the browser on 2026-11-29. |
| 26 | More flight events: Wetherspoons, tree, roundabout, 747 hop, dropped words, marriage | Both | 3 | ✅ | The code and the unit tests are complete (2026-11-28). The total event rate did not change (TECH §7). A married pigeon retires and sends an egg home, only when the loft keeps 2 or more pigeons. The new events use the `events-more` RNG stream. The rig ran again. A browser test started on 2026-11-29, but it stopped before the end. The branch `u1/more-events` is merged into `main` (commit `a26a05e`). Test on 2026-11-29: `/secrets/kit` shows all of the new events (Wetherspoons, tree, roundabout, 747 hop, dropped words) and the married card, with no console error. This page uses engine flights and does not use the database. The second browser test passed (2026-11-29, [TEST-RESULTS.md §12](TEST-RESULTS.md)). The flight id is the engine seed, so the test agent gave the app flight ids with known events. Live flights showed all of the new events and the marriage. The sender saw "lost (eloped)" and the marriage card. The loft showed "Married, retired" and an egg. The recipient got nothing. Not tested live: no marriage in a small loft. |
| | **Tier 1 total** | | **≈15** | | |

### 3.3 Stretch

| # | Task | Owner | Hrs | Status |
|---|---|---|---|---|
| 21 | Upgrades (battery pack, government drone). The drone is a mystery upgrade. Its name and price show only after its first flight. Plan: [HANDOFF-U1.md §3.5](HANDOFF-U1.md) | U1 | 5–6 | ✅ | Done on 2026-11-28 (on `main`). TECH §8.11 describes the rules. The migration `0010_upgrades.sql` is on the live database (S23). `npm run e2e -- --upgrades` passes. The user did the browser test (TEST-RESULTS §10). The user made the drone stronger: ×3 speed, no random events, and no effect from rain, hunger, jet lag or the payload. `buy_upgrade` has a third parameter `p_at` (the virtual time of the client), because the server cannot know the clock world. The drone-only flight labels are in the backlog (#18). |
| 21b | The classified tracker and the drone sprite. The tracker page of a drone flight has a dark theme, redaction bars and a different voice. All of the courier icons of a drone flight show the drone | U1 | 1 | ✅ | Done on 2026-11-28 (on `main`). `ClassifiedTrackerView` uses the same data as the normal tracker (`src/tracker/model.tsx`). `Pigeon` has a `drone` prop, and `hasDrone(f)` is in the engine. A headless test on a live drone flight passed at 1280 px and at 390 px. The browser smoke test (`/secrets/director` and `/sky`) has no errors. The user checked the page in a browser. The drone pin on a map with a live drone flight was tested on 2026-11-29: `/sky`, the director map and the tracker show the drone. |
| 21c | Starting seeds: each user starts with 16 seeds, not 0 | – | 0.5 | ✅ | On `main` (2026-11-29). Migration `0011_starting_seeds.sql` adds 16 to `seed_balance()`. All users get the 16 seeds. The migration is on the live database: two new accounts started with 16 seeds (2026-11-29, [TEST-RESULTS.md §12](TEST-RESULTS.md)). |
| 21a | More upgrades (wax jacket, Greggs blinkers, wax seal). Do it after task 21. The plan is not written yet. | – | 2 | ⬜ |
| 22 | Real Greggs and wind turbine locations (cached Overpass data) | B | 3 | ⬜ |
| 23 | Windowsill strangers and stray pigeons | B/C | 3 | ⬜ |
| 24 | Racing leagues and web push | – | 3–4 each | ⬜ |

---

## 4. Demo preparation

The instructions for these tasks are in [DEMO.md](DEMO.md).

| # | Task | Status | Notes |
|---|---|---|---|
| D1 | Record the Open-Meteo fixtures for the demo routes (with one rainy route) | ✅ | Done. Record them again the night before the event ([DEMO.md §6.3](DEMO.md#63-the-night-before-the-event)). |
| D2 | Find the seeds for the interception at the Greggs and for the scroll swap | ✅ | The rig ran again after task 26 (2026-11-28). The reply, Greggs and lost seeds changed. The interception and swap seeds did not change. `npm run rig-seeds` finds the interception, the reply, the Greggs, the lost flight and the swap (bri and edi cross near Liverpool). The seed scenario inserts the swapped pair and its `flight_swaps` row. |
| D3 | Send the pre-sent messages on the night before the demo | ✅ | Not necessary. The runs are live, so they need no pre-sent messages. The seed gives the history ([DEMO.md §6.3](DEMO.md#63-the-night-before-the-event)). |
| D4 | Make a local `supabase start` stack with the seed data, as a backup | ⬜ | Needs S17. See [DEMO.md §6.2](DEMO.md#62-the-week-before-the-event). |
| D5 | Record a 60-second screen capture, as a backup | ⬜ | See [DEMO.md §6.2](DEMO.md#62-the-week-before-the-event). |
| D6 | Test the tracker page on a phone (390 px width) | ✅ | Browser test T2 passes (2026-11-28). The test used a 390 px headless viewport, not a real phone. Do a test on a real phone too ([DEMO.md §6.2](DEMO.md#62-the-week-before-the-event)). |
| D7 | Rehearse the demo script ([DEMO.md §1](DEMO.md#1-the-script)) | ⬜ | Same as task 12c. Rehearse in the `rehearsal` world ([DEMO.md §6](DEMO.md#6-preparation-checklist)). |
| D8 | Prepare a phone hotspot as a second network | ⬜ | See [DEMO.md §6.2](DEMO.md#62-the-week-before-the-event). |
| D9 | Forced demo events and director controls for live runs | 🔄 | Branch `u1/demo-forced-events` (pushed, not merged). The code is complete. Typecheck, lint, 535 tests and the build pass. The live test of "Flew into Max" and "Marriage" passed (2026-11-29). The live test of the second build is not done. See [HANDOFF-DEMO.md](HANDOFF-DEMO.md). All on `/secrets/director`:<br>• "Force the next send" (key `cw.forceEvent`): Flew into Max, Marriage or Hawk loss. If the app finds no such flight, the control stays armed.<br>• "Next unsend always catches" (key `cw.forceCatch`).<br>• "Bring all pigeons home": the clock moves forward until the pigeons of all flights that the director can read are at home and the eggs of the director hatched.<br>• A script card.<br>See [DEMO.md §4](DEMO.md#4-forced-events) and [DEMO.md §5.3](DEMO.md#53-between-runs). |
