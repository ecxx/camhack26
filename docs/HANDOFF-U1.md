# CrossedWings: Handoff to U1 (2026-11-28)

This document tells the U1 developer (or the U1 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`. The U2 side has its own document: [HANDOFF-U2.md](HANDOFF-U2.md).

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work, with tasks 1a and 16. All checks pass on `11b1fe1`:

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 389 tests pass |
| `npm run e2e` (live database) | 31 checks pass |

The rebrand to "CrossedWings" is on `main` (branch `brand/crossed-wings`). It changed the product name and the UI text in most pages and components. If your branch started before the rebrand, merge `main` into it before you start §3.2 or §3.4.

### 1.1 What U1 owns and where it is
| Area | Files | Status |
|---|---|---|
| Engine | `src/engine/*` | Done: timeline, wind, events, catch, feed, smudge, swap, jet lag. No stub is left. |
| Planners | `src/api/plan.ts` (the contract calls it) | `planFlight`, `planReturnFlight`, `planInterceptFlight`, `planWildFlight`, `canIntercept`, `derivePigeonStatus` |
| Tracker | `src/api/tracker.ts`, `src/tracker/*`, `src/pages/Tracker.tsx` | Done. Browser test T2 passes. |
| Map and director | `src/map/*`, `src/pages/Director.tsx` | Done. The director map renders with live data in a headless browser with WebGL. |
| Clock | `src/clock/*` | Done. `?world=<id>` selects the clock world. |
| Weather | `src/api/openMeteo.ts`, `openMeteoParse.ts`, `fixtures/open-meteo/*` | Done. Real fixtures for 4 routes and 1 rainy day. The fallback uses the fixture with the nearest route. |
| Scripts | `scripts/seed.ts`, `rig-seeds.ts`, `record-fixtures.ts`, `e2e-live.ts`, `browser-smoke.mjs`, `scripts/lib/*` | Done for the current features. |

### 1.2 Important commands
| Command | When |
|---|---|
| `npx tsx scripts/rig-seeds.ts --check` | After each change to the engine or to the fixtures. If it says "stale", run `npx tsx scripts/rig-seeds.ts`. |
| `npm run seed -- --dry-run` | After each change to the engine, the scenario or the contract. |
| `npm run e2e` | After each change to `src/api`. It needs one demo account with 2 `home` pigeons. |

## 2. Rules

1. Follow the design rules in `design/README.md`. Put all dev tools under `/secrets/`.
2. Work on a branch (`u1/...`). Merge to `main` often, in small pull requests.
3. Contract changes must be additive. Change `docs/INTERFACE.md` in the same pull request.
4. Keep the engine pure. Use separate RNG streams (`makeRng(seed, '<stream>')`). Never add a draw to the `events` stream, because it changes all of the rigged seeds.
5. Update `docs/TRACKER.md` when the status of a task changes.
6. This batch changes files in `src/api` that U2 wrote. U2 has no open work now, so you own these files for this batch.

## 3. Next work

Use one branch for each task. Orders 1 to 4 are the last batch. They are all done. The live test of task 17 passed on 2026-11-29 ([TEST-RESULTS.md §11](TEST-RESULTS.md)).

The new work is order 5, task 21 (§3.5).

| Order | Task | Branch | Section | Status |
|---|---|---|---|---|
| 1 | Remove the two fallback files (notes of tasks 7 and 9) | `u1/remove-fallbacks` | §3.1 | Done |
| 2 | Task 17: jet lag in the flows and body-clock timestamps | `u1/jetlag-flows` | §3.2 | Done (live test passed) |
| 3 | Task 6: check the hunger values | `u1/hunger-check` | §3.3 | Done |
| 4 | Task 16: see the swap icon on the map | `u1/swap-icon-test` | §3.4 | Done (M2 fixed) |
| 5 | Task 21: upgrades (battery pack, government drone) | `u1/upgrades` | §3.5 | Done |

§3.1 to §3.4 stay here as a record.

### 3.1 Remove the two fallback files
`src/api/planFallback.ts` and `src/api/returnFallback.ts` were for the time before the planners existed. Now the planners never throw "not implemented", so the fallback code never runs.

1. In `src/api/messages.ts`, import `planFlight` from `./contract`. Remove `getPlanners()`.
2. In `src/api/unsend.ts`, import `canIntercept` and `planInterceptFlight` from `./contract`. Remove `getPlanners()`.
3. In `src/api/receipts.ts`, change `planReturn(...)` to `planReturnFlight(...)` from `./contract`.
4. Change the tests that use `setPlannersForTests` (`messages.test.ts`, `unsend.test.ts`). Use `vi.mock('../contract', ...)` with `importOriginal`, and replace only the planner functions.
5. Delete the tests of the fallback code: `describe('planFallback')` in `messages.test.ts` and `describe('buildReturnLocally')` in `receipts.test.ts`. Also delete the tests that use `fallbackCanIntercept` or `fallbackPlanInterceptFlight`.
6. Delete the two files. Run `git grep -n "Fallback"` and remove the old comments.
7. Run all checks and `npm run e2e`.

Caution: Do not delete the tests that check the behavior of `sendMessage`, `unsendMessage` and `ensureReturnFlight`. Change only how they replace the planners.

### 3.2 Task 17: jet lag in the flows
Read TECH.md §8.10 first. The U1 part is done: `isPigeonJetLagged`, and `jetLagged?` in the plan inputs. The loft (`src/pages/Pigeons.tsx`) already shows the jet lag. These parts are not done:

- `messages.ts`, `receipts.ts` and `unsend.ts` do not pass `jetLagged` to the planners.
- The chat timestamp has no clock icon, and a tap does not show the real local time.

Steps for the flows:
1. Write a helper `pigeonJetLagged(pigeonId, departsAt, known)` in a new file `src/api/jetlag.ts`.
   - `known` is a list of the flights that the caller already has (`FlightRec[]`).
   - The helper adds the latest delivered `delivery` flight of the pigeon from the database. RLS lets the owner of the pigeon read it.
   - It gets the `tz` of `fromUser` and `toUser` with `getUsers`.
   - It returns `isPigeonJetLagged(pigeonId, recs, tzByUser, departsAt)`.
   - If a request fails, it returns `false`. A jet lag error must not stop a send.
2. In `sendMessage` and `retryDeliveries`, set `jetLagged` for each delivery.
3. In `unsendMessage`, set `jetLagged` for each interceptor. Do this before the first insert (the rule of INTERFACE §9).
4. In `ensureReturnFlight`, set `jetLagged` for the return flight. Put the parent flight in `known`. The parent delivery is usually the flight that crossed the time zones, so the return is usually jet lagged (TECH §8.10).
5. Write unit tests for the helper: no flights, a UK-only flight, a New York flight before and after `jetlag_until`, and a failed request.

Steps for the timestamps (`src/components/chat/MessageBubble.tsx`):
1. `formatSentAt` already shows the time in `message.sender_tz`. This is the body clock.
2. If `sender_tz` and the time zone of the viewer give a different time, add the `clock` icon after the stamp ("sent 09:14" and the icon).
3. When the user taps the stamp, show the real local time of the viewer. A second tap shows the body clock again.
4. If the two times are the same, show no marker and no tap action.
5. Put the new text in `src/copy/templates.ts`. Follow the tone of the rebrand.

Test the flows with `edi` and `nyc` at a high clock speed. The New York route is about 66 virtual hours. Make sure that the return of a New York delivery is slower (×0.7) and that the loft shows the "jet-lagged" chip.

### 3.3 Task 6: check the hunger values
In browser test T3, most pigeons were "starving" at the start. Nobody checked whether this was correct.

1. Read the rule in TECH.md §3: `hungry = clamp((now − fed_at − 12h) / 24h, 0, 1)`. All times are virtual ms.
2. Make sure that `hungry()` in `src/pages/Pigeons.tsx` and `hungerSpeedMult` in `src/engine/personality.ts` use this rule.
3. Make sure that `fed_at` of a new starter pigeon and of a seed pigeon is a virtual time, not a real time.
4. Make sure that a feed writes a virtual `fed_at`.
5. Compute the expected value for one demo pigeon from its `fed_at` and the clock row. Compare it with the loft.

A clock world at 600× moves 12 virtual hours in 72 real seconds. Thus "starving" after a warp is correct. Record the result in the task 6 notes of the tracker. If you find a bug, fix it on the same branch.

### 3.4 Task 16: see the swap icon on the map
The chat side of the swaps passes the browser test. Nobody saw the swap icon on the map, because the seeded swapped flights landed. The map shows only flights in the air.

1. Add an option to `scripts/seed.ts` that inserts a swapped pair with `departs_at` near the current virtual time of the world. Use the `rehearsal` world.
2. Use the pair from the rig (`bri` and `edi`, near Liverpool).
3. Sign in as `bri`. Look at `/sky` (the Home map) while both flights are in the air. Look for the swap icon at the swap point.
4. Sign in as `edi`, and do the same check.
5. Record the result in [TEST-RESULTS.md](TEST-RESULTS.md) and in the task 16 notes of the tracker.

Caution: Do not seed the `main` world for this test.

### 3.5 Task 21: upgrades (battery pack and government drone)

The user approved this design on 2026-11-28. The estimate is 5 to 6 hours.

#### 3.5.1 Decisions
- An upgrade is for one pigeon, not for the flock. A pigeon can have each upgrade one time only.
- The user buys an upgrade with seeds. The purchase is permanent.
- Use the icons in `src/ui/Icon.tsx`. Do not use emoji in the UI, in the copy or in the new engine labels.
- The UI lets the user buy an upgrade only when the pigeon is `home`. Thus the first flight with the upgrade is a flight that the user starts.
- Each flight stores the upgrades of its pigeon at plan time. All clients then render the same flight, and no other user must read `pigeon_upgrades`.

| Kind | Name in the UI | Price | Effect |
|---|---|---|---|
| `battery_pack` | "Battery pack" | 40 seeds | Adds the power line event. Each 15 km bucket over land has a 4% chance. The pigeon stops for 5 to 10 min, then flies 10% faster. The total bonus stops at +30%. |
| `gov_drone` | "CLASSIFIED" before the reveal, "Government drone" after it | 500 seeds (hidden) | Airspeed ×3, and the ground speed cap is ×3 too. No random events, so no hawk loss. Rain, hunger, jet lag and the payload do not make it slower. The wind still counts. A battery pack still adds the power line stops. (The user changed this on 2026-11-28. The first plan was ×1.5 speed, ×0.5 hawks, no Greggs and no toddlers.) |

For scale: a London–Manchester return gives approximately 26 seeds, and a London–Edinburgh return gives approximately 53 seeds. The drone costs approximately 10 London–Edinburgh round trips.

#### 3.5.2 The mystery upgrade (`gov_drone`)
Before the reveal, the shop does not show the name, the description or the price of the drone. The upgrade has three states:

| State | Condition | The UI shows |
|---|---|---|
| Not bought | No `pigeon_upgrades` row | The `lock` icon. Black bars in place of the name, the description and the price (`███` and the `grain` icon). Copy: *"Purchase is final. Questions are not."* |
| Bought, not revealed | A row exists. No flight of the pigeon with `gov_drone` has departed. | The pigeon card shows the `box` icon and *"???"*. |
| Revealed | A flight of the pigeon with `gov_drone` has `departs_at <= now` | The real name and the effects. The map shows the drone icon for the flight. |

Rules:
1. Do not show the price as a number. If the balance is too low, disable the buy button. Show *"You cannot afford whatever this is."*
2. Do not store a "revealed" flag in the database. Write a pure function `droneRevealed(pigeonId, flights, nowMs)` that derives the state from the flights.
3. Play the reveal animation one time on each device. Keep the localStorage key `cw.droneReveal.<pigeonId>`.
4. After `sendMessage` or `unsendMessage` returns, look for a new flight with `gov_drone`. If the localStorage key is absent, open the reveal sheet.
5. The loft also opens the reveal sheet when the drone is revealed and the key is absent. This covers a second device and a closed tab.
6. The reveal sheet is a document with black bars. The bars go away one at a time. The text is *"FIRMWARE UPDATE 4.2 COMPLETE. GOVERNMENT DRONE ACTIVE."*, then *"Birds aren't real."*
7. If the user sets `prefers-reduced-motion`, show the final text with no animation.

Notes:
- The name and the copy of the drone are in the JS bundle. This is acceptable at a hackathon.
- Before the reveal, the ETA in the compose box uses the real drone speed. The fast ETA is a hint. This is acceptable.

#### 3.5.3 Database: migration `0010_upgrades.sql`
Migration `0008` is `0008_username_available.sql` (task 1b). Migration `0009` is `0009_more_personalities.sql` (task 25). Use `0010`. Before you add a migration, look at `supabase/migrations/` on `origin/main` and use the next free number.

1. Make the table `pigeon_upgrades`:
   ```sql
   create table public.pigeon_upgrades (
     id            uuid primary key default gen_random_uuid(),
     pigeon_id     uuid not null references public.pigeons (id) on delete cascade,
     owner_id      uuid not null references public.users (id) on delete cascade,
     kind          text not null check (kind in ('battery_pack', 'gov_drone')),
     spend_id      bigint not null unique references public.seed_spend (id),
     installed_at  bigint not null,  -- virtual ms
     unique (pigeon_id, kind)
   );
   ```
2. Enable RLS. Add a select policy for the owner only. Do not add an insert policy. Only the RPC inserts rows.
3. Add the column `flights.upgrades text[] not null default '{}'`. `get_tracker` uses `to_jsonb(f)`, so the tracker gets the column with no change.
4. Write the RPC `buy_upgrade(p_pigeon uuid, p_kind text)` with `security definer` and `set search_path = public`. It does these steps in one transaction:
   - It makes sure that the owner of the pigeon is `auth.uid()`. If not, it raises `42501`.
   - It gets the price from a `case` on `p_kind`. Keep these prices the same as `UPGRADE_CATALOG`.
   - It inserts a `seed_spend` row with kind `'upgrade'`. The trigger from `0006` raises `23514` when the balance is too low.
   - It inserts the `pigeon_upgrades` row. A second purchase raises `23505`, and the transaction removes the spend row.
5. Grant `execute` on `buy_upgrade` to `authenticated` only.
6. Make the table `seed_grants (id, user_id, amount integer check (amount > 0), reason text, at bigint)`. Add a select policy for the owner. Do not add an insert policy. Only the service role inserts rows.
7. Change `seed_balance()` to add the sum of the grants of the user. The trigger `enforce_seed_balance` calls `seed_balance()`, so it gets the change with no other edit.

The UI does the `home` check, as it does for the breadcrumbs. The RPC does not do this check.

#### 3.5.4 Engine
1. Make a new file `src/engine/upgrades.ts`, with the same shape as `PERSONALITIES`:
   ```ts
   export type UpgradeKind = 'battery_pack' | 'gov_drone';
   export interface UpgradeMods {
     speed: number; hawkMult: number; greggsMult: number; breadMult: number;
     ignoreHunger: boolean; powerLines: boolean;
   }
   export function combineUpgrades(kinds: readonly UpgradeKind[]): UpgradeMods;
   ```
2. Add `upgrades?: UpgradeKind[]` to `BuildInput` and to `Flight`. `buildFlight` copies the sorted list into the flight.
3. In `buildFlight`, apply the multipliers:
   - Multiply `airBase` by `speed`. If `ignoreHunger` is true, use 1 in place of `hungerSpeedMult(...)`.
   - Multiply the Greggs, the toddler and the hawk thresholds by `greggsMult`, `breadMult` and `hawkMult`.
4. Add the power line event:
   - Make a second stream: `makeRng(seed, 'upgrades')`.
   - When `powerLines` is true, draw two values in each bucket (the chance and the duration). Draw them in all buckets, also over the sea.
   - Over land, if the chance is below `0.04 * scale`, add a stall of 5 to 10 min. Use the event `'powerline'` and the label `Recharged on a power line<where>`.
   - After each stall, set `batteryBoost = Math.min(batteryBoost * 1.1, 1.3)`. Multiply `air` by `batteryBoost`.
   - Put the roll after the hawk roll and after `if (lost) break`.
5. Add `'powerline'` to `EventKind`. The `Record` types then make you add it in these places:
   - `TEXT_KIND` in `src/map/eventKinds.ts`;
   - `TEXT_KIND` in `src/components/letters/helpers.ts`;
   - `eventText` in `src/copy/templates.ts`.
6. Write `src/engine/__tests__/upgrades.test.ts`:
   - A flight with `upgrades: []` is the same as a flight with no `upgrades` field. Use one rigged seed.
   - A drone flight has no Greggs or toddler events in 500 seeds. It arrives earlier than the same flight without the drone.
   - The power line rate is approximately 4% for each bucket. The boost stops at 1.3.

Caution: Do not add, remove or move a draw in the `events` stream. Run `npx tsx scripts/rig-seeds.ts --check`. If it says "stale", fix the engine. Do not rig the seeds again.

#### 3.5.5 Contract and API
Change `src/api/contract.ts` and `docs/INTERFACE.md` in the same pull request. All changes are additive.

1. Add `upgrades: string[]` to `FlightRow`. Add it to the mapping from a row to a `Flight` and to the mapping back.
2. Add `upgrades?: UpgradeKind[]` to `PlanDeliveryInput`, `PlanReturnInput` and `PlanInterceptInput`. `plan.ts` gives them to `buildFlight`. Wild flights have no upgrades.
3. Make a new file `src/api/upgrades.ts` with these exports:
   - `UPGRADE_CATALOG`: the kind, the price, the icon and `secret: true` for the drone.
   - `buyUpgrade(pigeonId, kind)`: it calls the RPC.
     - `23514` becomes `'invalid'`.
     - `23505` becomes `'conflict'`.
     - `42501` becomes `'forbidden'`.
     - After a purchase, it calls `notifySeedsChanged()`. Export that function from `seeds.ts`.
   - `usePigeonUpgrades()`: `Live<Record<string, UpgradeKind[]>>` (the key is the pigeon id).
   - `pigeonUpgrades(pigeonId)`: an async helper for the flows. If the request fails, it returns `[]`. An upgrade error must not stop a send.
   - `droneRevealed(pigeonId, flights, nowMs)`: the pure function from §3.5.2.
4. In `sendMessage`, `retryDeliveries` and `unsendMessage`, call `pigeonUpgrades` and give the result to the planners. In `unsendMessage`, do this before the first insert (INTERFACE §9).
5. In `ensureReturnFlight`, use the `upgrades` of the parent flight. Do not read `pigeon_upgrades`.
   - The client of the recipient can also make the return. RLS does not let it read the upgrades of the sender.
   - The parent flight gives the same value on all clients.
   - The "limping home" return also uses this rule.
6. Write the unit tests with `fakeSupabase.ts`.

#### 3.5.6 UI
Follow `design/README.md`.

1. Add the icons `battery` and `drone` to `src/ui/Icon.tsx`. Use the grid of 24 × 24, a stroke of 2 px and no fill. Use `lock` for the classified card, `box` for the "???" badge and `grain` for the seeds.
2. In `src/components/loft/PigeonCard.tsx`:
   - Add an "Upgrades" button. Enable it only when the pigeon is `home`.
   - Show a badge for each upgrade: `battery`, then `box` with "???" before the reveal, then `drone` after the reveal.
3. Make `src/components/loft/UpgradeSheet.tsx`. It shows the catalog for one pigeon. An upgrade that the pigeon has shows the `check` icon. The drone card has the three states of §3.5.2.
4. Make `src/components/loft/DroneReveal.tsx` for the reveal sheet (§3.5.2, rules 4 to 7).
5. In `src/map/BirdPin.tsx`, show the `drone` icon in place of the bird when `flight.upgrades` includes `gov_drone`. This applies to all users who see the flight, and to the tracker map.
6. Put all of the new text in `src/copy/templates.ts`. Follow the tone of the rebrand.

#### 3.5.7 Seed script and demo
1. Add the option `--rich` to `scripts/seed.ts`. It inserts a `seed_grants` row of 600 seeds for each demo account. This is enough for one drone and one battery pack.
2. `seed_grants` has no clock world column, the same as `flights`. A grant applies in all worlds.
3. Rehearse in the `rehearsal` world:
   1. Sign in as `cam`.
   2. Buy the drone for a `home` pigeon.
   3. Send a message to `edi` with that pigeon.
   4. Make sure that the reveal sheet opens.
   5. Sign in as `edi`. Make sure that the map shows the drone icon.

#### 3.5.8 Checks
1. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`.
2. Run `npx tsx scripts/rig-seeds.ts --check`. It must not say "stale".
3. Run `npm run seed -- --dry-run`.
4. Add these checks to `npm run e2e`, then run it:
   - A purchase with enough seeds makes one spend row and one upgrade row.
   - A second purchase of the same kind gives `23505` and no new spend row.
   - A purchase with too few seeds gives `23514`.
   - Another user cannot read the `pigeon_upgrades` rows.
   - An `authenticated` user cannot insert into `seed_grants`.
   - The price in the RPC is the same as the price in `UPGRADE_CATALOG`.
5. Do the browser test of §3.5.7. Record the result in [TEST-RESULTS.md](TEST-RESULTS.md).
6. Update task 21 in [TRACKER.md](TRACKER.md).

## 4. Demo preparation

The Vercel deploy (S15 and S16) is live at https://crossedwings.vercel.app (2026-11-29). The tracker QR code and the phone test (D6) can now use the public URL.

| Task | What to do |
|---|---|
| 12c, D7 | Rehearse the demo script in the `rehearsal` world. Run the interception at 600× or slower. The rig gives a launch window of 12 to 53 virtual minutes after the target departs. |
| D1, D3 | The night before the demo, record the fixtures again and run the rig. Seed the `main` world: `npm run seed -- --world main --yes-main`. Run the seed again 15 minutes before the demo (see the caution below this table). |
| D4 | Make a local `supabase start` stack with the seed data. This needs Docker (S17). |
| D5 | Record a 60-second screen capture. |
| D6 | Test `/track/:id` on a phone (390 px). |
| D8 | Prepare a phone hotspot as a backup network. |

Caution: run the seed again 15 minutes before the demo. The stage events are relative to the time of the seed. The interception target departs at the seed time. The "Seen" return lands 3 minutes later, the egg of Gordon hatches 11 minutes later and the hawk takes the flight of `eason` 45 minutes later.

Caution: close all app tabs of the demo accounts before you run the seed. An open tab runs sweepers that react to the new rows. The seed inserts each delivery with its return, and it checks the result. If it shows "the database differs from the scenario", close the tabs and run the seed again.

The seed has 12 accounts (see `scripts/lib/demo.ts` and `docs/HANDOFF-TESTS.md` section 3.3). Each row is a state that the app can reach:
- Each user has 2 starter pigeons. The other pigeons hatched from eggs or came from breadcrumbs.
- Each feed and each lure is a `seed_spend` row. The seeds come from landed returns only. The seed does not use `seed_grants` (use `--rich` only to show the drone).
- `checkFeasible()` builds each flight again with the hunger, the jet lag and the marriage flag of the app.

To change the history, run `SEED_DEBUG=1 npm run seed -- --dry-run`. It lists each message that has no free pigeon, and the deliveries of each pigeon.

Do the rehearsal after §3.2. Jet lag changes the speed of the New York flights in the demo.

## 5. Known points
- Headless browser tests with WebGL are possible. Use new headless mode with SwiftShader. See [HANDOFF-TESTS.md §3.2](HANDOFF-TESTS.md).
- The flights table has no clock world column. All clock worlds share the same flights. The last seed run wins.
- `canIntercept(target, nowMs)` cannot see swaps. The caller checks `flight_swaps`.
- `planReturnFlight` starts at the end of the parent path. For a lost or caught parent, the caller sets `fromKm`.
- `HAWK_LOSS` is 0.04. TECH §7 gives the measured loss rates. Run the rig check after each change to the parameters.
- The tracker applies the clock row of the payload only for the `main` world.
- The auth email domain stays `pigeonpost.test` after the rebrand. All live accounts sign in with it.
