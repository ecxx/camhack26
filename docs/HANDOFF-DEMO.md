# CrossedWings: Handoff for the branch `u1/demo-forced-events` (2026-11-29)

This document gives the state of the branch `u1/demo-forced-events` and the next work. The branch adds the director controls for a live demo. It follows the language rules in `CLAUDE.md`.

For the demo script and the procedures, see [DEMO.md](DEMO.md). The task is D9 in [TRACKER.md](TRACKER.md).

## 1. Why the branch exists

The demo runs many times during the event. The team cannot control when a run starts. Thus each beat must occur live, on demand, with no seed before a run. The timed beats of the seed occur only one time after a seed.

The branch gives the presenter controls that make the important beats certain. The flights stay normal engine results.

## 2. State of the branch

The branch is pushed. It is not merged into `main`.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | Pass |
| `npm test` | 55 files, 535 tests pass |
| `npm run build` | Pass (only the old chunk-size warnings) |
| Live test of "Flew into Max" and "Marriage" (first build) | Pass, 2026-11-29, world `rehearsal`, accounts `agam` and `andrew` |
| Live test of the second build | **Not done** (see §5) |

The commits:
1. The first build: "Flew into Max" and "Marriage".
2. The demo docs move into `docs/DEMO.md`.
3. `docs/DEMO.md` for the live runs.
4. The second build: "Hawk loss", "Next unsend always catches", "Bring all pigeons home", the ETA fix and the script card. This handoff is in the same commit.

## 3. What the branch adds

All of the controls are on `/secrets/director`. The player screens show nothing new.

| Control | Key in `localStorage` | What it does |
|---|---|---|
| "Force the next send" | `cw.forceEvent` (`max`, `married` or `lost`) | The options are "None", "Flew into Max", "Marriage" and "Hawk loss". The next send of this browser gets the event early in its first delivery. |
| "Next unsend always catches" | `cw.forceCatch` (`1`) | The first chaser of the next unsend catches its target. |
| "Bring all pigeons home" | – | A button. It moves the shared clock forward until all pigeons are at home and the eggs hatched. Then the speed is 1×. |
| Script card | – | A short version of the script in [DEMO.md §1](DEMO.md). |

The control also shows the last result of each key (`cw.forceEvent.last` and `cw.forceCatch.last`). Examples: "Last send (Max): done (82 tries, 1 ms)." and "Last send (Marriage): not found, still armed."

### 3.1 How a forced send works
1. The app reads `cw.forceEvent` when it plans the deliveries (`planAndInsertDeliveries` in `src/api/messages.ts`).
2. The app fetches the weather one time, for the direct path.
3. `huntForcedFlight` in `src/api/plan.ts` builds candidate flights with new flight ids. The id is also the RNG seed.
4. The hunt stops at the first good flight, after 1.5 s (`FORCE_BUDGET_MS`), or after 100 000 tries (`FORCE_MAX_TRIES`). It yields to the page every 25 ms.
5. The app inserts the flight. Then it removes the key.

These rules apply:
- Only the first recipient of a send gets the event. The other recipients get a normal plan.
- A scenic candidate never wins. Thus the stored flight is the same flight that `planFlightImpl` builds for that id.
- Max must start in the first 20% of the flight time, and the flight must arrive.
- A marriage or a hawk loss stops the hunt when the flight ends in the first 30%. Else the hunt keeps the earliest one. A result up to 60% is "done". A result after 60% is "late".
- The marriage limit compares the end time with the same id without marriage. The hawk limit uses the part of the distance before the loss, because the hawk roll is in the main RNG stream.
- If the hunt finds nothing, the loft cannot marry, the hunt fails or the insert fails, the send is normal. The key stays armed.

### 3.2 How "Next unsend always catches" works
1. `unsendMessage` in `src/api/unsend.ts` reads `cw.forceCatch`.
2. The app fetches the weather one time, for the path of the target.
3. `huntCatchFlight` tries chaser ids until `solveCatch` gives a catch at least 10 virtual minutes after the launch (`FORCE_CATCH_MIN_MS`). Else it keeps the catch with the longest race.
4. The normal plan and the hunt use the same function, `buildInterceptFlight`.
5. If no chaser can catch the target, the unsend is normal. The key stays armed.

Only the first target of an unsend gets the forced catch. The Unsend sheet did not change.

### 3.3 How "Bring all pigeons home" works
- `src/api/bringHome.ts` computes the target time. `src/components/secrets/BringHome.tsx` shows the button.
- The target is the latest of these times, plus 2 minutes:
  - the arrival of each pigeon in the flights that the director can read (her pigeons and the pigeons of her conversations);
  - the return of each delivery that has no return yet (planned with the inputs of `ensureReturnFlight`, but not written);
  - the hatch of each egg of the director, and of each egg that the app will lay (a marriage egg, or each 5th delivery);
  - the arrival of each wild pigeon that flies to the director.
- The status comes from `pigeonStatuses` and `returnTiming` in `src/api/pigeons.ts`.
- `warpClockTo` in `src/clock/sync.ts` moves the clock. There is no jump RPC, so it uses `set_clock` only:
  1. It sets a high speed (the jump divided by 4 s, maximum 100 000×).
  2. It sets 1× just before the clock reaches the target.
  3. It does up to 3 slower passes if it stopped early.
- It never moves the clock back, and it always ends at 1×. In the `main` world, it asks for a confirmation first.

### 3.4 Other changes
- **ETA during a stall at the start:** `computeEta` in `src/tracker/milestones.ts` now uses the speed of the next flying segment when no earlier flying segment exists. Before the fix, the tracker showed "EST. ARRIVAL —" during an early Max stall.
- **Script card:** `src/components/secrets/DemoScript.tsx` has the live script, a "Before the run" box and a "Between runs" line.

### 3.5 Measured results (offline, Node, recorded weather, 100 hunts each)

| Route | Event | Result | Maximum time |
|---|---|---|---|
| London → Oxford | Marriage | 100 of 100 in the first 30% | 353 ms |
| London → Oxford | Hawk loss (fussy pigeon) | 100 of 100 in the first 30% | 435 ms |
| London → Oxford | Max | 100 of 100 | 12 ms |
| Cambridge → Edinburgh | Marriage | 100 of 100 in the first 30% | 193 ms |
| Cambridge → Edinburgh | Hawk loss (fussy pigeon) | 100 of 100 in the first 30% | 330 ms |
| Cambridge → Edinburgh | Max | 100 of 100 | 10 ms |

The forced catch, Cambridge → Edinburgh: with a lead of 5, 30 or 60 minutes, the app found a catch in 100 of 100 runs. On London → Oxford with a lead of 60 minutes, no catch was possible in 78 of 100 runs.

## 4. Known points
- Arm the controls in the same browser as the chat tab of `alice`. The keys belong to the browser, not to the user. Each send from that browser uses them.
- A forced send also applies to `retryDeliveries`, for the first missing recipient.
- A forced flight always takes the direct route, also for a show-off pigeon.
- Do not force an event on a drone flight. The drone gets no random events.
- The hunt sets the departure time before it starts. A hunt that uses all 1.5 s at 600× starts approximately 15 virtual minutes in the past. A hunt that finds a flight takes only milliseconds.
- On a short route, a catch is often not possible when the target has a lead of approximately 1 hour. The toggle then stays armed and shows the result.
- "Bring all pigeons home" needs an open player tab of each account. The sweepers of that tab make the returns, and they lay and hatch the eggs. An egg that the app lays after the jump can need a second press.
- "Bring all pigeons home" does not see a flight that the director cannot read, for example a flight of `adrian` to `agam`.
- The warp can go past the target by approximately 3% of the jump when the network is slow. Then the correction passes start.
- The live test of the first build left rows in the shared database: three "test: …" messages from `agam` to `andrew`. Sir Flaps of `agam` is married and retired, and "Sir Flaps Jr." is in the loft of `agam`. A seed removes them.

## 5. Next work
1. Do the live test of the second build. Use the `rehearsal` world and the background accounts (`agam` and `andrew`). Do not use the `main` world. See [HANDOFF-TESTS.md](HANDOFF-TESTS.md).
   - "Hawk loss": the flight is lost early, and the pigeon flies home slowly.
   - "Next unsend always catches": the race shows on the map, and the result is "Caught".
   - A failed hunt: the control stays armed and shows the result.
   - "Bring all pigeons home": the clock stops near the target at 1×, and all pigeons are at home.
   - The ETA during an early Max stall is not "—".
2. Rehearse two full runs with the "Between runs" procedure between them ([DEMO.md §5.3](DEMO.md)). Check the clock plan in [DEMO.md §1.3](DEMO.md). The times in it come from engine runs, not from a live run.
3. Tell U2 about the changes in `src/api/messages.ts` and `src/api/unsend.ts`. U2 owns these files.
4. Make a pull request to `main` after the live test passes. Then set D9 in [TRACKER.md](TRACKER.md) to ✅.
5. Optional: a live message cannot set `reply_to`, so the label *"replying to a message still in the air"* does not show in a live run. To get the label, the app can set `reply_to` to the latest message that the sender can see.
