# CrossedWings: Browser test results (2026-11-28)

This document gives the results of the browser tests in [HANDOFF-TESTS.md](HANDOFF-TESTS.md). The tests ran on `b00d0fb` against the live database, in the `rehearsal` clock world.

## 1. Summary

| Test | Result | Bugs | Screenshot |
|---|---|---|---|
| T1 Director view | Pass | B1, B2, B3 | `t1-live-selected.png`, `t1-demo-1.png` |
| T2 Tracker page | Pass | M1 | `t2-tracker-390.png`, `t2-tracker-390-map.png` |
| T3 Send a 1:1 message | Pass | B6 | `t3-a-after-send.png`, `t4c-b-chat.png` |
| T4 Read receipt | Pass | B4, B5 | `t4c-a-state-2.png`, `t4c-a-seen.png` |
| T5 Stale typing indicator | Pass | – | `t5-a-indicator.png` |
| T6 Group chat order | Pass | – | `t6-edi-2.png`, `t6-bri-2.png` |
| T7 Unsend race | Pass (outcome "Caught" only) | O1 | `t7-a-sky-race.png`, `t7-b-end.png` |
| T8 Shared clock | Pass | – | `t8-b-600.png`, `t8-b-reset.png` |
| T9 Rain damage | Pass (part) | – | `t9-lake-edi.png`, `t9-lake-cam.png` |

No `pageerror` occurred in any test. The screenshots are in the session scratchpad. They are not in the repo.

The fixes for B1 to B7, M1 and O5 are on `main`. Sections 4 and 5a give the checks of the fixes.

## 2. Results of each test

### T1. Director view
- The map renders in the "Live flights" mode and in the "Demo flights" mode. It shows the routes, the pigeons and the event labels.
- A selection in the list selects the same flight on the map. A selection on the map selects the same row in the list.
- At `3600×` (local preview), `demo-target` and its chaser show on the map. The "Caught!" label shows.
- The `404` resource is `/favicon.ico` (B3).
- The blank label near Newcastle is the name label of a pigeon (B1).

### T2. Tracker page
- `/track/<flight id>` works with no sign-in in a 390 × 844 viewport.
- The page shows the milestones, the progress bar, the ETA "(unless hawks)", the map and the QR code.
- No element goes past the right edge at 390 px.
- The page polls every 7 s. The progress changed in 15 s.
- The end states are correct: "Delivered!", "Lost on the way" and "Intercepted. Sorry about that".

### T3. Send a 1:1 message
- The compose ETA increases with the length of the body. A body of 2 characters gave 10h 26m. A body of 250 characters gave 17h 38m.
- The compose box stops at 280 characters.
- The picker disables a busy pigeon. After the send, the pigeon is "On the way" on `/loft`.
- The flight shows on `/sky` and on the director map.
- The message arrived for `cam` only after the flight landed.

### T4. Read receipt
- When `cam` opened the chat, a return flight started.
- `edi` saw "no news yet" while the return flight was in the air. `edi` saw "Seen" only after the return flight landed.
- The pigeon was `home` again after the return flight.
- The optional test for the wait timeout was not done.

### T5. Stale typing indicator
- `cam` typed and did not send. The app sent one typing ping.
- `edi` saw no indicator at once. After the ping arrived, `edi` saw "cam was typing… (5h 56m ago)".
- The indicator stayed for approximately 8 s.

### T6. Group chat order
- Each member got a separate flight for each message.
- `edi` got the messages in the order 1, 2, 3. `bri` got them in the order 2, 1, 3. These orders agree with the arrival times.
- `bri` read the messages after the wait timeout. Thus `cam` saw "delivered" for `bri`, not "Seen". This is the correct result.

### T7. Unsend race
- The Unsend sheet opened, and the chaser flight showed on `/sky` and on the director map.
- The chaser caught the target. `cam` did not get the message. The bubble of `edi` shows "intercepted".
- After the flight landed, the app did not show "Unsend".
- These items were not tested: the outcome "Not caught", the message "please ignore my last message", and the last 60 s before the arrival.

### T8. Shared clock
- The clock of `edi` followed the `600×` speed of `cam` in approximately 1 s, with no page reload.
- The clock of `edi` followed `Reset` in approximately 1 s.

### T9. Rain damage
- The recipient sees a smudged body. The sender sees "arrived a bit soggy".
- The return flights were already in the past. Thus the test did not show that "soggy" is hidden before the return pigeon lands.
- The UI text is a drop icon and "arrived a bit soggy". The text in HANDOFF-TESTS.md is different. This is not a bug.

## 3. Bugs

### B1. The pigeon labels on the director map are blank
- **Steps:** Open `/secrets/director?world=rehearsal`. Select "Live flights". Zoom in on a pigeon.
- **Expected:** The label shows the name of the pigeon in dark text.
- **Actual:** The label is a blank white shape. The label has no text colour. Thus it uses the light text colour of the director page.
- **Console errors:** None.
- **Task:** 3 and 9 (the map).
- **Fix:** `text-ink` on the label in `src/map/BirdPin.tsx`.

### B2. The flight panel on the director map is blank
- **Steps:** On the director page, select a flight.
- **Expected:** The panel at the bottom left shows the events of the flight.
- **Actual:** The panel is a blank cream box. The cause is the same as B1.
- **Console errors:** None.
- **Task:** 3.
- **Fix:** `text-ink` on the panel in `src/map/MultiFlightMap.tsx`.

### B3. `/favicon.ico` gives a 404 on all pages
- **Steps:** Open any page. Look at the console.
- **Expected:** No errors.
- **Actual:** `Failed to load resource: the server responded with a status of 404 (Not Found)`.
- **Task:** 12.
- **Fix:** `public/favicon.svg` and a `<link rel="icon">` in `index.html`.

### B4. A chat open gives a 409 on `flight_reads`
- **Steps:** Sign in as `edi`. Open a chat that has messages that `edi` read before.
- **Expected:** No errors.
- **Actual:** `POST /rest/v1/flight_reads` gives `409` for each message that has a read row. The function `markRead` used the duplicate error to find the row.
- **Task:** 7.
- **Fix:** `markRead` in `src/api/receipts.ts` reads the row first. It inserts a row only if no row exists.

### B5. A return flight insert gives a 409 on `flights`
- **Steps:** Send a message. Make the flight land. Open the chat as the recipient.
- **Expected:** No errors.
- **Actual:** `POST /rest/v1/flights` gives `409`. Two callers in the same tab try to make the same return flight.
- **Task:** 7.
- **Fix:** On the branch. See the note of the fix.

### B6. The ETA in the chat bubble is too short
- **Steps:** Send a message with a hungry pigeon into a headwind. Compare the ETA in the bubble with the compose ETA.
- **Expected:** The bubble ETA agrees with the planned arrival.
- **Actual:** The bubble showed "~5h 52m". The compose ETA was 10h 26m. The flight took 13h 20m. The bubble uses the base speed only (`src/pages/Conversation.tsx`).
- **Task:** 10.
- **Fix:** On the branch. See the note of the fix.

### M1. The tracker map panel covers the map at 390 px
- **Steps:** Open a tracker page at 390 px. Select "Where is it now?".
- **Expected:** The map shows the pigeon.
- **Actual:** The flight panel covers most of the map.
- **Task:** 14.
- **Fix:** `hideFlightPanel` on the map in `src/tracker/TrackerView.tsx`.

## 4. Check of the fixes

A short browser test checked the fixes (2026-11-28).

| Bug | Result | Evidence |
|---|---|---|
| B1 | Pass | The labels show dark text, for example "Gordon · cam → edi". |
| B2 | Pass | The panel shows the events of the flight. |
| B3 | Pass | `/favicon.svg` gives 200. No `404` occurred. |
| B4 | Pass | A chat open gave no `409`. |
| B5 | Pass | The recipient opened the chat after the flight landed. The return flight started, and no `409` occurred. |
| B6 | Pass | The bubble showed "ETA ~2d 8h". The tracker showed "About 2d 8h to go". |
| M1 | Pass | At 390 px, the map shows the pigeon, and no panel covers it. |

No console errors and no responses with a status of 400 or more occurred. The test sent `test: verify eta` from `nyc` to `bri`.

These items were not checked again: the "Seen" receipt after the return flight, unsend, group chat, rain and the typing indicator.

## 5. Second test of the unsend race and of hunger

A second browser test checked O1, O3 and the outcome "Not caught" (2026-11-28). It did not use the fixes for these items, because no fixes were necessary for O1 and O3.

| Item | Result | Evidence |
|---|---|---|
| Race with a lead | Pass | The target flew 42 virtual minutes before the unsend. The gap was 34 km. The gap closed on `/sky`, and the chaser caught the target after 94 virtual minutes. |
| Outcome "Not caught" | Pass | The unsend was at 73% of the route, with a gap of 375 km. The target landed first. `cam` got the message and then "please ignore my last message". `edi` saw the same order. |
| Hunger | Pass | The labels agree with `fed_at`. A feed costs 2 seeds, and the label changed to "well fed". |

### B7. The Unsend sheet says "can catch up" when the chaser cannot catch up
- **Steps:** Send a message. Let the flight do approximately 80% of the route. Select "Unsend".
- **Expected:** The sheet shows that the chaser cannot catch up, or it blocks the chase.
- **Actual:** The sheet showed "375 km ahead" and "can catch up". The target had 1h 11m left. The chaser needed approximately 3h 45m to close the gap.
- **Console errors:** None.
- **Cause:** The chip compares the speeds only. It does not use the gap or the remaining distance (`src/components/letters/UnsendSheet.tsx:140`).
- **Task:** 9.
- **Fix:** `chaseOutlook` in `src/components/letters/helpers.ts`. The chip uses the gap, the remaining distance and the average speed of the target. It shows "can catch up", "too far ahead" or "only if it stops". The sheet does not block the chase.

### B5 (again). One `409` on `flights`
- The second test logged one `409` on `POST /rest/v1/flights` for `edi`. The clock ran at `600×` while `/chat` was open. The cause is not known. The fix for B5 removes the duplicate insert in one tab only. The `409` can come from a different action, for example the return flight of an interceptor.
- Fix: `ensureReturnFlight` reads the children of the parent flight again before the insert. This decreases the risk of a race between the sender and the recipient.

### O5 fix
- `trackFirstSeen` in `src/api/derive.ts` ignores a ping that arrived more than 5 virtual minutes before the page load. At a fast clock, the window is 8 real seconds at the clock speed.

## 5a. Check of the second fixes

A short browser test checked the second fixes (2026-11-28).

| Item | Result | Evidence |
|---|---|---|
| B7, early unsend | Pass | The target was 22 km ahead. The chip showed "can catch up". |
| B7, late unsend | Pass | The target was 308 km ahead, with 3h 05m to the arrival. The chip showed "too far ahead". |
| O5, chat open | Pass | `cam` opened the chat and loaded it again. No old typing indicator showed. |
| O5, live ping | Pass | The indicator showed "edi was typing… (5h 54m ago)" for approximately 8 s. |
| `409` on `flights` | Not known | One `409` occurred in one run, probably during a send. Three later runs gave no `409`. The cause is not known. |

The test sent `test: chip check`, `test: chip check 2` and `test: chip check 3` from `edi` to `cam`. The `rehearsal` clock is at 2026-12-11, at `1×`.

These items were not checked: the chip "only if it stops", the chip for a target that stopped, and a chase after the fix.

## 6. Observations

- **O1. The unsend race ended at once.** The target pigeon stopped at 0 km in Edinburgh. Thus the chaser caught it at the start, and the map showed no race. This is the correct result for an unsend at once. With a lead of 42 virtual minutes, the race shows on the map (section 5). For the demo, let the target fly before the unsend.
- **O2. `Reset` moves the virtual time back to the real time.** After `Reset`, the test flights were in the future or in the air again, and the pigeons were busy. Select `1×` between the tests. Select `Reset` only at the end of all tests.
- **O3. Most pigeons were "starving".** The labels are correct. The seed sets `fed_at` to one hour before the real time of the seed (`scripts/lib/scenario.ts:185`). A pigeon is "starving" 34 hours or more after it was fed. A starving pigeon is 25% slower. For the demo, run the seed less than 12 hours before the demo, and keep the demo clock near the real time.
- **O5. An old typing indicator showed again.** In the chat of `cam`, the text "edi was typing… (22h 42m ago)" showed. Nobody checked the cause.
- **O6. The `rehearsal` clock is approximately 11 virtual days ahead** (2026-12-09, at `1×`).
- **O4. The test rows stay in the database.** The flights table has no clock world column. The test messages also show in the `main` world. All of their bodies start with `test:`.

## 7. Messages that the tests sent

`test: chip check`, `test: chip check 2`, `test: chip check 3`, `test: race with a lead`, `test: not caught please ignore`, `test: verify eta`, `test: hello cam`, `test: second hello cam`, `test: third hello cam`, `test: group 1`, `test: group 2`, `test: group 3`, `test: please do not read this` and `test: too late to unsend`. The group chat has the name `test: group order`.

## 8. Tests of task 1a and task 16 (2026-11-28)

The tests ran in the `rehearsal` world. The screenshots are in `/tmp/claude-1000/-home-alice-git-camhack26/c9d60ce9-72b5-4520-99ca-235a22a84644/scratchpad/bt/`. The step S20 (Confirm email off) was done before the tests.

| Test | Result | Bugs | Screenshot |
|---|---|---|---|
| A0. `npm run e2e -- --signup` | Pass (34 checks, 0 fail) | – | – |
| A1. The sign-up page has a password field and the hint "At least 6 characters." | Pass | – | `a1-onboarding.png` |
| A2. A username with a space is refused (the "Next" button is disabled) | Pass | – | `a2-space.png` |
| A3. Sign-up with a new username and a Cambridge home lands in the app with 2 starter pigeons | Pass | – | `a6-loft.png` |
| A4. The log out dialog has no "no password" warning | Pass | – | `a7-logout-dialog.png` |
| A5. Sign in again with the form, same context | Pass | – | `a8-resignin.png` |
| A6. Sign in with the same username and password in a fresh context | Pass | – | `a9-ctx2.png` |
| A7. Sign-up with the name `edi` shows "That name is taken." | Pass | – | `a10-taken.png` |
| A8. A wrong password shows "Coo? No loft answers to that name and password." | Pass | – | `a11-wrongpw.png` |
| B1. `bri` and `edi` sign in; the chat of the pair opens | Pass | – | `b-bri-chat.png`, `b-edi-chat.png` |
| B2. The received scroll shows the carried body and the swap label | Pass | – | `b-bri-chat.png`, `b-edi-chat.png` |
| B3. A 1:1 crossing: the own message shows one time as sent and one time as received | Pass | – | `b-bri-chat.png`, `b-edi-chat.png` |
| B4. The word "Liverpool" is not in the chat | Pass | – | `b-bri-chat.png`, `b-edi-chat.png` |
| B5. No Unsend button in the chat of the swapped flights | Pass | – | `b-bri-chat.png`, `b-edi-chat.png` |
| B6. The sender receipt is "delivered" | Pass | – | `b-bri-chat.png` |
| B7. The home map shows the swap icon | Blocked | – | `b-bri-home.png` |
| B8. No console error or page error in the `bri` and `edi` contexts | Pass | – | – |

### Notes for test A

- The test made the accounts `bt<6 digits>` (three accounts) and `e2e<random>` (the e2e run). They stay in the database.
- Each sign-up gave 2 starter pigeons that were at home.
- The only console errors were one `422` (sign-up with the taken name) and one `400` (the wrong password). Both are correct results.

### Notes for test B

- The seeded flights had already landed. The `rehearsal` clock is at 2026-12-11. The swap happened on 28 Nov. The test did not change the clock.
- Both users see the swapped scroll as a received message with the swap label and the swap card "Your own message came back." Each user also sees the own sent message. This is correct for a 1:1 crossing.
- The headless browser has no emoji font. The emoji in the swap label shows as an empty box. This is not a bug in the app.
- Both chats show "arrived a bit soggy" and a smudged body on the received scroll. This is rain damage (task 15) on the seeded flights. It is not a swap bug.
- B7 is blocked. The `/sky` map shows only the flights that are in the air. The seeded swap flights landed, so the map shows no flight and no swap icon (`b-bri-home.png`). A test of the icon needs a swap that is in the air. The unit tests of `swapPoint` do not replace this test.

## 9. Test of the swap icon on the map (task 16, 2026-11-28)

The test ran in the `rehearsal` world at 1×, at about 20:57 to 21:05 GMT. The screenshots are in `/private/tmp/claude-501/-Users-ecxx-Desktop-camhack/c0e8752b-f017-496c-9e36-e9cf6d61115a/scratchpad/swap-check/`. The test did not change the clock.

Setup: `npm run seed -- --swap-now` inserted one new swapped pair (`bri` and `edi`) at the virtual now of the world. The swap was 5 virtual minutes before the insert. Flight A (`bri` to `edi`) is `485f55c2-…`. Flight B (`edi` to `bri`) is `08cfded5-…`. The script did not delete data.

| Test | Result | Bugs | Screenshot |
|---|---|---|---|
| C1. `bri`: `/sky` has the swap marker ("Scrolls swapped") at the swap point | Pass | – | `bri-sky.png`, `bri-zoomed-crop.png` |
| C2. `bri`: the swap icon is visible as a separate icon (zoom 9.2) | Pass | – | `bri-zoomed-crop.png` |
| C3. `edi`: `/sky` has the swap marker at the same point | Pass | – | `edi-sky.png` |
| C4. `edi`: the swap icon is visible | Fail | M2 | `edi-zoomed-crop.png` |
| C5. No console error or page error for `bri` and `edi` | Pass | – | – |

### Notes for test C

- The swap point is lng -2.925, lat 54.070, in Morecambe Bay near Heysham. The label is "Liverpool", because `fixtures/towns.json` has 32 towns only, and Liverpool is the nearest of them. This is correct for the current town list.
- At the default zoom, the pigeon pin of each user covered the swap icon. The pigeons were only about 10 virtual km past the swap point. A zoom in (3 levels) separated the icon from Wallace (`bri`).
- Irn (`edi`) stalled at a "Rivals" event on the swap point. Its pin covered the swap icon at all zoom levels.

### M2. A pigeon pin covers the swap icon

- **Problem:** a pigeon pin has `z-index: 1`. The swap marker has no z-index. When a pigeon is on the swap point (for example, a stall just after the swap), the pin covers the swap icon.
- **File:** `src/map/MultiFlightMap.tsx` (the swap markers).
- **Fix options:** give the swap marker a z-index above the pins that are not selected, or move the icon a small distance from the path.
- **Fix (2026-11-28):** the swap marker has `z-index: 5`. This is above the pins that are not selected (1) and below the selected pin (10). Branch `u1/swap-icon-z`.
- **Check:** the same headless script ran again for `bri` and `edi`. Each swap marker has `z-index: 5`, and no console error occurred. Irn had moved away from the swap point, so the test did not see the old overlap again.

## 10. Test of the upgrades (task 21, 2026-11-28)

The user did this test by hand in a browser. The user reported that the government drone works. The test did not use a headless script, and it has no screenshots.

| Check | Result | Evidence |
|---|---|---|
| U1. `npm run e2e -- --upgrades` (step 11, 7 checks) | Pass | The purchase, the second purchase (`23505`), the wrong owner (`42501`), the RLS read checks and the `seed_grants` insert check pass. The "too few seeds" check skips itself, because the balance of `edi` is enough for the drone. |
| U2. Buy the drone and send a message with it | Pass | `edi` bought the drone for Tunnock and sent messages with it. The user reported that the drone works. |
| U3. The ETA on `/sky` and on the tracker | Pass (after a fix) | The two pages gave different times for a drone flight. `/sky` used the base speed of the pigeon. The fix is on `main` (`3fa2b38`): `/sky` now uses `computeEta`, the same as the tracker. |

### Notes for the upgrades test
- The first drone flight of Tunnock used the first drone rules (×1.5 speed). The user then made the drone stronger (TECH §8.11). An engine flight does not change after it departs, so that flight kept the old timeline.
- A script moved that old flight back in time and added a return flight, so Tunnock was `home` again. Thus the message from `edi` to `bri` shows a delivery time before its send time. This applies to that one test message only.

## 11. Full test run (2026-11-29)

Three test agents ran at the same time on `6b97802`. Each agent used its own clock world and its own users, so no agent changed the clock of a different agent:
- Agent A: the world `rehearsal`, with `cam`, `edi` and `bri`. It did the smoke test, T1 to T9 and the checks of tasks 10, 12, 16 and 21b.
- Agent B: the world `qa-jetlag`, with two new accounts (`qajlnygkic` in New York, `qajlukgkic` in the UK). It did the live test of task 17.
- Agent C: the worlds `qa-loft` and `qa-loft-rt`, with new accounts (`qalf…`). It did the checks of tasks 18, 19, 25 and 26. The user stopped it before the end.

The static checks passed before the run: typecheck, lint, 476 unit tests, the build, the seed dry run, the rig check and `npm run e2e` (33 pass, 0 fail). No `pageerror` and no HTTP status of 400 or more occurred in the browser tests.

| Test | Result | Bugs |
|---|---|---|
| Smoke, T2 to T5, T8 (speed), task 10, task 12 | Pass | N3 (minor) |
| T1 Director | Pass for "Live flights". Fail for "Demo flights" | N1, N5 |
| T6 Group chat order | Pass for 2 messages. `edi` had 1 pigeon at home for the third message | – |
| T7 Unsend race | Pass. Both outcomes ("Caught" and "Not caught") occurred | N2 |
| T9 Rain damage | Pass (part) | – |
| Task 16, swap label and swap card | Pass | – |
| Task 16, swap icon z-order (M2) | Blocked. No swapped pair was in the air. A new pair needs `npm run seed -- --swap-now` | – |
| Task 17, jet lag (all 6 checks) | Pass | – |
| Task 18, the wild pigeon toast and the lost path | Pass | – |
| Task 19, the egg and the hatch toast | Pass | – |
| Task 21b, the drone on `/sky`, the director map and the tracker | Pass | N4 |
| Task 25, the new personalities | Pass (part). The loft shows `fussy`. The tracker shows `disorganised` | – |
| Task 26, the new events | Not complete. The agent stopped before the end | – |

### N1. The "Demo flights" map is empty (tasks 3 and 9)
- **Steps:** open `/secrets/director?world=rehearsal` as `cam` when the world is days ahead of real time. Select "Demo flights".
- **Expected:** the demo flights are in the air, and the race of Sloth shows at `3600×`.
- **Actual:** all of the demo flights show "caught" or "landed", and the map has no pins.
- **Cause:** the page built the demo world one time at mount, before the clock sync. The demo departures used the real time.
- **Fix:** `useDemoWorld` (`src/map/useDemoWorld.ts`) builds the demo world again when the virtual time jumps by more than 1 minute. A speed change does not build it again. The hint now names "Sloth", not `demo-target`.
- **Check:** in the browser, 3 of the 6 demo flights are in the air in the `rehearsal` world.

### N2. The Unsend sheet says "can catch up" for a hungry chaser (task 9)
- **Steps:** send a message, and select "Unsend" when the fastest pigeon at home is starving.
- **Expected:** the chip uses the real speed of the chaser.
- **Actual:** the chip said "can catch up" at a 33 km gap, and the chase failed. The chip used `base_speed_kmh × 1.25`. The sheet also selected the starving pigeon first.
- **Fix:** `airspeedKmh` in `src/engine/timeline.ts` is now the one formula for `buildFlight` and for the sheet. The sheet uses hunger, the personality, the upgrades and the urgency. The drone counts only after its reveal on this device. The list sorts by the real speed. The rig check shows no change to the flights.
- **Check:** in the browser, Tunnock Jr. (lazy, well fed) shows "90 km/h when rushed" (80 × 0.9 × 1.25). The old sheet showed 100.

### N3. The scatter button is enabled for a short time after a reload (task 12, minor)
- After a loft reload, the scatter button shows "Scatter for 10 seeds" for up to a few seconds while the lures load. Then it shows "Crumbs are out". Not fixed.

### Observations
- **N4:** for a drone flight, the compose ETA was 6h 34m. `/sky` and the tracker showed about 2h 23m. The compose box does not use the upgrades.
- **N5:** the director map shows only the flights of `cam` (the RLS rule `flights_select`). The caption says "every pigeon in this world".
- After a "Caught" result, the sender sees "You: please ignore my last message". The recipient gets nothing.
- The loft shows a "jet-lagged" chip for jet lag. The plan said 😵‍💫. The UI uses icons, not emoji, so the plan is changed.

### Change: icons in place of emoji
The user decided that the UI uses icons everywhere and no emoji (2026-11-29). The time stamp, the swap label and the toast close button now use icons. The engine labels have no emoji. `flightFromRow` removes the emoji from old labels in the database. A browser check of the inbox, the chat, `/sky`, the loft, the director page and three tracker pages found no emoji.

### Not done
- T8: the agent did not select `Reset`. The `rehearsal` clock is at `1×`, about 3 days ahead of real time.
- Task 26: do the browser test again.
- M2: a check needs a new swapped pair (`npm run seed -- --swap-now`).

## 12. Full test run with the new accounts (2026-11-29)

The demo accounts have new names (commit `5bb733f`). The director is `alice`. The players are `adrian`, `eason` and `max`. The background users are `agam`, `andrew`, `leo`, `peter`, `samuel` and `aidan`. Three test agents ran at the same time on `5bb733f`:
- Agent A: the world `rehearsal`, with `alice`, `adrian` and `eason`. It did the smoke test, T1 to T9, task 16 and the checks of N1 to N5.
- Agent B: the world `qa-jetlag2`, with two new accounts (`qajl2nyjp9b` in New York, `qajl2ukrvdq` in the UK). It did tasks 17 and 21c.
- Agent C: the world `qa-loft2`, with `agam`, `leo`, `aidan` and `peter`. It did tasks 18, 19, 25 and 26.

The static checks passed before the run: typecheck, lint, 492 unit tests, the build, the seed dry run and the rig check. No `pageerror` occurred. The only HTTP errors were three `409` responses (see the observations).

| Test | Result | Notes |
|---|---|---|
| Smoke | Pass | `alice` signs in. The director page shows 123 live flights. |
| T1 Director | Pass | "Demo flights": 3 of 6 flights are in the air, and the race of Sloth ends "Caught!" at `3600×` (N1 is fixed). |
| T2 Tracker | Pass (part) | 390 px with no overflow, the milestones, the ETA, the map and the QR code. A lost flight was not reached. |
| T3 to T6 | Pass | The send, the receipt, the stale typing indicator and the group order. |
| T7 Unsend race | Pass (part) | "Caught" occurred two times. "Not caught" did not occur in this run. |
| T8 Clock follow | Pass | `/sky` followed `600×` and `1×` in 2 s. `Reset` was not selected. |
| T9 Rain damage | Pass | |
| Task 16, swap label and swap card | Pass | The `eason` and `adrian` pair. |
| Task 17, jet lag | Pass | The return flight was ×0.7. The chip, the stamps and the UK loft in the jet lag window are correct. |
| Task 17, compose ETA of a jet-lagged pigeon | Blocked | This case cannot occur. The pigeon is not at home until the jet lag ends. `estimateEta` has no jet lag input. |
| Task 18, breadcrumbs | Pass | The scatter, the card, the wild pigeon toast and the lost path. |
| Task 19, eggs | Pass | The egg card and the hatch toast. |
| Task 21c, starting seeds | Pass | Each new account started with 16 seeds. |
| Task 25, new personalities | Pass | `fussy` and `disorganised` on the loft, and a wrong turn on a tracker. |
| Task 26, new events and marriage | Pass | All of the new events and the marriage on live flights. |
| No emoji | Pass | Only the MapLibre © was found. |

### How agent C made the rare events occur
The flight id is the engine seed. The app makes the id with `crypto.randomUUID`. The agent found ids with the wanted events in the engine. Then it replaced `crypto.randomUUID` in the test browser, so that the app used these ids. The app code did not change.

### Marriage result (task 26)
- The sender sees the receipt "lost (eloped)" and a card: "Kiwi met someone special, got married and retired. An egg is on its way to your loft."
- The loft shows Kiwi as "Married, retired", and an egg card. The egg hatched as Kiwi Jr.
- The recipient gets nothing.
- The "(lost)" label in §11 was this receipt. It was not a bug.
- Not tested live: no marriage in a small loft.

### Bugs that are still open
- **N3 (task 12):** after a `/loft` reload, the scatter button shows "Scatter for 10 seeds" for 80 to 1700 ms. Then it shows "Crumbs are out".
- **N4 (task 21b):** the compose ETA ignores the upgrades. For a drone, the compose box showed 9h 28m, and `/sky` showed about 2h 17m. The compose box also uses the straight-line distance. The auto-pick and the picker tooltip use the base speed, so the auto-pick selected a starving pigeon.
- **N5 (tasks 3 and 9):** the director caption says "every pigeon in this world". The RLS rule `flights_select` shows only the flights of `alice`.

### Observations
- After a "Caught" result, the sender sees "You: please ignore my last message". The recipient gets nothing.
- For a marriage flight, the tracker headline is "Lost on the way". The chat says "eloped".
- The loft shows "0 seeds in the jar" for about 1 s while it loads.
- Three HTTP `409` responses had no visible effect: two `POST /rest/v1/flights` for `leo` and one `/rest/v1/pigeons` for `aidan`. They are possibly duplicate inserts from two tabs.

### Changes to the live data
The flights table has no clock world column, so these rows also show in the `main` world:
- `adrian` bought the drone for Haggis Jr. and scattered breadcrumbs. He has 490 seeds and 5 pigeons.
- Kiwi (`agam`) is married and retired.
- New pigeons: Kiwi Jr. and Sir Flaps Jr. (`agam`), Crumbs Jr. (`aidan`) and Crumb Thief (`leo`).
- `leo` has 7 seeds.
- New `test:` chats: `agam` and `leo`, `aidan` and `peter`, and the chats of agent A.

After the run, `npm run seed -- --world main --yes-main` reset the data of the demo accounts (2026-11-29). The script verified 211 flights, 32 pigeons and 12 eggs. The two `qajl2` accounts of agent B are not demo accounts, so they stay.

### Clocks after the run
- `rehearsal`: `1×`, about 6.5 days ahead of real time.
- `qa-jetlag2`: `1×`, about 22 days ahead of real time. Two return flights are in the air.
- `qa-loft2`: `1×`, about 1.5 days ahead of real time.
