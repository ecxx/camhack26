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

## 3. Next work: the compare-timelines view (task 13)

Spec: TECH §8.4. Branch: `u2/compare-timelines`. Estimate: 3 h. This view is step 5 of the demo script ("Group desync").

### 3.1 What the view shows
- One column for each member of a group chat. Each column lists the messages in the arrival order of that member.
- SVG lines join the same message across the columns. Crossing lines show the desync.
- A desync score at the top of each column: the number of message pairs that the member received out of send order.

### 3.2 The settled rule
The view must not show a member what the other members received before it is complete.

1. Show a message only when it is settled. A message is settled when all of its delivery flights ended (arrived, lost or caught).
2. Do not show a message that is not settled. Show only a count, for example *"2 messages still in the air"*.
3. If one copy of a settled message did not arrive, show a gap in the column of that member. Use the event, for example *"🦅 never arrived (hawk over Swindon)"*.
4. If the copy of the viewer did not arrive, do not show the body in any column. Show *"🔒 a message you never got"*.
5. Each cell shows the copy of that member, with its own `smudge()` damage.

### 3.3 Code that exists
| Item | Where |
|---|---|
| `desyncScore(arrivals)`, `kendallTauDistance` | `src/engine/desync.ts` |
| `effectiveEnd(flight, children)`: the time at which a flight ends | `src/engine/position.ts` |
| `flightEndInfo(flight, children)`: how a flight ends (delivered, lost or intercepted) | `src/engine/feed.ts` |
| `buildViewerMessages`, `rainDamage` | `src/api/derive.ts` |
| `carriedMessageId(rec, swap, otherRec)`: the message that a flight delivers after a swap | `src/api/contract.ts` |
| `useConversation`, `useMessages`, `useConversationFlights` | Used in `src/pages/Conversation.tsx` |

The RLS policies already let a member read all of the flights of the conversation. The view needs no new policy and no migration.

### 3.4 Steps
1. Write a pure function, for example `buildTimelines(messages, flights, members, viewerId, nowMs)`, in `src/api/timelines.ts`.
   - For each member, list the settled messages in the order of arrival.
   - Use the delivery flight of that member for each message. Use `carriedMessageId` for swaps.
   - Put the messages of a member at their send time in the column of that member.
   - Give the desync score of each member from `desyncScore`.
   - Return the count of messages that are not settled.
2. Write unit tests for the function. Include these cases:
   - a lost copy;
   - a caught copy;
   - a copy that the viewer did not get;
   - a message that is not settled;
   - two members with a different order.
3. Make the view component in `src/components/chat/`. Draw the lines with SVG. Make it fit a 390 px screen.
4. Add a route under `LettersLayout`, for example `/chat/:id/timelines`.
5. Add a link to the view in the header of a group chat. Do not show the link in a 1:1 chat.
6. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`.
7. Test the view in a headless browser with the group chat of the seed data. See [HANDOFF-TESTS.md §3](HANDOFF-TESTS.md).
8. Update task 13 in `docs/TRACKER.md`.

## 4. Other open U2 work

`docs/TRACKER.md` lists the other open U2 tasks: 16 (swaps), 17 (jet lag in the flows), 18 (breadcrumbs), 19 (eggs), 12 (polish) and the removal of the two fallback files.

Do not start the tasks that change the send, unsend or receipt code (16, 17 and the fallback files) until the browser test run is complete. A change to that code during the test run makes the test results unclear.

## 5. Known points
- The flights table has no clock world column. All clock worlds share the same flights.
- `canIntercept` checks the time only. It cannot see swaps. The caller checks `flight_swaps`.
- The client hides a message body until its flight arrives. RLS does not do this, because the clock is virtual.
