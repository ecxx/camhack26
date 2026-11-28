# PigeonPost: Handoff to U2 (2026-11-28)

This document tells the U2 developer (or the U2 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`.

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work (wave 1 and wave 2). Make new branches from `main`.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 268 tests pass |
| `npm run seed -- --dry-run` | Pass |
| `npm run e2e` (live database) | 22 checks pass |

All of the functions in `src/api/contract.ts` have a body. No stub is left.

### 1.1 Live database
- Migrations `0001` to `0006` are on the live database. Migration `0007` (demo passwords) is not on it yet (TRACKER S19).
- A bug in `0006` is fixed: PL/pgSQL ends an `IF` condition at the first `THEN` outside parentheses. Put a `CASE` inside an `IF` condition in parentheses.
- The new seed script ran one time. The demo accounts are `cam`, `edi`, `bri` and `nyc`.
- The e2e test wrote some rows for `cam` and `edi`. Each body starts with "e2e test". A seed reset deletes them.

### 1.2 Test commands
| Command | What it does |
|---|---|
| `npm test` | All unit tests. No network. |
| `npm run e2e` | Signs in `cam` and `edi` with the anon key and runs the real `src/api` functions against the live database. It needs one demo account with 2 `home` pigeons. If no account has 2, it prints SKIP. |
| `npm run seed -- --world rehearsal` | Deletes the seed data of the demo accounts and seeds again. This also sends all of the pigeons home. |
| `npm run seed -- --dry-run` | Builds the seed data and writes nothing. |

## 2. Rules for the next phase

1. **The UI redesign is on `main`.** Follow the design rules in `design/README.md`. Put all dev tools under `/secrets/`. Do not put dev controls on the player pages.
2. Work on a branch (`u2/...` or `u1/...`). Merge to `main` often, in small pull requests.
3. Contract changes must be additive. Change `docs/INTERFACE.md` in the same pull request.
4. Update `docs/TRACKER.md` when the status of a task changes.

## 3. U2 work

Do the tasks in this order.

### 3.1 Start now (no U1 dependency)

1. **Rain damage in messages (task 15).** No code calls `smudge()` yet.
   - In `buildViewerMessages` (`src/api/derive.ts`), show a delivered body as `smudge(body, flight.damage, flight.seed)`. Use the flight that delivers the message to this viewer.
   - Never store the smudged text.
   - The sender sees the damaged copy only after the return pigeon lands ("Your message arrived a bit soggy 💧", TECH §8.8).
   - Each group member gets different damage, because each copy has its own flight.
2. **Pigeon names for the map (task 3).** `usePigeons(ownerId)` reads one owner. The director map needs the names of all of the pigeons in `useMyFlights()`. Add a hook such as `usePigeonsByIds(ids)`. RLS already lets a signed-in user read all pigeons.
3. **Unsend order (task 9).** `unsendMessage` (`src/api/unsend.ts`) inserts the system message before it plans the interceptor. If the plan fails, a "please ignore my last message" stays with no chaser. Plan the interceptors first. Then insert the system message and the flights.
4. **Compose ETA with the wind (task 10).** The ETA does not use the wind yet. Get the weather one time when the user picks the recipient (`fetchWeather(samplePoints(path))`). Then compute on each keystroke without a new fetch.

### 3.2 After U1 lands the helpers in section 4

5. **Scroll swaps (task 16).** After `sendMessage` and `unsendMessage` insert their flights, call `planSwap` for each new flight. Insert the result in `flight_swaps`. Treat `23505` as success (each flight can swap one time only). In `buildViewerMessages`, use `carriedMessageId` to find the message that a flight carries. Disable unsend for a flight that has a swap (`canIntercept` cannot see swaps).
6. **Jet lag (task 17).** Before `planFlight`, `planReturnFlight` or `planInterceptFlight`, call `isPigeonJetLagged` and pass `jetLagged`. Onboarding already saves `tz`.
7. **Breadcrumbs (task 18).** `spendSeeds('breadcrumbs', …)`. Then insert the `wild` flight from `planWildFlight`. Set `to_user` and `created_by` to me. Set `from_user` to `null`, because the `flights_insert` policy rejects any other value (INTERFACE §7.2.1). Then insert the `lures` row: `lures_insert` checks that the flight exists. When the flight lands, the owner client creates the pigeon with `lure_id` set and the personality from `wildPersonality(lureId)`.
8. **Eggs (task 19).** Insert an `eggs` row at each 5th delivery of a pigeon. Hatch when `now() >= hatch_at`, with `hatchPersonality(eggId, parentPersonality)`. Note: the starter cap trigger counts only `source = 'starter'`, but the RLS insert policy for pigeons has its own rules. Check it for `wild` and `egg`.

### 3.3 After the redesign
- Task 13: the compare-timelines view. `desyncScore` is in `src/engine/desync.ts`.
- The body-clock timestamps (task 17), and the buttons for breadcrumbs and eggs.
- Delete `src/api/planFallback.ts` and `src/api/returnFallback.ts`. They are dead code now, because the U1 planners exist. `src/pages/Conversation.tsx` and some U2 tests import them.
- Task 12: polish.

## 4. U1 work (planned contract additions)

U1 will add these functions to `src/api/contract.ts` and to `docs/INTERFACE.md`. U2 can write code against these names now. U1 will tell U2 if a name changes.

| Function | Purpose | Task |
|---|---|---|
| `planSwap(newFlight, others, children)` | Pure. Returns a `flight_swaps` row (`flight_a < flight_b`, `at`, `near_label`) or `null`. `others` are the flights in the air in the same conversation. Kinds: `delivery` and `intercept`. | 16 |
| `carriedMessageId(rec, swap, otherRec)` | Pure. The message that a flight delivers after a swap. | 16 |
| `isPigeonJetLagged(pigeonId, recs, tzByUser, departsAt)` | Pure. `true` if the last delivery of the pigeon crossed at least 2 h of UTC offset and `departsAt` is before the end of the jet lag. | 17 |
| `jetLagged?` in `PlanReturnInput` and `PlanInterceptInput` | Optional. Same meaning as in `PlanDeliveryInput`. | 17 |
| `planWildFlight({ id, ownerHome, departsAt })` | A `wild` flight from a random point 20 to 80 km away to the loft. `pigeonId` is `null`. | 18 |
| `wildPersonality(lureId)`, `hatchPersonality(eggId, parentPersonality)` | Pure. Personality from the hash (80% the parent for an egg). | 18, 19 |

Other U1 work: scenic routes with 1 to 3 waypoints (task 20), a weather fallback in `planFlight` that uses the fixture nearest to the route, and seed data for swaps, eggs and lures.

## 5. Known points
- `planReturnFlight` starts at the end of the parent path. For a lost or caught parent, set `fromKm` (the km at the loss, or `catchKm`).
- `canIntercept` checks the time only. It does not reveal a future loss.
- A caught target pigeon is `waiting` from `caughtAt`. `pigeonStatuses` passes the interceptor children to `derivePigeonStatus` for this.
- The flights table has no clock world column. All clock worlds share the same flights.
- `/secrets/director` and `/track/:id` are not yet tested in a browser with WebGL and live data.
