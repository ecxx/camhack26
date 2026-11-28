# PigeonPost: Handoff to U1 (2026-11-28)

This document tells the U1 developer (or the U1 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`. The U2 side has its own document: [HANDOFF-U2.md](HANDOFF-U2.md).

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work. All checks pass on `b00d0fb`: typecheck, lint, build, 329 unit tests, the seed dry run and the rig check. `npm run e2e` had 22 live checks at the last run.

### 1.1 What U1 owns and where it is
| Area | Files | Status |
|---|---|---|
| Engine | `src/engine/*` | Done: timeline, wind, events, catch, feed, smudge, swap, jet lag, desync. No stub is left. |
| Planners | `src/api/plan.ts` (the contract calls it) | `planFlight`, `planReturnFlight`, `planInterceptFlight`, `planWildFlight`, `canIntercept`, `derivePigeonStatus` |
| Tracker | `src/api/tracker.ts`, `src/tracker/*`, `src/pages/Tracker.tsx` | Done. The browser test is in progress. |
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
3. Contract changes must be additive. Change `docs/INTERFACE.md` in the same pull request. If a name changes, tell U2.
4. Keep the engine pure. Use separate RNG streams (`makeRng(seed, '<stream>')`). Never add a draw to the `events` stream, because it changes all of the rigged seeds.
5. Update `docs/TRACKER.md` when the status of a task changes.

## 3. Next work: demo preparation

The user does the Vercel deploy (S15 and S16) in the dashboards. The tracker QR code and the phone test (D6) need the public URL.

| Task | What to do |
|---|---|
| 12c, D7 | Rehearse the demo script in the `rehearsal` world. Run the interception at 600× or slower. The rig gives a launch window of 12 to 53 virtual minutes after the target departs. |
| D1, D3 | The night before the demo, re-record the fixtures and run the rig. Seed the `main` world: `npm run seed -- --world main --yes-main`. Then send the pre-sent messages at 1×. |
| D4 | Make a local `supabase start` stack with the seed data. This needs Docker (S17). |
| D5 | Record a 60-second screen capture. |
| D6 | Test `/track/:id` on a phone (390 px). |
| D8 | Prepare a phone hotspot as a backup network. |

## 4. Known points
- Headless browser tests with WebGL are possible. Use new headless mode with SwiftShader. See [HANDOFF-TESTS.md §3.2](HANDOFF-TESTS.md).
- The flights table has no clock world column. All clock worlds share the same flights. The last seed run wins.
- `canIntercept(target, nowMs)` cannot see swaps. The caller checks `flight_swaps`.
- `planReturnFlight` starts at the end of the parent path. For a lost or caught parent, the caller sets `fromKm`.
- `HAWK_LOSS` is 0.04. TECH §7 gives the measured loss rates. Run the rig check after each change to the parameters.
- The tracker applies the clock row of the payload only for the `main` world.
