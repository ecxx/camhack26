# PigeonPost: Handoff to U2 (2026-11-28)

This document tells the U2 developer (or the U2 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`.

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work. Make new branches from `main`.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 326 tests pass (on `b5ce43c`) |
| `npm run seed -- --dry-run` | Pass |
| `npm run e2e` (live database) | 22 checks pass |

- All of the functions in `src/api/contract.ts` have a body. No stub is left.
- Migrations `0001` to `0007` are on the live database. The demo accounts are `cam`, `edi`, `bri` and `nyc`.
- A browser test run against the live database is in progress. See [HANDOFF-TESTS.md](HANDOFF-TESTS.md).

## 2. Rules

1. Follow the design rules in `design/README.md`. Put all dev tools under `/secrets/`.
2. Work on a branch (`u2/...`). Merge to `main` often, in small pull requests.
3. Contract changes must be additive. Change `docs/INTERFACE.md` in the same pull request.
4. Update `docs/TRACKER.md` when the status of a task changes.

## 3. Next work: breadcrumbs and eggs (tasks 18 and 19)

Spec: TECH §8.6. Branch: `u2/breadcrumbs-eggs`. Estimate: 3.5 h. These tasks give the player more pigeons. The U1 support, the tables, the RLS policies and the seed data are done. No migration is necessary.

The browser test fixes are on `main` (see [TEST-RESULTS.md](TEST-RESULTS.md)). Merge `main` into your branch before you change `src/api/receipts.ts`, `src/api/typing.ts` or `src/pages/Conversation.tsx`.

### 3.1 Code that exists
| Item | Where |
|---|---|
| `planWildFlight({ id, ownerHome, departsAt })`: a `wild` flight from a random point 20 to 80 km away to the loft | `src/api/contract.ts`, `src/api/plan.ts` |
| `wildPersonality(lureId)`, `hatchPersonality(eggId, parentPersonality)` | `src/engine` (exported by the contract) |
| `spendSeeds('breadcrumbs', …)`, `BREADCRUMB_COST_SEEDS` (10), `useSeedBalance` | `src/api/seeds.ts`, `src/api/contract.ts` |
| `derivePigeonStatus`: gives `incoming` for a `wild` flight in the air | `src/api/plan.ts` |
| The `incoming` label "Breadcrumbs out" | `src/ui/meta.ts` |
| `breadcrumbsToast`, `eggHatchedToast` | `src/copy/templates.ts` |
| The pattern for a pigeon insert (`createStarterFlock`) | `src/api/pigeons.ts` |
| The breadcrumbs card (disabled) and the TODO for the egg card | `src/pages/Pigeons.tsx` (`/loft`) |
| The `/sky` map hides `wild` flights already | `src/pages/Home.tsx` |

### 3.2 Database rules (`0002_rls.sql`)
- `flights_insert` for a `wild` flight: `created_by = auth.uid()`, `to_user = auth.uid()` and `from_user` null.
- `lures_insert`: `user_id = auth.uid()`, and a `wild` flight with that `flight_id` and `to_user = auth.uid()` must exist. Insert the flight first.
- `eggs_insert`: `owner_id = auth.uid()`, and the parent pigeon must belong to the user. `unique (parent_pigeon_id, milestone)` stops a second egg for the same milestone.
- `pigeons_insert`: `source = 'wild'` needs a `lure_id` of a lure of the user. `source = 'egg'` needs an `egg_id` of an egg of the user.
- `pigeons.lure_id` and `pigeons.egg_id` are unique. A second insert gives `23505`. Treat `23505` as success, because another client or tab did the insert first.
- The starter cap trigger counts only `source = 'starter'`. It does not stop a wild pigeon or a chick.

### 3.3 Task 18: breadcrumbs
1. Write `scatterBreadcrumbs()` in a new file, `src/api/lures.ts`. Do these steps in this order:
   1. Make one new uuid. Use it as the flight id and as the lure id. `wildPersonality` and the seed data use this rule.
   2. Call `spendSeeds('breadcrumbs', BREADCRUMB_COST_SEEDS)`. Stop if the balance is too low (`invalid`).
   3. Call `planWildFlight({ id, ownerHome: my home, departsAt: round(now()) })`.
   4. Insert the flight. Set `kind = 'wild'`, `pigeon_id` null, `from_user` null, `conversation_id` null, and `to_user` and `created_by` to me.
   5. Insert the `lures` row: `id`, `user_id` = me, `placed_at` = `departsAt`, `flight_id` = `id`.
2. Write a hook, for example `useLures()`, that gives my lures with their flights.
3. Write a sweeper hook, for example `useLureSweeper()`. When a lure flight ended with the outcome `delivered`, insert the pigeon:
   - `source = 'wild'`, `lure_id` = the lure id, `personality = wildPersonality(lureId)`, `fed_at` = the arrival time;
   - a name from a list, picked with a hash of the lure id, so that two tabs pick the same name.
4. If the wild flight is lost, no pigeon arrives. Show the event, for example "A hawk got there first". Do not give the seeds back.
5. On `/loft`, turn on the "Scatter breadcrumbs" button. Disable it when the balance is less than 10. Show `breadcrumbsToast` after a scatter.
6. Show each lure in the air as a card with the status "Breadcrumbs out" and no position. TECH §8.6 says that the player does not see the route or the events of a wild flight.

### 3.4 Task 19: eggs
1. Write the hooks in a new file, `src/api/eggs.ts`. Add a sweeper, for example `useEggSweeper()`.
2. Lay an egg:
   - For each of my pigeons, count its delivered `delivery` flights. A flight counts only if it arrived before `now()` and no interceptor caught it.
   - Use `flightEndInfo(flight, children)` (`src/engine/feed.ts`) to get the end of each flight. The children are its interceptor flights.
   - When the count reaches a multiple of 5, insert an `eggs` row: `milestone = count / 5`, `laid_at = round(now())` and `hatch_at = laid_at + 4 h`.
   - Treat `23505` as success.
3. Hatch an egg:
   - When `now() >= hatch_at`, insert the chick: `source = 'egg'`, `egg_id`, `parent_id` = the parent, and `personality = hatchPersonality(eggId, parentPersonality)`.
   - Use the name "<parent> Jr." and `fed_at = hatch_at`.
   - Treat `23505` as success. Show `eggHatchedToast` one time.
4. On `/loft`, add the egg card in place of the TODO. Show the parent and the time until the egg hatches.

### 3.5 Where to mount the sweepers
Mount `useLureSweeper` and `useEggSweeper` in the signed-in shell (`src/ui/Shell.tsx`), so that they run on all player pages. Use the same pattern as `useReturnSweeper`. Fire them on a timer at the next landing or the next `hatch_at`, not on each tick.

### 3.6 Contract and tests
1. Add the new functions and hooks to `src/api/contract.ts` and to `docs/INTERFACE.md` in the same pull request.
2. Write unit tests for the pure parts: the egg milestone count, the name pick, and the order of the inserts.
3. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`.
4. Run `npm run e2e`. Add a check for a scatter and a check for an egg insert, if possible.
5. Test in a headless browser. Sign in as `cam`. See [HANDOFF-TESTS.md §3](HANDOFF-TESTS.md).
   - The seed scenario has a wild pigeon for `cam` that lands more than 10 minutes after the seed time. It also has an egg of Gordon that hatches 10 minutes after the seed time.
   - The last seed run was some time ago. These events can be in the past. Do not run a seed reset without the agreement of the user.
   - You can also scatter breadcrumbs and use the director clock to make the wild flight land.
6. Update tasks 18 and 19 in `docs/TRACKER.md`.

## 4. Other open U2 work

`docs/TRACKER.md` lists the other open U2 tasks: 16 (swaps), 17 (jet lag in the flows), 12 (polish) and the removal of the two fallback files.

Do not start the tasks that change the send, unsend or receipt code (16, 17 and the fallback files) until the browser test run is complete. A change to that code during the test run makes the test results unclear.

## 5. Known points
- The flights table has no clock world column. All clock worlds share the same flights.
- `canIntercept` checks the time only. It cannot see swaps. The caller checks `flight_swaps`.
- The client hides a message body until its flight arrives. RLS does not do this, because the clock is virtual.
