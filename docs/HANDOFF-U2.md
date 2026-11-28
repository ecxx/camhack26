# PigeonPost: Handoff to U2 (2026-11-28)

This document tells the U2 developer (or the U2 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`.

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work. Make new branches from `main`.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 329 tests pass |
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

## 3. Open U2 work

`docs/TRACKER.md` lists the open U2 tasks: 16 (swaps), 17 (jet lag in the flows), 18 (breadcrumbs), 19 (eggs), 12 (polish) and the removal of the two fallback files.

Do not start the tasks that change the send, unsend or receipt code (16, 17 and the fallback files) until the browser test run is complete. A change to that code during the test run makes the test results unclear.

## 4. Known points
- The flights table has no clock world column. All clock worlds share the same flights.
- `canIntercept` checks the time only. It cannot see swaps. The caller checks `flight_swaps`.
- The client hides a message body until its flight arrives. RLS does not do this, because the clock is virtual.
