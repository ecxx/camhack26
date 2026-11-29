# CrossedWings: the live demo

This document is the single home for the live demo. It gives the script, the spare beats, the forced events, the procedure between runs, the preparation and the accounts. It follows the language rules in `CLAUDE.md`. The spoken lines of the presenter are in italics. They are product copy, so they do not follow the STE rules.

The demo is approximately 3 minutes long and informal. Different judges come to the table during the event, so the team will do the demo many times. The team cannot control when a run starts. Thus every beat of the run is live, and the team does not seed the database before a run (§5.2). Between two runs, do the procedure in §5.3.

---

## 1. The script

### 1.1 Setup
- **Laptop:** sign in as `alice` (Cambridge, the director). Open the chat with `adrian`.
- **Second tab, same browser:** open `/secrets/director` on the `main` world. It has the clock, the director controls (§4) and a script card with a short version of §1.2.
- **Second screen or phone:** sign in as `adrian` (Edinburgh, 469 km from Cambridge). Open the chat with `alice`. Keep this chat open for all of the run.
  - The app marks a message as read when it lands in an open chat. Then the pigeon flies home with "Seen".
  - If `adrian` does not read a message in 2 virtual hours, the pigeon flies home without "Seen". At 600×, 2 virtual hours are 12 s.
- Use the public URL (https://crossedwings.vercel.app) on all screens. The tracker QR code contains the URL of the page, so a `localhost` URL does not open on the phones of the judges.
- Before the first run of the day, do the procedure in §5.3.

### 1.2 The beats

#### Before the run
1. In the director tab, make sure that the clock is at 1×.
2. In "Force the next send", select "Flew into Max".
3. Turn on "Next unsend always catches".
4. On the screen of `adrian`, type a long message in the chat with `alice`. Do not send it. It stays in the compose box for the 1:45 beat.
   - Use approximately 220 characters. Example: *"Saturday plan: the train leaves at 08:10, we meet under the big clock, then lunch at the pub by the river, a long walk up the hill if the rain holds off, and Gordon is in charge of the snacks this time, no excuses."*
   - When he types, the app sends a typing ping. The ping flies at 80 km/h, so it reaches Cambridge 5.9 virtual hours later.

#### 0:00 Hook (about 15 s)
- Say: *"Every messaging app tries to be instant. We made one where a pigeon carries every message. It flies the real distance, in the real weather, and it does not always get there."*

#### 0:15 Send one live (about 30 s)
1. In the chat with `adrian`, type a long message (approximately 200 characters). The weight meter fills and the ETA increases while you type.
   - Say: *"Longer messages are heavier."*
2. Send the message. The pigeon departs on the map with an ETA of hours.
3. Open the tracker of the flight. Show the QR code.
4. The judges open the parcel tracker on their phones. It shows milestones (*"Spotted over Stevenage"*) and an ETA *"(unless hawks)"*.
   - The QR code works only from the public URL.
   - The judges can keep the tracker after the demo.

#### 0:45 Time warp and chaos (about 30 s)
1. Set the director clock to 600×. All pigeons of all users go faster. One virtual hour takes 6 s.
2. Read the events from the feed when they occur.
   - Examples: a Greggs, the beer garden of a Wetherspoons, the Magic Roundabout in Swindon, a ride on a 747.
   - The events are random. Narrate the events that come.
3. **Forced beat: "Flew into Max."** The live flight flies into Max in the first 20% of its flight time, usually 5 to 15 s after you set 600×. Point at Max (a team member) if he is there.
4. Set the clock to 1× after the beat.
   - The long message is still in the air. It lands in Edinburgh during the 1:45 beat, and `adrian` reads it at once.

#### 1:15 Unsend (about 30 s)
1. Say: *"You cannot delete a message in the air. You send a faster pigeon after it."*
2. In the chat with `adrian`, send *"Wrong chat, ignore this"*.
3. Set the clock to 600× for approximately 3 s. The pigeon gets a lead of approximately 30 virtual minutes. Then set the clock to 1×.
4. On the new message, select "Unsend" and launch the chaser. The app opens the race camera on the map.
5. Set the clock to 600×. The race takes approximately 10 to 30 s. Check the time in the rehearsal.
6. The chaser catches the target, and the sender sees "Caught". The screen of `adrian` shows *"A message to you was intercepted near …"*. Set the clock to 1×.
7. If the chaser fails, `adrian` gets the message and then *"please ignore my last message"*. This result is also funny.

Caution: do not give a lead of more than approximately 5 s at 600×. If the target is too far ahead, no chaser can catch it, and the unsend is normal.

#### 1:45 The out-of-sync beat (about 40 s)
This beat is the hook to the theme of the event. Do not cut it.
1. On the laptop, open the chat with `adrian` again.
2. On the screen of `adrian`, select Nessie and send the long message from the compose box.
3. Then select Haggis and send *"Eight is perfect!"*.
   - Select the pigeons by hand. The app selects a pigeon automatically, and it can select Haggis Jr., the drone pigeon (2:40).
   - When he types the short message, the app sends a new typing ping.
4. Wait approximately 2 s, so that the two new flights reach the laptop. Then set the clock to 3600×. One virtual hour takes 1 s.
5. After approximately 6 s, the laptop shows the stale typing indicator: *"Adrian was typing… (6 hours ago)"*.
   - The line shows for 8 real seconds only. At 3600×, the age increases by one hour each second.
6. After approximately 9 s, *"Eight is perfect!"* lands on the laptop. The long message is still in the air. Set the clock to 1×.
   - Say: *"He answered a question I haven't received yet."*
7. Open the Lake District group (`alice`, `adrian` and `eason`) on the laptop and on the screen of `adrian`.
   - The messages are in a different order on each screen.
   - The copy of `adrian` flew through rain, so some words show as `███`.
8. Open the chat with `adrian` on the laptop again. Set the clock to 3600× until the long message of 0:15 shows "Seen". Then set the clock to 1×.
   - Its pigeon comes home with a "Seen" from `adrian`. This occurs 15 to 27 virtual hours after the send at 0:15.
   - Say: *"He read it hours ago. We have only just found out."*
   - If the "Seen" does not come in approximately 10 s, set the clock to 1×. Show an earlier message in the chat that has "Seen".

Note: the label *"replying to a message still in the air"* does not show for a live message. The label needs a `reply_to` value, and the compose box cannot set it. Only the history of the seed and the system message *"please ignore my last message"* have it.

#### 2:25 Marriage (about 15 s)
1. In the director tab, select "Marriage" in "Force the next send".
2. Send a message from `alice` to `adrian`.
3. Set the clock to 600×. The pigeon meets someone on the route, marries and retires, usually 5 to 15 s later.
   - The sender sees "lost (eloped)" and the married card.
4. Set the clock to 1× at once. The egg hatches 4 virtual hours after the marriage (24 s at 600×).
5. Open `/loft`. It shows "Married, retired" and an egg. The recipient gets nothing.
6. Say: *"Sometimes the message does not arrive, because your pigeon met someone."*

#### 2:40 Close: the drone (about 20 s)
1. Say: *"If you are impatient, there is an upgrade."*
2. Use the screen of `adrian`. He has 1000 seeds after the seed, and the drone costs 500. `alice` has approximately 400 seeds, so she cannot buy it.
   - **First run:** open `/loft` and buy the mystery upgrade for Haggis Jr.
   - **Later runs:** Haggis Jr. has the drone already.
3. In the chat with `alice`, select Haggis Jr. and send a message. The reveal sheet opens and ends with *"Birds aren't real."*
   - The reveal plays one time for each pigeon in each browser. To see it again, use a private window or remove the `cw.droneReveal.<pigeonId>` key (§5.3).
4. Show the map. The drone flies at ×3 speed and gets no random events. If you want to see it move, set the clock to 600× for a few seconds.
5. Open the tracker of the drone flight. It is the classified version: a dark theme, redaction bars and a different voice.
6. Say: *"Birds aren't real."* End.
7. Set the clock to 1×. Then do the procedure in §5.3.

### 1.3 The clock plan
Each beat of the run is live, so the plan uses the time after the send at 0:15, not the time after a seed. At 600×, 1 virtual hour takes 6 s. At 3600×, 1 virtual hour takes 1 s.

The times are from an engine check with the recorded weather from Cambridge to Edinburgh (2026-11-29, 40 to 400 flights for each case). They give the median and the slow cases (p90). The live weather changes them, so check them in the rehearsal.

| Time | Clock | Virtual hours after the send at 0:15 | What occurs |
|---|---|---|---|
| Before the run | 1× | – | The typing ping of the draft of `adrian` departs. |
| 0:00 to 0:45 | 1× | 0 | The hook. The long message departs. It takes 8 to 13 h to Edinburgh (p90: 17 h). |
| 0:45 to 1:10 | 600× for approximately 25 s | 0 to 4 | Max occurs at approximately 1 h (5 to 7 s). The latest Max in the check was at 3 h (18 s). |
| 1:15 to 1:45 | 1×, then 600× for 3 s, then 600× for the race | 4 to 7 | The race. The typing ping of the draft arrives at approximately 6 h. The laptop shows the map then, so the team can miss that line. |
| 1:45 to 2:25 | 1×, then 3600× for approximately 9 s, 1×, then 3600× until "Seen" | 7 to 27 | The long message of `alice` lands at 8 to 13 h. The new typing ping arrives approximately 6 s into the warp. *"Eight is perfect!"* lands approximately 9 h after its send (p90: 11 h). The "Seen" return lands at 15 to 27 h. |
| 2:25 to 2:40 | 1×, then 600× until "lost (eloped)", then 1× | +1 to +2 | The marriage ends the flight after 1 to 2 h (the latest: 4.3 h). The egg hatches 4 h later. |
| 2:40 to the end | 1× | – | The drone flight takes approximately 2 h. |
| After the run | 1× | – | Do the procedure in §5.3. |

One run moves the shared clock forward by approximately 30 virtual hours. "Bring all pigeons home" then moves it more.

Facts that the plan uses:
- The long message of `adrian` (Nessie, a show-off) and the short reply (Haggis, loyal) land in the reverse order in 97% of the checked flights. The median gap is 8 h.
- Other pairs of pigeons are less reliable. In the check, a loyal long message and a show-off short reply landed in the reverse order in 78% of the flights.
- The marriage and the hawk loss end the flight in the first 30% of its flight time when the app can find such a flight. Else the limit is 60%.

Caution: do not use 3600× for the race. At 3600×, a new flight reaches other clients 6 to 30 virtual minutes late. A short race can then end before anyone sees it (TECH.md §2.3). The out-of-sync beat has no race, so 3600× is safe there.

Caution: do not stay at 3600× after the marriage. The egg hatches 4 virtual hours later, which is 4 s at 3600×.

---

## 2. Spare beats

Use these beats for questions or for a slow crowd.

- **The hawk (forced):** select "Hawk loss" in "Force the next send". Send a message from `alice` and set the clock to 600×. The message is lost to a hawk, and the pigeon limps home at half speed. Pigeons never die.
  - The history also has a hawk loss: the message of `eason` *"Did you get my last three messages? Please say yes."* was lost over Oxford.
- **The loft:**
  - Six personalities: lazy, show-off, loyal, chaotic, fussy and disorganised.
  - Hunger, and the feed button.
  - Breadcrumbs bring a wild pigeon.
  - Eggs: a pigeon lays an egg after each 5 delivered messages. The egg hatches after 4 virtual hours.
- **Body-clock stamps:** the messages between `alice` and `max` show body-clock stamps ("sent 09:14" and a clock icon). A tap shows the real local time. This beat is history, so it is always available.
- **Jet lag:** not on demand. A pigeon is jet-lagged only after a flight across time zones, for example from New York. Show it only if the loft of `alice` has a jet-lagged pigeon. The first "Bring all pigeons home" lands Brenda, the jet-lagged pigeon of the seed.
- **Mid-air scroll swap:** not on demand. A swap needs two pigeons of one chat that pass within 3 km of each other. The history has one swap: the chat of `adrian` with `eason` shows *"This pigeon seems to have swapped scrolls with another pigeon"*.
- **Real data:** real distances, and live wind and rain from Open-Meteo.

## 3. What to leave out of the main run

Do not show these parts in the main run. They need too much explanation.
- seeds and the economy;
- eggs;
- breadcrumbs;
- the details of the personalities;
- jet lag.

---

## 4. Forced events

The director page (`/secrets/director`) has these controls. Use them in the browser of the `alice` chat tab. The browser stores the controls in `localStorage`, so the director tab and the chat tab share them.

| Control | Key | What it does |
|---|---|---|
| "Force the next send" | `cw.forceEvent` | The options are "None", "Flew into Max", "Marriage" and "Hawk loss". The next send of this browser gets the event early in its first delivery. |
| "Next unsend always catches" | `cw.forceCatch` | The next unsend picks a chaser that catches the target. |
| "Bring all pigeons home" | – | A button. It moves the shared clock forward until all pigeons of the flights that the director can read are home, and all eggs of the director loft hatched. Then the speed is 1×. The button shows the jump (for example "Jump +7 h 12 min"). |
| Script card | – | A short version of §1.2. |

"Force the next send":
- The app tries new flight ids until the engine gives a flight with the event early on the route. Thus the flight is a normal engine result.
- The limits are in `src/api/plan.ts`. Max starts in the first 20% of the flight time. A marriage or a hawk loss ends the flight in the first 30% of the flight time when possible, else in the first 60%.
- The control is for one send only. After a send with the event, it goes back to "None".
- If the app cannot find such a flight, the send is normal. The control stays armed and shows "Last send: not found, still armed".

"Next unsend always catches":
- The app prefers a catch at least 10 virtual minutes after the launch, so the race is visible.
- If the target is too far ahead, no chaser can catch it, and the unsend is normal.

Cautions:
- A marriage needs 3 or more pigeons in the loft that are not married. All of the pigeons count, also the pigeons in the air. Thus the loft always keeps 2 pigeons.
- A married pigeon does not come back. Its egg hatches 4 virtual hours later, so the loft size stays the same (§5.4).
- Do not force an event on a drone flight. The drone gets no random events, so the app cannot find the event.

---

## 5. Runs that repeat

### 5.1 What is live and what is history
The seed gives only the background history: the chats, the lofts and the Lake District group. This history stays valid in each run. The timed beats of the seed occur only one time, in the first virtual hours after the seed. After the first warp, they are history too.

| Beat | Source | Available in each run |
|---|---|---|
| The live send, the weight meter, the ETA and the tracker QR code | Live | Yes |
| The random events and "Flew into Max" | Live and forced | Yes |
| The unsend and "Caught" | Live and forced | Yes |
| The short reply that lands before the long message | Live | Yes (97% with Nessie and Haggis) |
| The stale typing indicator | Live | Yes |
| The "Seen" return | Live | Yes, if `adrian` keeps the chat open |
| The marriage | Live and forced | Yes |
| The drone | Live | Yes. The reveal plays one time in each browser. |
| The hawk loss | Live and forced | Yes (spare beat) |
| The Lake District group in a different order, and the rained-on copy | History | Yes |
| The body-clock stamps of `max` | History | Yes |
| The scroll swap of `eason` and `adrian` | History | Yes, as history only |
| Gordon at the Greggs, the seeded "Seen" return, the wild pigeon, the egg of Gordon, the seeded reply that overtakes | Timed seed beats | No. They occur only after a seed. |
| Brenda, the jet-lagged pigeon | Timed seed beat | No. She lands 55 virtual hours after the seed. |

### 5.2 Decision: all live
The team decided that each run is live (2026-11-29). The team cannot control when a run starts, so a seed before each run is not possible. Use the forced events (§4) and the procedure between runs (§5.3).

A seed is a repair action only. Seed the `main` world again only when the data is broken, for example when a pigeon does not come home.
1. Close all app tabs of the demo accounts.
2. Run `npm run seed -- --world main --yes-main`.
3. Do the procedure in §5.3. Buy the drone of `adrian` again in the next run, because the seed deletes the pigeons.

Caution: close all app tabs of the demo accounts before you run the seed. An open tab runs sweepers that react to the new rows. If the seed shows "the database differs from the scenario", close the tabs and run the seed again.

### 5.3 Between runs
Do this procedure after each run, and before the first run of the day.
1. In the director tab, press "Bring all pigeons home". Wait until the clock is at 1× again.
2. On the screen of `adrian`, open `/loft`. Make sure that Nessie, Haggis and Haggis Jr. are at home.
   - The button watches all flights that `alice` can read. These include the flights of `adrian` to `alice` and their returns. It does not see a flight of `adrian` to another user.
   - If a pigeon of `adrian` is not at home, set the clock to 3600× until it is at home. Then set the clock to 1×.
   - Keep a player tab of `alice` and of `adrian` open. The sweepers of these tabs make the returns, and they lay and hatch the eggs.
3. Feed the hungry pigeons in the loft of `alice`. Each feed costs 2 seeds.
4. Feed the hungry pigeons in the loft of `adrian`.
   - Hunger starts 12 virtual hours after a feed, so each run and each jump makes the pigeons hungry. A hungry pigeon flies up to 25% slower.
5. Make sure that the clock is at 1×.
6. In "Force the next send", select "Flew into Max" again.
7. Turn on "Next unsend always catches" again.
8. To see the drone reveal again, open a private window for `adrian` and sign in. As an alternative, remove the `cw.droneReveal.<pigeonId>` key in his browser.
9. Close the tabs that the run does not need. Keep the tabs of §1.1.
10. Do the steps of "Before the run" in §1.2.

Caution: do not press "Reset" during the event. "Reset" moves the clock back to real time, so the flights of the earlier runs go back into the air.

Note: the shared clock moves ahead of real time after many runs. Each run and its jump add approximately 1 to 2 virtual days. This is correct. The weather uses real time, so it is not affected.

Note: the marriage retires one pigeon of `alice` in each run. Its egg hatches 4 virtual hours later, and "Bring all pigeons home" waits for it. Thus the loft size stays the same. Eggs from 5 delivered messages make the loft larger over many runs.

### 5.4 Pigeons for each run
One run uses 4 pigeons of `alice`:
1. the long message at 0:15;
2. the target *"Wrong chat, ignore this"*;
3. the chaser;
4. the marriage (the pigeon retires).

The spare hawk beat uses a fifth pigeon. Not all of these pigeons are away at the same time. The chaser and the caught target fly home soon after the catch, and the pigeon of 0:15 comes home with "Seen" before the marriage.

After the seed, `alice` has 5 pigeons: Gordon, Dot, Biscuit, Brenda and Pavarotti. The egg of Gordon hatches 11 virtual minutes after the seed, and a wild pigeon lands 23 virtual minutes after the seed. After the first "Bring all pigeons home", `alice` has 7 pigeons at home. This is enough: 4 pigeons for the run, and 3 more. The marriage rule needs 3 pigeons, and 7 pigeons give 5 marriages before the eggs hatch.

One run uses 3 pigeons of `adrian`: Nessie (the long message), Haggis (the short reply) and Haggis Jr. (the drone). He has 4 pigeons: Nessie, Haggis, Irn and Haggis Jr. Irn is the spare.

---

## 6. Preparation checklist

The tracker tasks are D1 to D9 and 12c in [TRACKER.md §4](TRACKER.md).

### 6.1 Cautions
- Close all app tabs of the demo accounts before you run the seed. An open tab runs sweepers that react to the new rows. If the seed shows "the database differs from the scenario", close the tabs and run the seed again.
- Do not use the `main` world for a rehearsal. A warp of `main` moves all of the flights of the demo accounts.
- Rehearse in the `rehearsal` world. Add `?world=rehearsal` to the first URL of each new tab.
- Seed `main` one time after the last rehearsal (§6.3). The flights table has no clock world column, so rehearsal rows also show in `main`.

### 6.2 The week before the event
1. Open the Supabase dashboard. A free project pauses after approximately one week without use.
2. Increase the Supabase rate limit for sign-ups and sign-ins (task S20, [HANDOFF-U2.md §4.4](HANDOFF-U2.md)).
3. Test the tracker page on a real phone at 390 px width (D6). Use the public URL.
4. Make a local `supabase start` stack with the seed data, as a backup (D4). This needs Docker (S17).
   - The QR code does not work for the phones of the judges with a local stack.
5. Record a 60-second screen capture, as the last backup (D5).
6. Prepare a phone hotspot as a second network (D8).
7. Rehearse the script of §1 in the `rehearsal` world (12c, D7).
   - Run `npm run seed` (it seeds `rehearsal`).
   - Do two runs, with the procedure of §5.3 between them.
   - Check the clock plan of §1.3 and the forced events of §4.

### 6.3 The night before the event
1. Record the Open-Meteo fixtures again: `npm run record-fixtures` (D1). See `fixtures/open-meteo/README.md`.
2. Run `npx tsx scripts/rig-seeds.ts --check`. If it says "stale", run `npx tsx scripts/rig-seeds.ts`.
3. Run `npm run seed -- --dry-run`. Compare the lofts of `alice` and `adrian` with §5.4.
4. Close all app tabs. Seed the `main` world one time: `npm run seed -- --world main --yes-main`.
   - Add `--rich` if `alice` must buy the drone. Each seed removes the earlier grants, so add `--rich` to each seed.
5. Do the procedure in §5.3 one time.

Note: the team does not send messages by hand before the event (D3). The runs are live, so they need no pre-sent messages. The seed gives the history.

---

## 7. Accounts for the demo

For the passwords, see [HANDOFF-TESTS.md §3.3](HANDOFF-TESTS.md). `alice` uses `DEMO_PASSWORD`. Do not write its value in a document. The other accounts use the username as the password.

| Account | Home | Role in the demo |
|---|---|---|
| `alice` | Cambridge | The director. She drives the clock and the forced events. After the seed, her pigeons are Gordon, Dot, Biscuit, Brenda and Pavarotti. Then Gordon Jr. hatches and a wild pigeon lands (§5.4). She has approximately 400 seeds after the seed (394 earned, plus the 16 seeds that each user gets at the start). |
| `adrian` | Edinburgh | The second screen. He reads the live message, gets the intercepted notice and has the rained-on group copy. He sends the long message and the short reply, and he buys the drone. His pigeons are Nessie, Haggis, Irn and Haggis Jr. He has 1000 seeds after each seed. |
| `eason` | Bristol | He is in the Lake District group. In the history, his flight to `alice` was lost to a hawk, and he has the scroll swap with `adrian` near Liverpool. |
| `max` | New York | The far-away user, for jet lag and body-clock stamps. Max (a team member) is also the "Max" of the event "Flew into Max". He has 0 seeds, and his pigeons are hungry. |

The 6 background users (`agam`, `andrew`, `leo`, `peter`, `samuel` and `aidan`) have chats and flights. Their flights in the air land after the first warp. Then the map shows only the flights of the run and of other live users.
