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

## 3. Done: breadcrumbs and eggs (tasks 18 and 19)

The branch `u2/breadcrumbs-eggs` contains tasks 18 and 19. Merge it to `main` after a review. The rules are in INTERFACE §11.1.1.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 348 tests pass (22 new tests for lures and eggs) |
| `npm run e2e` (live database) | 27 checks pass (5 new checks for lures and eggs) |
| Headless browser, `cam`, world `rehearsal` | Scatter, wild flight hidden on `/sky`, landing and wild pigeon pass. Chicks pass. |

### 3.1 What is new
| Item | Where |
|---|---|
| `LureRow`, `EggRow`, `EGG_MILESTONE_DELIVERIES`, `EGG_HATCH_MS` | `src/api/contract.ts` |
| `scatterBreadcrumbs`, `useLures`, `useLureSweeper`, `lureState`, `wildPigeonName` | `src/api/lures.ts` |
| `useEggs`, `useEggSweeper`, `deliveryCounts`, `eggsToLay`, `chickName` | `src/api/eggs.ts` |
| `LureCard` and `EggCard` | `src/components/loft/` |
| The two sweepers, with their toasts | `src/ui/Shell.tsx` |
| The scatter button, the lure cards and the egg cards | `src/pages/Pigeons.tsx` (`/loft`) |
| The copy `lureLostLine`, `lureLostToast` and `wildArrivedToast` | `src/copy/templates.ts` |

### 3.2 Decisions
- The sweeper lays an egg for the latest milestone only. A pigeon with 12 deliveries and no egg gets one egg (milestone 2), not two eggs.
- A wild pigeon and a chick fly at 80 km/h, the same as the seed pigeons.
- The delivery count on a pigeon card now uses `deliveryCounts`. A delivery that an interceptor caught does not count.
- `npm run e2e -- --scatter` also scatters breadcrumbs as `cam`. It spends 10 seeds, and a wild pigeon lands later. The default run writes no lure, egg or pigeon row.

### 3.3 Open points
- Nobody saw the toasts "<name> followed the crumbs", "No pigeon came" and "The egg hatched" in the browser. Another session changed the `rehearsal` clock during the test run. Test these toasts again.
- The test did not see the scatter button when the balance is less than 10.
- A lure that another tab inserts shows when its wild flight arrives by Realtime. The `lures` table has no channel in the client.

## 4. Other open U2 work

`docs/TRACKER.md` lists the other open U2 tasks: 16 (swaps), 17 (jet lag in the flows), 12 (polish) and the removal of the two fallback files.

Do not start the tasks that change the send, unsend or receipt code (16, 17 and the fallback files) until the browser test run is complete. A change to that code during the test run makes the test results unclear.

## 5. Known points
- The flights table has no clock world column. All clock worlds share the same flights.
- `canIntercept` checks the time only. It cannot see swaps. The caller checks `flight_swaps`.
- The client hides a message body until its flight arrives. RLS does not do this, because the clock is virtual.
