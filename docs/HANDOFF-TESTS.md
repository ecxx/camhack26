# CrossedWings: Handoff for the browser tests (2026-11-28)

This document tells a test agent how to test the app in a headless browser against the live database. Read all of it before you start. It follows the language rules in `CLAUDE.md`.

## 1. Purpose

The code for tasks 4, 6, 7, 8 and 9 is complete, but nobody tested it in a browser with live data. The tracker page (task 14) and the phone test (D6) are also not tested. These tests close those gaps. They also find the bugs that can stop the demo.

Do not fix bugs during the test run. Record each bug (section 6). The user will decide which bugs to fix.

## 2. Result of the headless check

Headless tests with WebGL are possible. The check on `b00d0fb` gave these results:

| Item | Result |
|---|---|
| Default headless shell (`headless: true` only) | No WebGL. The map cannot render. The old handoffs say "headless has no WebGL" because of this mode. |
| New headless mode with SwiftShader (section 3.2) | WebGL 2 is available. MapLibre renders the tiles, the routes, the pigeons and the event labels. |
| `/secrets/users`, sign in as `cam` and as `edi` | Pass |
| `/secrets/director?world=rehearsal`, Live flights | Pass. The map renders. The list shows 61 live flights. |
| `/sky?world=rehearsal` as `cam` | Pass. The map shows one flight in the air (Pavarotti, Cambridge → Edinburgh). |
| `/track/:id` | Not tested yet (T2). |

Two items need a check:
- The director page logs one `404 (Not Found)` for a resource. Find the URL of this resource in T1.
- On the director map, one label near Newcastle shows as a blank white shape. Zoom in and find which label it is (T1).

## 3. Setup

### 3.1 Dev server
1. Make sure that `.env.local` and `.env.seed.local` exist. Do not change them.
2. Use the dev server on `http://localhost:5173` if it runs. Vite stops a second dev server for the same project.
3. If no dev server runs, start it with `npm run dev`.

### 3.2 Browser
Playwright is not a project dependency. A copy is in `~/.claude/skills/gstack/node_modules/playwright`. The Chromium build is in `~/Library/Caches/ms-playwright`.

Launch Chromium with these options. Without them, WebGL is not available:

```js
chromium.launch({
  headless: true,
  channel: 'chromium',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
```

The smoke script uses these options. Run it first to check the setup:

```sh
PLAYWRIGHT_DIR=$HOME/.claude/skills/gstack node scripts/browser-smoke.mjs <outDir>
```

It prints `webgl2: true`, signs in as `alice`, and writes `director-live.png` and `sky.png` to `<outDir>`.

SwiftShader logs `GPU stall due to ReadPixels` warnings. These warnings are not bugs.

### 3.3 Accounts
| Account | Password | Use |
|---|---|---|
| `alice` | `DEMO_PASSWORD` in `.env.seed.local` | The director. Only `alice` can change the shared clock. |
| `adrian`, `eason`, `max` | The username (`adrian` / `adrian`) | Players. `adrian` has 1000 seeds after each seed. |
| `agam`, `andrew`, `leo`, `peter`, `samuel`, `aidan` | The username (`agam` / `agam`) | Background users. They have chats and flights, but no stage beats. |

The director uses `DEMO_PASSWORD`. Every other demo account uses its username as the password.

The accounts had other names before. The seed script renamed them in place, so the user ids did not change:

| Key in `scripts/` | Town | Names, oldest first |
|---|---|---|
| `cam` | Cambridge | `cam`, `alice`, `alice` |
| `edi` | Edinburgh | `edi`, `adrian`, `adrian` |
| `bri` | Bristol | `bri`, `eason`, `eason` |
| `nyc` | New York | `nyc`, `marcus`, `max` |
| `lon`, `oxf`, `man`, `car`, `bto`, `dub` | London, Oxford, Manchester, Cardiff, Brighton, Dublin | `priya`, `tom`, `aisha`, `owen`, `freddie`, `niamh`, then `agam`, `andrew`, `leo`, `peter`, `samuel`, `aidan` |

The seed script deleted `zara` (York) and `lena` (Amsterdam) with their data.

- Sign in on `/secrets/users`.
- The value of `DEMO_PASSWORD` has quotes around it. Remove the quotes before you use it (`scripts/browser-smoke.mjs` shows how). With the quotes, the page shows "Wrong password."
- Do not print, log or write the value of `DEMO_PASSWORD`.

Caution: Do not use the player and background accounts for private data. Anyone who knows a username can sign in, because the password is the same as the username.

### 3.4 Two users at the same time
- Use one browser context for each user (`browser.newContext()`). Each context has its own session storage, so it holds its own sign-in.
- The clock world is kept in `sessionStorage` for each tab. Add `?world=rehearsal` to the first URL of each new tab.

### 3.5 Clock
- Flights take hours of virtual time. Use the director clock to make them land.
- On `/secrets/director?world=rehearsal`, select "Change the shared server clock". Then select a speed (`60×`, `600×` or `3600×`).
- Without the checkbox, the speed changes only the director tab ("Local preview").
- Select `1×` at the end of each test that changed the speed. Do not select `Reset` between the tests.
- Caution: `Reset` moves the virtual time back to the real time. After a `Reset`, the flights that you sent at a fast speed are in the future or in the air again, and the pigeons are busy. Select `Reset` only at the end of all of the tests.

## 4. Safety rules

1. **Do not use the `main` world.** Use `?world=rehearsal` on all pages. Do not select the "main (dangerous)" link on the director page.
2. **Do not run `npm run seed`** unless the user tells you to. A seed reset deletes and writes live data.
3. **Do not commit** `.env.seed.local`, screenshots or test output.
4. **Do not change the code** during the test run. Record each bug.

Caution: the flights table has no clock world column. A message that you send in `rehearsal` writes real rows. These rows also show in the `main` world. Start each test message body with `test:`, so that the team can find these rows.

Each test send uses a pigeon. If a user has no `home` pigeon, use the clock to bring the pigeons home, or use a different user.

## 5. Test cases

Do the tests in this order. For each test, record the result (section 6), a screenshot and all console errors.

### T1. Director view (task 9 map, task 3)
1. Sign in as `alice`. Open `/secrets/director?world=rehearsal`.
2. Select "Live flights". Make sure that the map shows routes, pigeons with names and event labels.
3. Find the URL of the `404` resource. Find the blank label near Newcastle.
4. Select a flight in the list. Make sure that the map selects the same flight.
5. Select "Demo flights". Set `3600×` (local preview). Select `demo-target`. Make sure that the race and the interception show on the map.

Pass: the map renders in both modes, and no `pageerror` occurs.

### T2. Tracker page (task 14, D6)
1. As `alice`, open `/sky?world=rehearsal`. Select a flight card. Select the tracker link.
2. Open the same `/track/<flight id>?world=rehearsal` URL in a new context with no sign-in and a 390 × 844 viewport.
3. Make sure that the page shows the milestones, the progress bar, the ETA "(unless hawks)", the map and the QR code.
4. Make sure that no part of the page goes past the right edge at 390 px.
5. Wait 15 s. Make sure that the page updates (it polls every 7 s).
6. Open the tracker of a landed flight and of a lost flight, if one exists. Make sure that the end state is correct.

Pass: the page works with no sign-in, and the layout fits 390 px.

### T3. Send a 1:1 message (tasks 4, 6, 10)
1. Context A: sign in as `adrian`. Context B: sign in as `alice`.
2. In A, open `/loft?world=rehearsal`. Record the pigeons, their status and their hunger.
3. In A, open `/new`. Start a chat with `alice`.
4. Type a short body and then a long body. Make sure that the ETA in the compose box increases with the length.
5. Make sure that the box stops at 280 characters.
6. Select a pigeon in the picker. Send `test: hello cam`.
7. Make sure that A shows the message in the air and the pigeon as busy on `/loft`.
8. Make sure that the flight shows on `/sky` (A) and on the director map.
9. Use the director clock to make the flight land.
10. Make sure that B shows the message in `/inbox` and in the chat.

Pass: the message arrives in B only after the flight lands.

### T4. Read receipt (task 7)
1. Continue from T3. In B, open the chat, so that `alice` reads the message.
2. Make sure that a return flight starts (on the director map).
3. Make sure that A does not show "Seen" before the return flight lands.
4. Use the director clock to make the return flight land.
5. Make sure that A shows the receipt, and the pigeon of A is `home` again.
6. Optional: send a message that nobody reads. Make sure that the pigeon flies home after the wait timeout, with no receipt.

Pass: "Seen" shows only after the return flight lands.

### T5. Stale typing indicator (task 8)
1. Use A (`adrian`) and B (`alice`) in the same chat.
2. In B, type for some seconds. Do not send.
3. Make sure that A does not show the typing indicator at once.
4. Use the clock to make the typing ping arrive.
5. Make sure that A shows the indicator with an age ("… (x ago)").

Pass: the indicator arrives late and shows its age.

### T6. Group chat order (task 4)
1. Sign in as `alice`. Start a group chat with `adrian` and `eason`.
2. Send two or three `test:` messages one after the other.
3. Use the clock to make all of the flights land.
4. Sign in as `adrian` and as `eason` in two contexts. Record the order of the messages for each user.
5. Make sure that each user sees the messages in the order of arrival for that user.

Pass: each member gets their own flight for each message. A different order is correct if the flights arrived in a different order.

### T7. Unsend race (task 9)
The user needs two `home` pigeons: one for the message and one for the chaser.
1. Sign in as `adrian`. Send `test: please do not read this` to `alice`.
2. At once, select "Unsend" on the message.
3. Make sure that a chaser (interceptor) flight shows on `/sky` and on the director map.
4. Run the clock at `600×` or slower. Watch the race. The rig gives a launch window of 12 to 17 virtual minutes after the departure of the rigged target (`scripts/rigged-seeds.json`).
5. Record the outcome:
   - Caught: `alice` never gets the message.
   - Not caught: `alice` gets the message and then "please ignore my last message".
6. Make sure that the chat of each user shows the correct outcome.
7. Try "Unsend" on a message after the launch window. Make sure that the app does not allow it, or that it gives a clear message.

Pass: the race shows on the map, and the outcome is the same for both users.

### T8. Shared clock across screens
1. Context A: `alice` on the director page. Context B: `adrian` on `/sky?world=rehearsal`.
2. In A, select "Change the shared server clock" and `600×`.
3. Make sure that the clock in B changes speed within a few seconds.
4. In A, select `Reset`. Make sure that B follows.

Pass: B follows A with no page reload.

### T9. Rain damage (task 15), optional
1. Find a delivered message whose flight had rain (the director flight list or the tracker shows "Heavy rain over …").
2. Make sure that the recipient sees a smudged body.
3. Make sure that the sender sees "Your message arrived a bit soggy" only after the return pigeon lands.

## 6. Report

Write the results in a new file, `docs/TEST-RESULTS.md`. Use ASD-STE100. Use this table:

| Test | Result | Bugs | Screenshot |
|---|---|---|---|
| T1 | Pass / Fail / Blocked | Short text | File name |

For each bug, write:
- the steps to make the bug occur again;
- the expected result and the actual result;
- the console errors;
- the tracker task that it belongs to.

Then update `docs/TRACKER.md`:
- Set a task to ✅ only if all of its tests pass.
- If a test fails, keep the task at 🔄 and add the bug to its note.
- Change the notes "A test against the live database is not done" to the result.
- Set D6 to ✅ if T2 passes. Write in the note that the test used a 390 px headless viewport, not a real phone.

Update the status of the tracker page and the map in `docs/HANDOFF-U1.md` §1.1.

Do not commit. Tell the user the results and let the user decide.
