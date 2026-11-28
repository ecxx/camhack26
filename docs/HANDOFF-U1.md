# PigeonPost: Handoff to U1 (2026-11-28)

This document tells the U1 developer (or the U1 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`. The U2 side has its own document: [HANDOFF-U2.md](HANDOFF-U2.md).

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work. All checks pass: typecheck, lint, build, 268 unit tests, the seed dry run and `npm run e2e` (22 live checks). [HANDOFF-U2.md §1](HANDOFF-U2.md) gives the details and the state of the live database.

### 1.1 What U1 owns and where it is
| Area | Files | Status |
|---|---|---|
| Engine | `src/engine/*` | Done: timeline, wind, events, catch, feed, smudge. Stubs: `swap.ts`, `jetlag.ts`. |
| Planners | `src/api/plan.ts` (the contract calls it) | `planFlight`, `planReturnFlight`, `planInterceptFlight`, `canIntercept`, `derivePigeonStatus` |
| Tracker | `src/api/tracker.ts`, `src/tracker/*`, `src/pages/Tracker.tsx` | Done. Not tested in a browser with a real flight. |
| Map and director | `src/map/*`, `src/pages/Director.tsx` | Done. Live and demo data. Not tested in a browser with WebGL and live data. |
| Clock | `src/clock/*` | Done. `?world=<id>` selects the clock world. |
| Weather | `src/api/openMeteo.ts`, `openMeteoParse.ts`, `fixtures/open-meteo/*` | Done. Real fixtures for 4 routes and 1 rainy day. |
| Scripts | `scripts/seed.ts`, `rig-seeds.ts`, `record-fixtures.ts`, `e2e-live.ts`, `scripts/lib/*` | Done for the current features. |

### 1.2 Important commands
| Command | When |
|---|---|
| `npx tsx scripts/rig-seeds.ts --check` | After each change to the engine or to the fixtures. If it says "stale", run `npx tsx scripts/rig-seeds.ts`. |
| `npm run seed -- --dry-run` | After each change to the engine, the scenario or the contract. |
| `npm run e2e` | After each change to `src/api`. It needs one demo account with 2 `home` pigeons. |

## 2. Rules for the next phase

1. **Do not change the UI.** Another Claude is redesigning the UI now. Do not edit `src/pages/**`, `src/components/**` or `src/app/**` until the redesign is on `main`. U1 can edit `src/map/**` and `src/tracker/**` for logic only.
2. Work on a branch (`u1/...`). Merge to `main` often, in small pull requests.
3. Contract changes must be additive. Change `docs/INTERFACE.md` in the same pull request. U2 writes code against the names in section 3. If a name changes, tell U2.
4. Keep the engine pure. Use separate RNG streams (`makeRng(seed, '<stream>')`). Never add a draw to the `events` stream, because it changes all of the rigged seeds.
5. Update `docs/TRACKER.md` when the status of a task changes.

## 3. U1 work

Do the tasks in this order. Items 1 to 3 unblock U2, so do them first.

### 3.1 Scroll swaps (task 16)
Spec: TECH §8.9.
1. In `src/engine/swap.ts`, write `closestApproach(a, b)`:
   - Pre-filter by bounding box and by the overlap of the two time windows.
   - Step both flights with `positionAt` every 30 virtual seconds. Use the effective end of each flight.
   - Return the time and the distance of the closest approach.
2. Write `detectSwap(a, b, seed)`. A swap happens if the closest approach is less than 3 km and `makeRng(seed, 'swap')` gives less than 0.15. Skip the swap if:
   - either flight ends (lost or intercepted) before `at`;
   - either flight has an interceptor.
3. Add to the contract (and to `docs/INTERFACE.md`):
   - `planSwap(newFlight, others, children)`: pure. It returns a `flight_swaps` row (`flight_a < flight_b`, `at`, `near_label`) or `null`. `others` are the flights in the air in the same conversation, of kind `delivery` or `intercept`.
   - `carriedMessageId(rec, swap, otherRec)`: `swap && swap.at < flight.arrivesAt ? other.messageId : own messageId`.
4. RLS: `can_swap_flights` (`0002_rls.sql`) allows the insert only if the two flights are in the same conversation and the user created one of them. This matches the send flow of U2.
5. Show the swap on the map (an icon at `at`) and on the tracker (already done there).
6. Add a swap seed to `rig-seeds.ts` (D2) and a swapped pair to the seed scenario.

### 3.2 Jet lag (task 17)
Spec: TECH §8.10.
1. In `src/engine/jetlag.ts`, write `offsetHoursBetween(tzA, tzB, atMs)` with `Intl.DateTimeFormat` (this handles DST). Write `jetlagUntil(arrivesAt, hoursCrossed)`: `arrivesAt + 2 h × hoursCrossed` if `hoursCrossed >= 2`, else 0.
2. Add to the contract `isPigeonJetLagged(pigeonId, recs, tzByUser, departsAt)`. It looks at the last delivery of the pigeon (from `meta.fromUser` to `meta.toUser`).
3. Add the optional `jetLagged?` to `PlanReturnInput` and `PlanInterceptInput`, and pass it to `buildFlight`.
4. The seed scenario already has a jet-lagged return from New York. Check that it still matches.

### 3.3 Wild flights and eggs (support for tasks 18 and 19)
Spec: TECH §8.6.
1. Add to the contract `planWildFlight({ id, ownerHome, departsAt })`. Kind `wild`, `pigeonId` `null`. The start is a random point 20 to 80 km from the loft (`makeRng(id, 'wild')`). Use the normal engine, with events. For a `wild` flight, RLS needs `created_by = auth.uid()`, `to_user = auth.uid()` and `from_user` null. U2 sets the meta.
2. Add `wildPersonality(lureId)` and `hatchPersonality(eggId, parentPersonality)`. They are pure. An egg gets the personality of the parent with a probability of 80%.
3. Order of the inserts (tell U2): the `wild` flight first, then the `lures` row. `lures_insert` checks that the flight exists and that `to_user = auth.uid()`.
4. Add a wild pigeon on its way and an egg that is about to hatch to the seed scenario. Then remove them from the "not seeded" list in `seed.ts`. The seed reset already stops if eggs or lures exist. Extend the reset so that it deletes the eggs and lures of the demo accounts first.

### 3.4 Scenic routes (task 20)
Spec: TECH §4. `buildFlight` makes one scenic detour now. Change it to 1 to 3 waypoints, each offset perpendicular by up to 25% of the distance, with a quadratic Bézier through each point. Use only the `scenic` stream. Keep the stored path to 150 points or fewer. Then run the rig check, because scenic paths change the rigged flights.

### 3.5 Weather fallback
`planFlight` uses the `cambridge-edinburgh` fixture for all routes when the weather call fails. Use the recorded fixture with the nearest route (compare the origin and the destination). This is in `src/api/plan.ts` (`weatherForPath`).

### 3.6 Demo preparation (U1 owns most of it)
| Task | What to do |
|---|---|
| D2 | Add the swap seed (section 3.1). |
| D3 | The night before the demo, re-record the fixtures, run the rig, then seed the `main` world: `npm run seed -- --world main --yes-main`. |
| D4 | Make a local `supabase start` stack with the seed data. This needs Docker (S17). |
| D5 | Record a 60-second screen capture. |
| D6 | Test `/track/:id` on a phone (390 px). |
| 12c | Rehearse in the `rehearsal` world. Run the interception at 600× or slower. The rig gives a launch window of 12 to 53 virtual minutes after the target departs. |

## 4. Known points
- The browser checks were headless. Headless Chromium has no WebGL, so nobody saw the map with live data yet. Do this first in a real browser: sign in as `cam` on `/director`, select Live, then open a `/track/<flight id>` link.
- The flights table has no clock world column. All clock worlds share the same flights. The last seed run wins.
- `canIntercept(target, nowMs)` cannot see swaps. The caller checks `flight_swaps`.
- `planReturnFlight` starts at the end of the parent path. For a lost or caught parent, the caller sets `fromKm`.
- `HAWK_LOSS` is 0.04. TECH §7 gives the measured loss rates. The parameters can change later. Run the rig check after each change.
- The tracker applies the clock row of the payload only for the `main` world.
