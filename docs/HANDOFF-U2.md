# CrossedWings: Handoff to U2 (2026-11-28)

This document tells the U2 developer (or the U2 agent) the state of the project and the next work. Read it before you start. It follows the language rules in `CLAUDE.md`.

## 1. State of `main`

`main` contains all of the U1 work and all of the U2 work. Make new branches from `main`.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 354 tests pass |
| `npm run e2e` (live database) | 27 checks pass |

- All of the functions in `src/api/contract.ts` have a body. No stub is left.
- Migrations `0001` to `0009` are on the live database. The stage accounts are `alice`, `adrian`, `eason` and `max`. There are also 6 background accounts. `alice` (the director) uses `DEMO_PASSWORD`. Every other demo account uses its username as the password. See `docs/HANDOFF-TESTS.md` section 3.3.
- Tasks 18 and 19 (breadcrumbs and eggs) are on `main`. Section 6 gives their open points.

## 2. Rules

1. Follow the design rules in `design/README.md`. Put all dev tools under `/secrets/`.
2. Work on a branch (`u2/...`). Merge to `main` often, in small pull requests.
3. Contract changes must be additive. Change `docs/INTERFACE.md` in the same pull request.
4. Update `docs/TRACKER.md` when the status of a task changes.

## 3. Next work

### 3.1 High priority: task 1b, check the username on the first step
Do this task first. Use the branch `u2/username-check`.

**Status (2026-11-28):** done and on `main`. Migration `0008` is on the live database, and `npm run e2e` passes. The debounce is in `src/pages/usernameCheck.ts`.

**Problem:** the sign-up has three steps: name, password, loft. The app finds a taken username only at the end of the last step (`username_taken` from `signUpWithPassword`). The user must then go back two steps.

**Goal:** the name step tells the user that the name is taken. The "Onwards" button stays disabled until the name is free.

**Important:** a visitor on the name step is not signed in. The RLS policy `users_select` is `to authenticated`, so a select on `users` gives no rows. Use an RPC.

1. Add migration `0008_username_available.sql`. Write a `security definer` function `username_available(p_name text) returns boolean`.
   - Compare with `lower(username) = lower(trim(p_name))`. The auth email is lower case, so "Bob" and "bob" are the same account.
   - Also return `false` if `auth.users` has the email `lower(trim(p_name)) || '@pigeonpost.test'`. A failed sign-up can leave an auth user with no profile (§4.6).
   - Grant `execute` to `anon` and `authenticated`.
2. Apply the migration (`npx supabase db push`). Record it in the tracker.
3. Add `isUsernameAvailable(name)` to `src/api/auth.ts`, to `src/api/contract.ts` and to INTERFACE §5.
4. In `src/pages/Onboarding.tsx`, call it on the name step. Wait about 400 ms after the last key press. Ignore an old answer when a newer request exists.
5. Show the result under the field: "checking", "free" or "taken". Put the text in `src/copy/templates.ts`, in the tone of the rebrand.
6. If the RPC fails, allow "Onwards". The last step still catches a taken name.
7. Keep the `username_taken` error at the end. Two users can pick the same name at the same time.
8. Write unit tests for `isUsernameAvailable` and for the debounce. Add a check to `npm run e2e`: `cam` is not available, and a random name is available.

### 3.2 Done: tasks 1a and 16

The two tasks below are on `main`. Their sections stay for reference.

| Order | Task | Branch | Section |
|---|---|---|---|
| 1 | 1a: a password at sign-up | `u2/passwords` | §4 |
| 2 | 16: scroll swaps (the U2 side) | `u2/swaps` | §5 |

The two tasks change different files. Both tasks change `src/api/contract.ts` and `docs/INTERFACE.md`. Merge the first task before you start the second task.

## 4. Task 1a: a password at sign-up

### 4.1 Problem
A new account is anonymous now. `signUpAnonymous` calls `signInAnonymously`, and the account has no password. Because of this, a user cannot sign in again on a different device or browser. A log out loses the account for good (`src/ui/LogoutButton.tsx`). Only the demo accounts have a password.

### 4.2 Goal
A new account has a username and a password. The user can log out. The user can then sign in again with the login form, on any device.

### 4.3 Decision
- Make new accounts with `client.auth.signUp({ email, password })`. The email is `emailForUsername(username)` (`<username>@pigeonpost.test`, lower case).
- Do not use anonymous sign-in for new accounts.
- The login form needs no change. `signInWithUsername` already signs in with this email.
- Do not add a password to an anonymous account with `updateUser`. Supabase can ask for a confirmation of the new email, and the `@pigeonpost.test` domain cannot receive email.
- Old anonymous accounts stay anonymous. A "set a password" step for them is not in the scope.

### 4.4 Manual steps (task S20, 👤)
Do these steps in the Supabase dashboard before the browser test.

1. Go to Authentication → Sign In / Providers. Find the "User Signups" section at the top of the page.
2. Turn off "Confirm email". If this setting is on, `signUp` gives no session. (Done on 2026-11-28.)
3. Open the Email provider. Read the value of "Minimum password length". Use the same value for `PASSWORD_MIN`.
4. Go to Authentication → Rate Limits. Increase the limit for sign-ups and sign-ins. (Not done yet.)

All users on the venue wifi have the same IP address (see task S4).

Caution: Do not turn off the Email provider. The demo accounts use it.

### 4.5 Code steps
1. In `src/api/contract.ts` and INTERFACE §5, add these items:
   - `signUpWithPassword(input: OnboardingInput & { password: string })`. It returns `{ profile, pigeons }`, the same as `signUpAnonymous`.
   - `PASSWORD_MIN` (6, or the value from step 3 of §4.4).
   - `USERNAME_PATTERN` (for example `/^[A-Za-z0-9_-]+$/`).
2. Keep `signUpAnonymous` in the contract (rule 3 of §2). The onboarding page will not call it.
3. In `validateOnboarding`, check the username against `USERNAME_PATTERN`. The username is part of an email, so a space or a symbol breaks the sign-in.
4. Check the password length. Throw `invalid` for a short password.
5. Write `signUpWithPassword` in `src/api/auth.ts` with the steps in §4.6.
6. Move the `users` insert, `createStarterFlock` and `setSessionProfile` into one helper. Use the helper in both sign-up functions.
7. In `src/pages/Onboarding.tsx`, add a password field to the sign-up form. Use `autoComplete="new-password"`. Show the minimum length.
8. Call `signUpWithPassword` from the sign-up form. Put the new UI text in `src/copy/templates.ts`.
9. Make sure that the log out dialog has no "no password" warning for a new account. `isAnonymousSession()` gives `false` for a new account.

### 4.6 Steps of `signUpWithPassword`
1. Call `validateOnboarding`. Check the password length.
2. Look at the current session. These are the possible conditions:
   - No session: continue to step 3.
   - A session with the email `emailForUsername(username)`: an earlier attempt failed after the sign-up. Use this session. Go to step 5.
   - Any other session (anonymous, or a different email): call `signOut`. Then continue to step 3.
3. Call `client.auth.signUp({ email, password, options: { data: { username } } })`.
4. Change the errors to contract errors:
   - `user_already_exists` (or the text "User already registered") → `username_taken`.
   - `weak_password` → `invalid`.
   - `data.session` is `null` → `network`, with the text "email confirmation is on". This means that step 2 of §4.4 is not done.
   - All other errors → `network`.
5. Insert the `users` row, create the starter flock and set the session profile (the helper from step 6 of §4.5).
6. If the `users` insert gives `username_taken`, call `signOut`. Then throw `username_taken`.

The rule in step 2 is important. If the user changes the username after a failure, the old session has the old email. The user cannot sign in with the new username, so do not use that session.

Step 6 leaves an auth user with no profile. Nobody can sign in to it: `signInWithPassword` throws `invalid` ("this account has no profile"). The team accepts this.

The unique rule on `users.username` is case-sensitive, but the email is lower case. Thus "Bob" and "bob" have the same email. Step 4 gives `username_taken` for the second account. This is correct.

### 4.7 Tests
1. Write unit tests for the new checks in `validateOnboarding`.
2. Write unit tests for each error in step 4 of §4.6. Use a mock client.
3. Write unit tests for the three session conditions in step 2 of §4.6.
4. Add a `--signup` flag to `scripts/e2e-live.ts`. It makes a new account `e2e<random>`, logs out and signs in again.
5. Do not make a new account in the default e2e run.
6. Do a browser test with these steps: sign up, log out, sign in again. Do the test in a second browser context too.

## 5. Task 16: scroll swaps (the U2 side)

### 5.1 State
Read TECH.md §8.9 before you start.

- The U1 side is done: `planSwap`, `carriedMessageId`, the map icon, the tracker and the seed.
- The RLS rules `can_swap_flights`, `swaps_select` and `can_read_message` are on the live database. No migration is necessary.
- `flight_swaps` is in the Realtime publication (`0003_realtime.sql`).
- The seed has a swapped pair: `bri` and `edi` cross near Liverpool. Use this pair to test the chat.
- `swaps_select` shows a row only to the sender and the recipient of one of the two flights (`is_flight_party`).

These parts are not done:
- No app code calls `planSwap` or inserts a `flight_swaps` row.
- `buildViewerMessages` does not use `carriedMessageId`.
- The contract has no hook that reads `flight_swaps`. Thus `src/pages/Home.tsx` does not pass `swaps` to the map (see the TODO at line 170).
- Unsend is not disabled for a swapped flight.

### 5.2 Read the swaps
1. Add `useSwaps(flightIds: readonly string[]): Live<FlightSwapRow[]>` to the contract and to INTERFACE.
2. Select the rows where `flight_a` or `flight_b` is in `flightIds`.
3. Add the rows that Realtime inserts.
4. Change `at` from `bigint` to a number, the same as the other virtual times (INTERFACE §3.3).

### 5.3 Find and store a swap
Write `storeSwaps(newRecs: readonly FlightRec[])` in a new file `src/api/swaps.ts`. Do these steps for each new flight of kind `delivery` or `intercept`:

1. Get all of the flights of the conversation (`flights.conversation_id`).
2. Make `others`. Keep only the flights that agree with all of these conditions:
   - the kind is `delivery` or `intercept`;
   - the flight is in the air at `now()`;
   - the flight has no `flight_swaps` row;
   - the flight is not the new flight;
   - the `message_id` is not the `message_id` of the new flight.
3. Make `children`: all of the intercept flights of the conversation.
4. Call `planSwap(newFlight, others, children)`.
5. If the result is a row, insert it in `flight_swaps`.
6. If the insert gives `23505`, ignore it. Another swap took one of the two flights first.

Call `storeSwaps` after `createFlights` in `sendMessage`, `retryDeliveries` and `unsendMessage`.

Warning: Do not let a swap error stop a send or an unsend. Log the error. Do not show a toast.

The condition about `message_id` in step 2 is important. In a group, all deliveries of one message leave the same loft at the same time. Their closest approach is 0 km. Without this condition, sibling flights swap the same scroll and use their one swap. The intercept flights of one unsend also have the same `message_id`.

The decision is stored. Do not call `planSwap` again for a flight that has a swap row. Return flights and wild flights never swap.

### 5.4 Show the swapped message
1. Add `swaps` to `BuildViewerMessagesInput` in `src/api/derive.ts`. `useMessages` gives it from `useSwaps`.
2. For a received delivery, show the body of `carriedMessageId(rec, swap, otherRec)`.
3. Smudge the carried body with the damage of the flight that delivers it (`rec.flight`), not the damage of the other flight.
4. Show the label *"This pigeon seems to have swapped scrolls with another pigeon"*, with the `swap` icon. `swapCard()` in `src/copy/templates.ts` has the card text.
5. Do not show `near_label` to the recipient. The recipient must not learn the route of the pigeon of another user.
6. Do not change the receipts of the sender. The return pigeon still brings back "Seen ✓✓".

`fetchMessages` already gives the carried message, because both flights are in the same conversation. `can_read_message` lets the recipient read it.

Test the 1:1 crossing with care. A question and its reply fly in opposite directions, and each person gets their own message back. The viewer is the sender of the carried message. The chat must show it one time as a sent message and one time as a received scroll. Make sure that the chat does not show a duplicate or hide the received copy.

### 5.5 Disable unsend
1. In `src/pages/Conversation.tsx` (lines 164 and 197), a flight with a swap row is not a target.
2. In `unsendMessage`, select the `flight_swaps` rows of the targets before the first insert. Throw `invalid` if a target has a row.

`canIntercept` checks the time only. It cannot see swaps (INTERFACE §15 and the contract comment).

### 5.6 Map
1. In `src/pages/Home.tsx`, pass `swaps` from `useSwaps` to the map. Remove the TODO.
2. The director map (`/secrets/director`) can also show the swaps. This is optional.

### 5.7 Tests
1. Write unit tests for the `others` filter. Make sure that the filter removes sibling flights of the same message.
2. Write a unit test for the `23505` case in `storeSwaps`.
3. Write unit tests for `buildViewerMessages` with these swaps:
   - the swap is before the landing (the recipient sees the other message);
   - the swap is after the landing (the recipient sees the own message);
   - a 1:1 crossing (each person gets their own message back).
4. Add an e2e check: `bri` and `edi` can read the seeded `flight_swaps` row, and anon cannot.
5. Do a browser test with the seeded pair. Sign in as `bri` and as `edi`, and look at the chat and the map.

A live swap is rare. Two flights must pass within 3 km, and the chance is 15%. Do not wait for a live swap in the browser test.

## 6. Other open U2 work

`docs/TRACKER.md` lists the other open U2 tasks: 17 (jet lag in the flows), 12 (polish) and the removal of the two fallback files.

Open points of tasks 18 and 19 (breadcrumbs and eggs):
- Nobody saw the toasts "<name> followed the crumbs", "No pigeon came" and "The egg hatched! Mind the shell." in the browser. Test these toasts again.
- The test did not see the scatter button when the balance is less than 10.
- A lure that another tab inserts shows when its wild flight arrives by Realtime. The `lures` table has no channel in the client.

## 7. Known points
- The flights table has no clock world column. All clock worlds share the same flights.
- `canIntercept` checks the time only. It cannot see swaps. The caller checks `flight_swaps`.
- The client hides a message body until its flight arrives. RLS does not do this, because the clock is virtual.
