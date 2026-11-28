# Crossed Wings: Handoff to U1 (2026-11-28)

This document tells the U1 developer (or the U1 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`. The U2 side has its own document: [HANDOFF-U2.md](HANDOFF-U2.md).

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work, with tasks 1a and 16. All checks pass on `11b1fe1`:

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 389 tests pass |
| `npm run e2e` (live database) | 31 checks pass |

The rebrand to "Crossed Wings" is on `main` (branch `brand/crossed-wings`). It changed the product name and the UI text in most pages and components. If your branch started before the rebrand, merge `main` into it before you start §3.2 or §3.4.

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

## 3. Next work: the last open code tasks

Do the tasks in this order. Use one branch for each task.

| Order | Task | Branch | Section |
|---|---|---|---|
| 1 | Remove the two fallback files (notes of tasks 7 and 9) | `u1/remove-fallbacks` | §3.1 |
| 2 | Task 17: jet lag in the flows and body-clock timestamps | `u1/jetlag-flows` | §3.2 |
| 3 | Task 6: check the hunger values | `u1/hunger-check` | §3.3 |
| 4 | Task 16: see the swap icon on the map | `u1/swap-icon-test` | §3.4 |

Do §3.1 first. §3.2 changes the same calls in `messages.ts`, `receipts.ts` and `unsend.ts`.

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
- The chat timestamp has no 🕰️ marker, and a tap does not show the real local time.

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
2. If `sender_tz` and the time zone of the viewer give a different time, add 🕰️ after the stamp ("sent 09:14 🕰️").
3. When the user taps the stamp, show the real local time of the viewer. A second tap shows the body clock again.
4. If the two times are the same, show no marker and no tap action.
5. Put the new text in `src/copy/templates.ts`. Follow the tone of the rebrand.

Test the flows with `edi` and `nyc` at a high clock speed. The New York route is about 66 virtual hours. Make sure that the return of a New York delivery is slower (×0.7) and that the loft shows 😵‍💫.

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

## 4. Demo preparation

The Vercel deploy (S15 and S16) is delayed. The user does it later in the dashboards. The tracker QR code and the phone test (D6) need the public URL.

| Task | What to do |
|---|---|
| 12c, D7 | Rehearse the demo script in the `rehearsal` world. Run the interception at 600× or slower. The rig gives a launch window of 12 to 53 virtual minutes after the target departs. |
| D1, D3 | The night before the demo, record the fixtures again and run the rig. Seed the `main` world: `npm run seed -- --world main --yes-main`. Then send the pre-sent messages at 1×. |
| D4 | Make a local `supabase start` stack with the seed data. This needs Docker (S17). |
| D5 | Record a 60-second screen capture. |
| D6 | Test `/track/:id` on a phone (390 px). |
| D8 | Prepare a phone hotspot as a backup network. |

Do the rehearsal after §3.2. Jet lag changes the speed of the New York flights in the demo.

## 5. Known points
- Headless browser tests with WebGL are possible. Use new headless mode with SwiftShader. See [HANDOFF-TESTS.md §3.2](HANDOFF-TESTS.md).
- The flights table has no clock world column. All clock worlds share the same flights. The last seed run wins.
- `canIntercept(target, nowMs)` cannot see swaps. The caller checks `flight_swaps`.
- `planReturnFlight` starts at the end of the parent path. For a lost or caught parent, the caller sets `fromKm`.
- `HAWK_LOSS` is 0.04. TECH §7 gives the measured loss rates. Run the rig check after each change to the parameters.
- The tracker applies the clock row of the payload only for the `main` world.
- The auth email domain stays `pigeonpost.test` after the rebrand. All live accounts sign in with it.
