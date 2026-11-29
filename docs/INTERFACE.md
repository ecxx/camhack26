# CrossedWings: Interface Spec (U1 and U2)

This document lets two developers build the app in parallel. It follows the language rules in `CLAUDE.md`.

The TypeScript contract is `src/api/contract.ts`. This document explains it. If the two disagree, change both in the same pull request.

The schema is in `supabase/migrations/*.sql`. The migrations are already applied to the live database. Do not change them for this contract. Migration `0010_upgrades.sql` (task 21, section 11.1.2) is new. It is not on the live database until the user applies it.

## 1. Purpose and ownership

Each developer builds one side and calls the other side through the contract. A function in `contract.ts` has one owner. The owner replaces the stub body. The signature does not change without a change to this document.

| Module | Owner | Consumers |
|---|---|---|
| `src/engine` | U1 | U2 (`buildFlight` through `planFlight`), `src/map`, `scripts/` |
| `src/map` (multi-pigeon map, director panel) | U1 | `src/pages` (U2 pages mount the map) |
| `src/clock` | U1 | all code |
| `scripts/` (seed, seed search) | U1 | the demo |
| `src/api/contract.ts` (row conversion and types) | both | both |
| `src/api` queries and hooks (this spec, sections 4 to 11) | U2 | U1 map, U2 pages |
| `src/api/openMeteo.ts` | U1 | `planFlight` |
| `src/pages` (chat, inbox, onboarding) | U2 | the user |
| `src/pages/Director.tsx`, `src/pages/Tracker.tsx` | U1 | the user |
| `supabase/migrations` | U2 | both |

Three data flows cross the line:
- The U1 map reads flights from the U2 hooks `useMyFlights`, `usePigeons`, `usePigeonsByIds` and `useUsers`.
- The U2 send flow calls the U1 functions `planFlight`, `planReturnFlight` and `planInterceptFlight`.
- The U2 pigeon list calls the U1 function `derivePigeonStatus`.

The functions with owner U1 in `contract.ts` do not touch the database. This keeps the engine pure. U2 does all inserts and selects, except for `getTracker`.

## 2. Rules for both sides

1. Read time only through `now()` or `realNow()` from `src/clock`. Lint blocks `Date.now()` and `new Date()`.
2. Use `realNow()` only for weather. Use `now()` for all stored times.
3. Store virtual time as integer milliseconds. `now()` is a fraction when the clock multiplier is not 1. Use `toVirtualMs()` before each insert. Postgres rejects a fraction in a `bigint` column.
4. Never update a flight row. The table has no UPDATE policy. State that changes goes in an append-only table.
5. Never delete a row. Realtime does not filter DELETE events by RLS.
6. After a unique violation (Postgres code `23505`), treat the insert as a success. Then select the row that won. Never keep the local copy. Two clients compute different flights for the same key.
7. Use the row from the database after each insert. Float columns lose precision (section 3.3).
8. Use `ContractError` for all errors that leave a contract function. Section 13 lists the codes.
9. Do not read a message body before the flight that carries it lands. RLS allows an early read. The UI must not show it.
10. A client creates ids with `newId()`. The client sets the flight id before it plans the flight. The engine uses the id as the default seed.

## 3. DB row and engine type conversion

### 3.1 Functions

Both functions are in `src/api/contract.ts`. They are complete. Both sides use them.

```ts
flightFromRow(row: FlightCoreRow): Flight
flightMetaFromRow(row: FlightRow): FlightMeta
flightRecFromRow(row: FlightRow): FlightRec          // { flight, meta }
flightToInsert(flight: Flight, extra?: FlightInsertExtra): FlightInsert
insertExtraFromMeta(meta: FlightMeta): FlightInsertExtra
pigeonSpecFromRow(row: PigeonRow): PigeonSpec
```

`FlightCoreRow` is a flight row without `message_id`, `created_by`, `conversation_id` and `created_at`. This is the shape that `get_tracker` returns. A full `FlightRow` also works.

`flightToInsert` checks the DB constraints before the insert:
- `wild` flights have no pigeon. All other kinds have a pigeon.
- `caughtAt` and `catchKm` are only for `intercept` flights.
- `arrivesAt` is not before `departsAt`.
- The path has at least one point.

A failed check throws `ContractError('invalid')`.

`flightToInsert` does not set `created_by` unless `extra.createdBy` is set. In the browser the DB sets it with `auth.uid()`. The seed script uses the service role. It must set `createdBy`.

### 3.2 Column list

The engine `Flight` type has 17 fields. The `flights` table has 27 columns. The two functions convert in both directions.

| DB column | Engine `Flight` field | Difference |
|---|---|---|
| `id` | `id` | None. A uuid string. |
| `kind` | `kind` | None. Same four values. |
| `pigeon_id` | `pigeonId` | `null` in both. `null` only for `wild`. |
| `seed` | `seed` | None. |
| `path` | `path` | jsonb array of `[lng, lat]`. Same shape as `LngLat[]`. |
| `timeline` | `timeline` | jsonb array of `Segment`. The keys stay camelCase inside the JSON (`durMs`, `kmPerMs`, `startKm`). |
| `departs_at` | `departsAt` | `bigint` to `number`. |
| `arrives_at` | `arrivesAt` | `bigint` to `number`. For a lost flight, this is the time of the loss. |
| `outcome` | `outcome` | None. `delivered` or `lost`. |
| `distance_km` | `distanceKm` | `real` (float4). |
| `payload_mult` | `payloadMult` | `real` (float4). |
| `rain_mm` | `rainMm` | `real` (float4). |
| `damage` | `damage` | `real` (float4). |
| `caught_at` | `caughtAt?` | `null` in the row. Absent in the engine value. |
| `catch_km` | `catchKm?` | `null` in the row. Absent in the engine value. |
| `parent_flight_id` | `parentFlightId?` | `null` in the row. Absent in the engine value. |
| `upgrades` | `upgrades?` | `text[]` to `UpgradeKind[]`. Added by migration `0010`. The default is `'{}'`. `flightFromRow` always gives a sorted list that has only known kinds. `flightToInsert` omits the column when the list is empty, so the app also works before the migration. |

`flightFromRow` omits the three optional fields when the column is `null`. `flightToInsert` writes `null` for an absent field. The engine type also allows `null` for these fields. Both mean "no value". For an `intercept` flight, an absent `caughtAt` means that the target escaped.

These columns are not in the engine `Flight` type. They go in `FlightMeta`:

| DB column | `FlightMeta` field | Notes |
|---|---|---|
| `conversation_id` | `conversationId` | `null` for `wild` flights and for returns of a flight that has no conversation. |
| `message_id` | `messageId` | The delivery message. For an `intercept` flight: the system message. `null` for `return` and `wild`. |
| `from_user` | `fromUser` | `null` for `wild`. |
| `to_user` | `toUser` | The recipient. For `return`: the original sender (section 7.3). |
| `created_by` | `createdBy` | Needed by the seed script. RLS checks it. |
| `origin_lat`, `origin_lng` | `origin` | One `[lng, lat]` point. Note the order: the DB names are lat first, the point is lng first. |
| `dest_lat`, `dest_lng` | `dest` | Same as `origin`. |

`created_at` (the real timestamp, `timestamptz`) is in neither type. Do not use it for flight logic.

### 3.3 Mismatches that need care

1. **The engine type lacks nine columns.** These are `conversation_id`, `message_id`, `from_user`, `to_user`, `created_by`, the four origin and dest columns. The functions keep them in `FlightMeta`. The hooks return `FlightRec` (`{ flight, meta }`).
2. **Origin and dest are not in the engine type.** The default is the first and last point of `path`. A return that starts at a catch point has its own origin. The caller can set `extra.origin` and `extra.dest`.
3. **Virtual time can be a fraction.** `now()` is `anchorVirtual + (realNow() - anchorReal) * mult`. At a multiplier of 600 the result has a fraction. `flightToInsert` rounds `departs_at`, `arrives_at` and `caught_at`. U2 must round `sent_at`, `fed_at`, `read_at`, `typing_pings.at`, `seed_spend.at` the same way.
4. **`real` columns are float4.** The columns `payload_mult`, `rain_mm`, `damage`, `distance_km` and `pigeons.base_speed_kmh` have about 7 digits. A flight that the client computed is slightly different from the same flight that is read back. Use the read-back row for display. The timeline keeps full precision because it is jsonb.
5. **`TECH.md` shows `dur_ms` in the timeline.** The code stores the engine `Segment` as is (`durMs`). The code is the truth.
6. **`TECH.md` lists the `seed_spend` kind `food`.** The SQL check allows `feed`, `breadcrumbs` and `upgrade`. The SQL is the truth.
7. **A tracker row is smaller.** `get_tracker` removes three columns. It returns `created_at`. Use `flightFromRow` for it. Do not use `flightMetaFromRow` for it.
8. **Unique key.** `(parent_flight_id, kind)` is unique. One `return` for each parent. One `intercept` for each target. A second insert gives `23505`.
9. **A message row is not visible to the recipient at insert time.** `can_read_message` needs the delivery flight. The recipient receives no Realtime event for the message. The recipient does get an event for the flight. Section 12 gives the rule.

## 4. Types and conventions of the contract

- Row types (`UserRow`, `PigeonRow`, `ConversationRow`, `MessageRow`, `FlightRow` and others) match the migrations. They use snake_case.
- Flights use the engine types. The hooks return `FlightRec`.
- A hook is a plain function. It returns `Live<T>`: `{ data, loading, error, refetch }`.
- A hook fetches again on each Realtime subscribe and on `visibilitychange` to `visible`.
- With no Supabase client (`isOnline` is false), a hook returns `error.code = 'offline'`. A function throws the same error.
- A stub throws `not implemented: <name> (owner U1|U2)`. The owner replaces the body.

## 5. Auth and profiles (owner U2)

Serves TECH.md section 9 (auth) and section 3 (`users`).

| Function | Description | Called by | Errors |
|---|---|---|---|
| `useSession()` | Returns `{ userId, profile, loading, error }`. `profile` is `null` until onboarding is done. | all pages, the map | none |
| `signInWithPassword(email, password)` | Signs in a demo account. Returns the profile. For the user switch menu. | the debug menu | `forbidden` for a wrong password |
| `signInWithUsername(username, password)` | Signs in with a username and a password. The email is `<username>@pigeonpost.test` (trimmed, lower case). Returns the profile. The demo accounts and the accounts made with `signUpWithPassword` have a password. | the login form (onboarding page), the debug menu | `invalid` for an empty field. `forbidden` for a wrong username or password. |
| `signUpAnonymous(input)` | Calls `signInAnonymously`. Inserts the `users` row. Then calls `createStarterFlock`. Returns the profile and the pigeons. | not used now (kept for the contract) | `username_taken` on `23505`. `network` on a sign-in error. |
| `signUpWithPassword(input)` | Takes `OnboardingInput` and `password`. Calls `signUp` with the email `<username>@pigeonpost.test` and the password. Inserts the `users` row. Then calls `createStarterFlock`. Returns the profile and the pigeons. The new account can sign in again with `signInWithUsername`. | onboarding page | `invalid` for a bad username, a short password or `weak_password`. `username_taken` for an email that exists or a `23505` on the username. `network` for other errors, and when email confirmation is on. |
| `isUsernameAvailable(username)` | Returns `true` if no user has the username (case-insensitive) and no auth user has its email. It calls the RPC `username_available` (migration `0008`). It works without a session. | onboarding page (the name step) | `invalid` for a username that breaks the name rules. `offline` with no client. `network` if the RPC fails. |
| `signOut()` | Ends the session. | the debug menu, the logout button | none |
| `isAnonymousSession()` | Returns `true` if the current session is an anonymous account. An anonymous account has no password, so a sign-out loses it. | the logout button | none |
| `geocodePlace(query)` | Returns up to 5 places for the home pin. Returns `[]` for no result. | onboarding page | `network` |
| `getUsers(ids)` and `useUsers(ids)` | Return the `users` rows for the ids. Unknown ids are not in the result. | pages, the map | `network` |
| `searchUsers(prefix)` | Returns up to 10 users with a username that starts with the prefix. | new chat page | `network` |

`OnboardingInput` is `{ username, homeLat, homeLng, homeLabel, tz }`. The username has 2 to 24 characters. It must match `USERNAME_PATTERN` (`/^[A-Za-z0-9_-]+$/`), because it is part of the email. The password has at least `PASSWORD_MIN` characters (6). `PASSWORD_MIN` must be the same as "Minimum password length" in the Supabase dashboard (task S20). The UI sets `tz` from `Intl.DateTimeFormat().resolvedOptions().timeZone`.

Demo passwords: `harriet` (the director) uses the secret `DEMO_PASSWORD`. The other demo accounts use their username as the password (for example `callum` / `callum`).

If the `users` insert fails after the sign-in, the session stays. The next call of `signUpAnonymous` must reuse the session. It must not sign in again.

`signUpWithPassword` looks at the session first. These are the rules:
- No session: call `signUp`.
- A session with the email of the username: an earlier attempt failed after the sign-up. Use this session.
- Any other session: call `signOut`. Then call `signUp`.

If the `users` insert gives `username_taken`, `signUpWithPassword` calls `signOut`. The auth user stays with no profile. Nobody can sign in to it.

"Confirm email" must be off in Supabase (task S20). If it is on, `signUp` gives no session and the function throws `network`.

## 6. Pigeons (owner U2, status rule owner U1)

Serves TECH.md section 2.4 (status), section 3 and section 8.6.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `usePigeons(ownerId?)` | Returns the pigeons of an owner. The default is me. | pages, the map | `network` |
| `getPigeons(ids)` and `usePigeonsByIds(ids)` | Return the `pigeons` rows for the ids, of all owners. Unknown ids are not in the result. | the map (names of the pigeons in `useMyFlights()`) | `network` |
| `createStarterFlock()` | Inserts 2 starter pigeons. Does not insert a pigeon if the user has pigeons. RLS allows at most 4 for each owner. | `signUpAnonymous` | `forbidden` over the cap |
| `usePigeonStatuses()` | Returns my pigeons with a derived `PigeonStatus` and the id of the flight that sets the status. | pigeon picker, compose | none |
| `derivePigeonStatus(pigeonId, flights, nowMs)` | Pure. Returns `home`, `outbound`, `waiting`, `returning`, `incoming` or `retired`. | `usePigeonStatuses` | none |
| `marriedPigeonIds(flights)` and `marriageSlots(pigeonIds, flights)` | Pure. Give the pigeons that married on a delivery, and the number of deliveries of one send that can end in a marriage. | `sendMessage`, `retryDeliveries` | none |
| `feedPigeon(pigeonId)` | Sets `fed_at` to `now()`. Inserts a `seed_spend` row of kind `feed`. | pigeon page | `invalid` if the balance is too low |
| `renamePigeon(pigeonId, name)` | Updates `name`. The owner can update only `name`, `fed_at` and `skin`. | pigeon page | `forbidden` |

Rules for `derivePigeonStatus` (owner U1):
- `flights` holds all flights with this `pigeonId`, in any state.
- A `delivery` or `intercept` in progress gives `outbound`.
- A `delivery` that landed with no `return` gives `waiting`.
- A `delivery` that was lost with no `return` also gives `waiting`.
- A `delivery` that ended in a marriage (`isMarried`) gives `retired` from `arrivesAt`. This status does not change. If an interceptor caught the delivery first, the marriage did not occur.
- A `return` in progress gives `returning`.
- A `wild` flight in progress gives `incoming`.
- Other cases give `home`.
- A target that an `intercept` flight caught ends at `caughtAt`. Use `effectiveEnd`.

The server does not pick the starter pigeons. U2 picks 2 personalities and sets `fed_at` to `round(now())`. The default speed is 80 km/h.

## 7. Flights

### 7.1 Data (owner U2)

Serves TECH.md section 2.1, section 3.1 and section 9 (Realtime).

| Function | Description | Called by | Errors |
|---|---|---|---|
| `createFlight(flight, extra)` | Inserts one flight. On `23505`, selects the winner and returns it. Returns a `FlightRec` from the database. | `ensureReturnFlight`, `createFlights`, seed script | `forbidden` on an RLS refusal. `invalid` from `flightToInsert`. |
| `createFlights(items)` | Inserts several flights in one request. All or none. Same `23505` rule. | `sendMessage`, `unsendMessage` | same |
| `useMyFlights()` | Returns every flight that RLS allows me to read. Sorted by `departsAt`. Live. | the U1 map, `usePigeonStatuses`, `useMessages` | `network` |
| `useConversationFlights(conversationId)` | Returns the flights of one conversation. A filter over the store of `useMyFlights`. | chat page | `network` |
| `useSwaps(flightIds)` | Returns the `FlightSwapRow[]` where `flight_a` or `flight_b` is in `flightIds`. Live (Realtime `INSERT`). `at` is a number (virtual ms). | `useMessages`, chat page, `Home` map | `network` |
| `useFlight(flightId)` | Returns one flight, or `null`. | tracker link, selection | `network` |

`useMyFlights` returns more than my own flights. RLS also lets me read all flights of my conversations. In a group, this includes the flights to other members. The map can show them. The inbox must use only the flights where `meta.toUser` is me.

### 7.2 Plan functions (owner U1)

These functions use the engine and Open-Meteo. They do not touch the database. Each returns a complete `Flight` with the id of the input.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `planFlight(input)` | Builds a delivery flight. Gets the weather (fixture fallback). Calls `buildFlight`. | `sendMessage` | never rejects for a weather error |
| `planReturnFlight(input)` | Builds a return flight on the reversed and sliced path of the parent. The seed is `hash(parent.id + 'return')`. | `ensureReturnFlight` | none |
| `planInterceptFlight(input)` | Builds an intercept flight on the path of the target with `speedMult` 1.25. Calls `solveCatch` once. Sets `caughtAt` and `catchKm`. | `unsendMessage` | none |
| `planWildFlight(input)` | Builds a wild flight. See section 7.2.1. | breadcrumb flow | none |
| `wildPersonality(lureId)` | Pure. Gives the personality of a wild pigeon. | the landing of a wild pigeon | none |
| `hatchPersonality(eggId, parentPersonality)` | Pure. Gives the personality of a chick. It is the personality of the parent with a probability of 80%. | the hatch of an egg | none |
| `canIntercept(target, nowMs)` | Pure. `true` if the target is not landed, not lost and has no swap. Uses `UNSEND_CUTOFF_MS`. | `unsendMessage`, the unsend button | none |
| `isPigeonJetLagged(pigeonId, recs, tzByUser, departsAt)` | Pure. `true` if the last delivered `delivery` flight of the pigeon crossed at least 2 h of UTC offset and `departsAt` is before the end of the jet lag. `recs` is a `FlightRec[]`. `tzByUser` maps a user id to an IANA time zone. | `sendMessage`, `ensureReturnFlight`, `unsendMessage` | none |
| `upgrades?: UpgradeKind[]` in `PlanDeliveryInput`, `PlanReturnInput` and `PlanInterceptInput` | Additive. The planner gives the list to `buildFlight`, and the flight stores it in `flight.upgrades`. `planWildFlight` has no upgrades. | `sendMessage`, `retryDeliveries`, `unsendMessage`, `ensureReturnFlight` | none |
| `planSwap(newFlight, others, children)` | Pure. Compares a new flight with `others`. Returns a `FlightSwapRow` (`flight_a < flight_b`, `at`, `near_label`) or `null`. The roll is `makeRng(swapSeed, 'swap')`. The seed comes from the two flight ids, so the result is the same for the pair in any order. | `sendMessage`, `unsendMessage` | none |
| `carriedMessageId(rec, swap, otherRec)` | Pure. Returns `otherRec.message_id` if `swap && swap.at < rec.arrives_at`. Else it returns `rec.message_id`. | the inbox, the message view | none |

Input of `planSwap`: `newFlight` is the flight that the caller just planned. `others` are the flights of the same conversation that are in the air, of kind `delivery` or `intercept`. Do not pass a flight that has a `flight_swaps` row (a flight can swap one time only). `children` are the `intercept` flights of the new flight and of `others`.

Rules for the swap, for U2:
1. Plan the new flight with `planFlight` or `planInterceptFlight`.
2. Call `planSwap`. Use `storeSwaps` (in `src/api/swaps.ts`) to get `others` and to insert the row.
3. Insert the new flight first. Insert the `flight_swaps` row second. The row has foreign keys to both flights.
4. Do not call `planSwap` again for a flight that has a swap row. The row is the decision.
5. Use `carriedMessageId` to find the message that a recipient reads. Show the message only after the flight lands.
6. Pass the `flight_swaps` rows to `MultiFlightMap` in the optional `swaps` prop. The map shows an icon at the swap point.
7. Disable unsend on a flight that has a swap row (`canIntercept` cannot see swaps).

`storeSwaps(newRecs)` runs after `createFlights` in `sendMessage`, `retryDeliveries` and `unsendMessage`. It keeps in `others` only the flights that agree with all of these conditions:
- The kind is `delivery` or `intercept`.
- The flight is in the air at `now()`.
- The flight has no `flight_swaps` row.
- The flight is not the new flight.
- The `message_id` is not the `message_id` of the new flight. Sibling deliveries of a group and the intercept flights of one unsend have the same `message_id`.

If the insert gives `23505`, `storeSwaps` ignores it. A swap error never fails a send or an unsend. `storeSwaps` writes the error to the console and shows no toast.

Input of `planFlight`: `{ id, pigeon: PigeonSpec, origin, dest, departsAt, chars, jetLagged?, canMarry? }`. The caller builds `PigeonSpec` with `pigeonSpecFromRow`.

Rules for `canMarry` (TECH.md section 7):
1. The default is `false`. Then the pigeon cannot marry on the flight.
2. The send flow gets the number of marriage slots from `marriageSlots`. A slot is a pigeon above `MARRIAGE_MIN_PIGEONS - 1` (3 - 1 = 2) pigeons that are not retired.
3. If there are no slots, the send flow sets `canMarry` to `false`.
4. If a group send gives more marriages than slots, the send flow plans the extra deliveries again with `canMarry: false`. It keeps the flight ids.
5. If the read of the slots fails, the send flow uses 0 slots. The send does not fail.

`planReturnFlight` and `planInterceptFlight` also accept the optional `jetLagged?` (same meaning). The caller calls `isPigeonJetLagged` for the pigeon and passes the result. A jet-lagged flight has 0.7 times the speed and twice the stall rate. The flows get the value from `pigeonJetLagged(pigeonId, departsAt, known)` in `src/api/jetlag.ts`. This helper loads the latest delivered deliveries of the pigeon and the `tz` of their users. A failed request gives `false`.

#### 7.2.1 Wild flights and eggs

Input of `planWildFlight`: `{ id, ownerHome, departsAt }`. `ownerHome` is `[lng, lat]` of the loft.

- The flight has `kind = 'wild'` and `pigeonId = null`.
- The start is a random point 20 to 80 km from the loft. The RNG stream is `makeRng(id, 'wild')`.
- The flight uses the normal engine, with events. It can be lost to a hawk.
- Use the same uuid for the `lures` row and for the flight. Then the personality of the flight is `wildPersonality(lure id)`.
- Set the meta of the flight: `toUser` = me, `fromUser` = `null`, `conversationId` = `null`, `createdBy` = me.

Insert order for a breadcrumb lure:
1. Call `spendSeeds('breadcrumbs', …)`.
2. Insert the `wild` flight.
3. Insert the `lures` row with `flight_id` set to the flight.

`scatterBreadcrumbs()` does these steps (section 11.1.1).

`lures_insert` checks that the `wild` flight exists and that `to_user = auth.uid()`. The `flights_insert` policy needs `created_by = auth.uid()`, `to_user = auth.uid()` and `from_user` null for a `wild` flight. No migration is necessary.

When the flight lands, create the pigeon with `source = 'wild'`, `lure_id` and `personality = wildPersonality(lure id)`. When an egg hatches, create the chick with `source = 'egg'`, `egg_id`, `parent_id` and `personality = hatchPersonality(egg id, parent personality)`.

### 7.3 Return flight values

The caller of `ensureReturnFlight` must set these values on the insert:

| Column | Value |
|---|---|
| `kind` | `return` |
| `pigeon_id` | The pigeon of the parent. RLS checks this. |
| `parent_flight_id` | The parent. For a caught target: the target. For the chaser: the `intercept` flight. |
| `from_user` | The recipient of the parent. |
| `to_user` | The sender of the parent. `seed_balance` counts only returns with `to_user` = me. |
| `conversation_id` | The conversation of the parent. |
| `message_id` | `null` |
| `departs_at` | Normal: `min(read_at, parent.arrivesAt + RETURN_WAIT_MS)`. Caught: `caughtAt`. Lost: `arrivesAt` of the parent. |

## 8. Conversations and messages (owner U2)

Serves TECH.md section 2.2, section 8.4 and section 8.7.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `useConversations()` | Returns my conversations with members and the time of the last message. | inbox page | `network` |
| `useConversation(id)` | Returns one conversation with members, or `null`. | chat page | `network` |
| `findOrCreateDirect(otherUserId)` | Returns the 1:1 conversation. Creates it if it does not exist. | new chat page | `invalid` for my own id |
| `createGroup({ title, memberIds })` | Creates a group. 2 or 3 other members. | new chat page | `invalid` over `MAX_GROUP_MEMBERS` |
| `sendMessage(input)` | Sends a message (section 8.1). | compose box | `not_enough_pigeons`, `invalid`, `forbidden`, `network` |
| `retryDeliveries(messageId, pigeonByRecipient)` | Repeats the flight steps for a message that has no flights. | compose box | same |
| `useMessages(conversationId)` | Returns `ViewerMessage[]` for the viewer (section 8.2). | chat page | `network` |
| `useRouteWind(origin, dest)` | Returns the mean tailwind in km/h from `origin` to `dest`. A headwind is negative. It gets the weather one time for each route. The value is 0 until the weather loads. | compose box | none |
| `routeTailKmh(origin, dest, weather, realMs)` | Pure. The calculation of `useRouteWind`. | `useRouteWind` | none |
| `estimateEta({ distanceKm, chars, baseSpeedKmh, fedAt, nowMs, tailKmh, personality })` | Pure. The ETA in the compose box. Set `tailKmh` from `useRouteWind`. Call it on each key press. It does not get the weather again. | compose box | none |

### 8.1 Steps of `sendMessage`

1. Check the body (1 to 280 characters) and `pigeonByRecipient`. It needs one `home` pigeon for each other member.
2. Insert the message. `sent_at` is `toVirtualMs(now())`. `sender_tz` is my `tz`.
3. For each other member, call `planFlight`. The origin is my home. The destination is the home of the member.
4. Insert all flights with one call of `createFlights`. Set `kind` to `delivery`, `messageId`, `conversationId`, `fromUser` and `toUser`.
5. Return the message and the flights from the database.

The insert of the message and the insert of the flights are two requests. The schema has no function that does both. If step 4 fails, the message row stays. The sender sees it. The error holds the message id in `cause`. The UI calls `retryDeliveries`.

A new conversation also needs two steps. Insert the conversation. Then insert all member rows, with a row for me. RLS allows only the creator to insert members.

### 8.2 Rules of `useMessages`

- A sent message is always in the list. `sortKey` is `sent_at`.
- A received message is in the list only if all of these are true:
  - The delivery flight to me has `outcome = 'delivered'`.
  - `now() >= arrivesAt`.
  - No `intercept` flight with `caughtAt` set has this flight as parent.
- `sortKey` of a received message is `arrivesAt` of my flight.
- `replyPlaceholder` is `true` if `reply_to` is set and the replied message is not in my list.
- Each sent message holds one `Receipt` for each other member (section 8.3).
- The UI shows the "sent at" stamp from `sent_at` and `sender_tz`.
- A system message arrives with its `intercept` flight. It is in the list of a recipient only if the target escaped.
- A received message comes from one delivery flight to me. The list can hold the same message two times: one time as sent and one time as received (see section 8.2.2).

#### 8.2.2 Scroll swaps

Serves TECH.md section 8.9.

- `useMessages` reads the swaps with `useSwaps` and gives them to `buildViewerMessages` in the optional `swaps` input.
- For a received delivery, the message is `carriedMessageId(rec, swap, otherRec)`. If the swap is before the landing, the recipient reads the message of the other flight.
- `body` is the carried message, damaged by the rain of my own flight (`rec.flight`).
- `ViewerMessage.swap` is `{ at, own }` when the carried message is not the message of my flight. Otherwise it is absent or `null`. `own` is `true` when I sent the carried message.
- The UI shows the label *"This pigeon seems to have swapped scrolls with another pigeon"*, with the `swap` icon. If `own` is `true`, it also shows `swapCard()`.
- `near_label` is not in `ViewerMessage`. The recipient must not learn the route of the pigeon of another user.
- The receipts of the sender do not change.
- In a 1:1 crossing, the carried message can be a message that I sent. The list holds it two times: one sent message and one received scroll. The two items have the same `message.id`. Use `direction` and `flight` to make a key.

#### 8.2.1 Rain damage

Serves TECH.md section 8.8.

- Show `ViewerMessage.body`. Do not show `message.body`.
- For a received message, `body` is `smudge(message.body, flight.damage, flight.seed)`. The flight is my delivery flight.
- `ViewerMessage.rain` is a `RainDamage` if the rain changed the text. Otherwise, it is `null`.
- `RainDamage` has the damaged `body`, the `damage`, the first rain `label` of the timeline and `dropped`.
- `dropped` is `true` when the pigeon dropped part of the scroll (event `dropped`). Copy: *"arrived with bits missing"*.
- For a sent message, `body` is `message.body` and `rain` is `null`.
- The sender sees the damaged copy of each member in `receipts[member].rain`. This field is set only when the state is `seen` or `delivered`. Copy: *"Your message arrived a bit soggy 💧"*.
- Each member has a different flight. Thus, each member gets a different copy.
- `rainDamage(body, flight)` is pure. Do not store the damaged text.

### 8.3 Receipts

Serves TECH.md section 8.1.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `deriveReceipt({ delivery, returnFlight, readAt, nowMs })` | Pure. Returns a `Receipt`. | `useMessages` | none |
| `rainDamage(body, flight)` | Pure. Returns the `RainDamage` of one copy, or `null` if the rain did not change the text. | `useMessages` | none |
| `markRead(flightId)` | Inserts a `flight_reads` row. On `23505`, selects the row and returns it. | chat page, when the message is shown | `forbidden` if I am not the recipient |
| `ensureReturnFlight(parentFlightId)` | Creates the return when it is due. Returns `null` if not due. On `23505`, selects the winner. | `useReturnSweeper`, chat page | `forbidden`, `network` |
| `useReturnSweeper()` | A hook for the app root. Calls `ensureReturnFlight` for each due flight. | the app root | none |

States of `Receipt.state`:

| State | Description |
|---|---|
| `in_flight` | The return did not land. The sender sees nothing yet. |
| `seen` | The return landed and `read_at <= return.departsAt`. |
| `delivered` | The return landed and the message was not read in time. |
| `lost` | The delivery was lost. The pigeon limped home. |
| `married` | The pigeon married on the way and retired. There is no return flight. |
| `intercepted` | An interceptor caught the delivery. |

The sender must not learn the result before the return lands. `deriveReceipt` returns `in_flight` until `returnFlight.arrivesAt <= nowMs`.

A married delivery has no return. Thus `deriveReceipt` returns `married` from `delivery.arrivesAt` (the time of the marriage). If an interceptor caught the delivery first, the normal rules apply.

A return flight is due in these cases:
1. The recipient read the message. The recipient client creates the return.
2. Nobody read it and `now() > arrivesAt + RETURN_WAIT_MS`. The sender client creates the return.
3. The delivery was lost. The sender client creates the return. A married delivery has no return.
4. An interceptor caught the target. The sender client creates a return for the target and one for the chaser.

## 9. Interception (owner U2 for the steps, owner U1 for the planning)

Serves TECH.md section 8.3.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `unsendMessage({ messageId, targets })` | Unsends a message (steps below). | unsend sheet | `invalid`, `forbidden`, `network` |

Steps:
0. Select the `flight_swaps` rows of the targets. Throw `invalid` if a target has a row. A swapped flight cannot be chased. Do this before the first insert.
1. For each target, check `canIntercept(flight, now())`. Check that the pigeon is `home`.
2. For each target, call `planInterceptFlight`. Do this before the first insert. If a plan fails, nothing is written.
3. Insert one system message. Set `is_system` to `true`, `reply_to` to the original, and the body to *"please ignore my last message"*.
4. Insert the intercept flights with `createFlights`. Set `kind` to `intercept` and `parentFlightId` to the target. Set `messageId` to the system message. Set `fromUser` to me. Set `toUser` to the recipient of the target.
5. Call `storeSwaps` for the new intercept flights. A swap error does not fail the unsend.
6. Return the system message and the flights.

Nothing updates the target flight. The effective end of the target is the `caughtAt` of its interceptor. The engine function `effectiveEnd` computes it. The map and `useMessages` use this function.

The recipient of a caught flight sees only a teaser: *"A message to you was intercepted near Stevenage."* U2 builds the teaser from the `intercept` flight. It does not show the body.

## 10. Typing pings (owner U2)

Serves TECH.md section 8.2.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `sendTypingPing(conversationId)` | Inserts a `typing_pings` row. A real-time throttle of `TYPING_PING_THROTTLE_MS` applies. A throttled call sends nothing and resolves. | compose box, on key press | `network` (ignore in the UI) |
| `useTypingIndicator(conversationId)` | Returns the newest ping of another member that already arrived. Returns `null` if none. | chat page | `network` |

A ping becomes visible at `at + distance / TYPING_PING_SPEED_KMH`. The distance is the straight line between the two homes. Use `haversineKm` from the engine. Do not use the wind.

The hook subscribes to `typing_pings` with the filter `conversation_id=eq.<id>`. The indicator stays until the next ping arrives, or for `max(5 virtual minutes, 8 real seconds)`.

## 11. Seeds, tracker, map, clock

### 11.1 Seeds (owner U2)

Serves TECH.md section 8.6.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `getSeedBalance()` | Calls the RPC `seed_balance()`. | `useSeedBalance` | `network` |
| `useSeedBalance()` | Returns the balance. Fetches again when a flight arrives and when a return lands. | header, pigeon page | `network` |
| `spendSeeds(kind, amount)` | Inserts a `seed_spend` row. | `feedPigeon`, `scatterBreadcrumbs` | `invalid` if the balance is too low |

The balance is derived. It is the sum of `ceil(distance_km / 10)` over my landed return flights, plus my `seed_grants`, minus my spend. Do not store a counter.

### 11.1.1 Breadcrumbs and eggs (owner U2)

Serves TECH.md section 8.6. The code is in `src/api/lures.ts` and `src/api/eggs.ts`. The contract re-exports it.

New row types: `LureRow` and `EggRow`. New constants: `EGG_MILESTONE_DELIVERIES` (5), `EGG_HATCH_MS` (4 h), `MARRIAGE_MIN_PIGEONS` (3) and `MARRIAGE_EGG_MILESTONE` (1000).

| Function | Description | Called by | Errors |
|---|---|---|---|
| `scatterBreadcrumbs()` | Spends `BREADCRUMB_COST_SEEDS`, plans a wild flight, inserts the flight, then inserts the `lures` row. Returns `{ lure, flight }`. | `/loft` | `invalid` if the balance is too low. Then the function inserts no row. |
| `useLures()` | Returns my lures with their wild flights (`LureView[]`). The newest lure is first. | `/loft`, `useLureSweeper` | `network` |
| `lureState(flight, nowMs)` | Pure. Returns `out` until the wild flight lands. Then it returns `arrived` or `lost`. | `/loft`, `useLureSweeper` | none |
| `wildPigeonName(lureId)` | Pure. Picks a name from `WILD_NAMES` with a hash of the lure id. All tabs pick the same name. | `wildPigeonInsert` | none |
| `wildPigeonInsert(lure, flight, ownerId)` | Pure. Gives the `pigeons` row of a wild pigeon. | `useLureSweeper` | none |
| `useLureSweeper(opts?)` | Inserts the wild pigeon of each lure that landed `delivered`. Calls `onArrived` and `onLost`. | `Shell` | logs errors, does not throw |
| `useEggs()` | Returns my eggs. The egg with the first `hatch_at` is first. Live (Realtime `INSERT` on `eggs`). | `/loft`, `useEggSweeper` | `network` |
| `deliveryCounts(recs, pigeonIds, nowMs)` | Pure. Counts the delivered `delivery` flights of each pigeon. | `/loft`, `useEggSweeper` | none |
| `eggsToLay(pigeons, counts, eggs)` | Pure. Gives the eggs to lay now. | `useEggSweeper` | none |
| `marriageEggsToLay(pigeons, flights, eggs, nowMs)` | Pure. Gives the marriage eggs to lay now. | `useEggSweeper` | none |
| `eggInsert`, `chickName`, `chickInsert`, `unhatchedEggs` | Pure. Give the `eggs` row, the name of the chick, the `pigeons` row of the chick, and the eggs that have no chick. | `useEggSweeper`, `/loft` | none |
| `useEggSweeper(opts?)` | Lays the eggs and hatches the chicks. Calls `onHatched`. | `Shell` | logs errors, does not throw |

Rules for breadcrumbs:
1. Use one new uuid as the flight id and as the lure id.
2. Insert the rows in this order: `seed_spend`, `flights` (`kind = 'wild'`), `lures`.
3. The pigeon of a lure gets `source = 'wild'`, `lure_id`, `personality = wildPersonality(lure id)`, `fed_at` = the arrival time and the speed 80 km/h.
4. A lost wild flight gives no pigeon. The seeds do not come back.
5. The UI shows a lure in the air with the status "Breadcrumbs out". It does not show the position, the route, the ETA or the events.

Rules for eggs:
1. A delivery counts if its end (`flightEndInfo`) is `delivered` and is not after `now()`. A delivery that an interceptor caught does not count.
2. The milestone is `floor(count / EGG_MILESTONE_DELIVERIES)`. The sweeper lays an egg for this milestone only. It does not lay an egg for an earlier milestone.
3. The sweeper does not lay an egg if the pigeon has an egg with this milestone or a higher milestone. A marriage egg does not count for this rule.
4. `hatch_at` is `laid_at + EGG_HATCH_MS`.
5. A pigeon that married on a delivery sends one egg home. The sweeper lays it at the marriage time or later, with `milestone = MARRIAGE_EGG_MILESTONE`. A delivery that an interceptor caught first does not give this egg.
6. At `hatch_at`, the sweeper inserts the chick: `source = 'egg'`, `egg_id`, `parent_id`, `personality = hatchPersonality(egg id, parent personality)`, the name "<parent> Jr." and `fed_at = hatch_at`.

Rules for the two sweepers:
- Mount them one time, in `Shell`.
- Treat `23505` as success. Another tab did the insert first.
- `onArrived` and `onHatched` run only in the tab that did the insert. Thus a toast shows one time.
- `onLost` runs one time for each lost lure. It does not run for a lure that was lost before the app started.
- Each sweeper uses one timer for the next event (a landing or a `hatch_at`). It does not run on each tick.

### 11.1.2 Upgrades (owner U1)

Serves HANDOFF-U1 section 3.5 and migration `0010_upgrades.sql`. All changes are additive.

| Item | Description | Called by | Errors |
|---|---|---|---|
| `UPGRADE_CATALOG` | The kind, the price, the icon and the `secret` flag of each upgrade. The prices must be the same as in the RPC `buy_upgrade`. | the upgrade sheet | none |
| `buyUpgrade(pigeonId, kind)` | Calls the RPC `buy_upgrade`. Then it calls `notifySeedsChanged()` (exported from `seeds.ts`). | the upgrade sheet | `invalid` (23514, too few seeds), `conflict` (23505, the pigeon has the upgrade), `forbidden` (42501, not my pigeon) |
| `usePigeonUpgrades()` | `Live<Record<string, UpgradeKind[]>>`. The key is the pigeon id. It fetches again after a purchase. | loft, upgrade sheet | `network` |
| `pigeonUpgrades(pigeonId)` | Async. Returns the sorted upgrades of one of my pigeons. Returns `[]` if the request fails, so an upgrade error does not stop a send. | `sendMessage`, `retryDeliveries`, `unsendMessage` | never rejects |
| `droneRevealed(pigeonId, flights, nowMs)` | Pure. `true` when a flight of the pigeon with `gov_drone` has `departsAt <= nowMs`. | the loft, the reveal sheet | none |

Database rules:
- Table `pigeon_upgrades` has one row for each (pigeon, kind). RLS lets only the owner select rows. No policy allows an insert.
- The RPC `buy_upgrade(p_pigeon uuid, p_kind text, p_at bigint default null)` is `security definer`. Only `authenticated` can call it.
- The RPC makes sure that the pigeon belongs to `auth.uid()`. If not, it raises `42501`.
- The RPC inserts one `seed_spend` row of kind `'upgrade'`. The price is 40 for `battery_pack` and 500 for `gov_drone`.
- The trigger `enforce_seed_balance` raises `23514` when the balance is too low. A repeated purchase raises `23505` and the transaction removes the spend row.
- The parameter `p_at` is the virtual time of the client in ms. `buyUpgrade` sends `toVirtualMs(now())`. If `p_at` is null, the RPC uses `now_virtual()` of the world `main`.
- Table `seed_grants (id, user_id, amount, reason, at)` has no world column. A grant applies in all worlds. Only the service role inserts rows (`npm run seed -- --rich`). RLS lets only the owner select rows.
- `seed_balance()` is now the sum of the landed returns, plus the sum of the grants, minus the spend.
- Migration `0011` adds 16 starting seeds (`STARTING_SEEDS`) to `seed_balance()`. All users get them, and a re-seed does not remove them.

Rules for the flows:
- `sendMessage`, `retryDeliveries` and `unsendMessage` call `pigeonUpgrades` and give the result to the planner. `unsendMessage` does this before the first insert (section 9).
- `ensureReturnFlight` uses `parent.flight.upgrades`. It never reads `pigeon_upgrades`, because the recipient cannot read the upgrades of the sender. This rule also applies to the "limping home" return.
- The UI lets the user buy an upgrade only when the pigeon is `home`. The RPC does not check this.
- The table `pigeon_upgrades` is not in the Realtime publication. `usePigeonUpgrades` fetches again after `buyUpgrade`.

### 11.2 Tracker (owner U1)

Serves TECH.md section 8.5.

| Function | Description | Called by | Errors |
|---|---|---|---|
| `getTracker(flightId)` | Calls the RPC `get_tracker`. Converts the flight and its children with `flightFromRow`. Works for a user who is not signed in. | `src/pages/Tracker.tsx` | `network`. Returns `null` for an unknown id. |

### 11.3 Map and director (owner U1)

Serves TECH.md section 2.3 and section 4.

- `MultiFlightMap` takes `MultiFlightMapProps`. The main input is `flights: FlightRec[]` from `useMyFlights()`. The optional `swaps: FlightSwapRow[]` shows a swap icon at each swap point.
- The map shows one marker for each flight that is not yet over. It draws the path, the event feed and the interceptor.
- The map reads time only with `now()` in the animation frame loop.
- `DirectorPanel` calls `setClockMult` and `resetClock` from `src/clock`. These functions exist now.

### 11.4 Clock (already in the repo)

The clock is in `src/clock`. Do not copy it. The functions are `now`, `realNow`, `useNow`, `useClock`, `startClockSync`, `setClockMult` and `resetClock`.

The app root calls `startClockSync(supabase)` once. The function reads the `clock` row and subscribes to it.

## 12. Realtime

The migration `0003_realtime.sql` adds these tables to the `supabase_realtime` publication: `flights`, `messages`, `clock`, `typing_pings`, `flight_reads`, `flight_swaps`, `lures` and `eggs`.

| Table | Used by | Filter | Event |
|---|---|---|---|
| `flights` | `useMyFlights` (one shared store) | none. RLS filters the rows. | `INSERT` |
| `messages` | `useMessages` | `conversation_id=eq.<id>` | `INSERT` (sender side only) |
| `flight_reads` | `useMessages` (receipts) | none | `INSERT` |
| `flight_swaps` | the map (milestone 3) | none | `INSERT` |
| `typing_pings` | `useTypingIndicator` | `conversation_id=eq.<id>` | `INSERT` |
| `clock` | `src/clock` | `world_id=eq.main` | `*` (already in use) |

Use this pattern in each hook:
1. Fetch the rows.
2. Subscribe to the channel.
3. In the subscribe callback, fetch the rows again when the status is `SUBSCRIBED`.
4. Fetch the rows again when the tab becomes visible.
5. On an event, merge the new row by `id`. Ignore a row that the store already has.
6. On cleanup, call `removeChannel`.

Rules:
- Share one channel for `flights`. Do not open one channel for each component.
- Do not subscribe to `UPDATE` or `DELETE`. Flights are insert-only. The code never deletes rows.
- When a `flights` INSERT arrives for a conversation, fetch the messages of that conversation again. The recipient gets no event for the message row (section 3.3, item 9).
- A client misses events while a tab sleeps. The fetch on `SUBSCRIBED` repairs this.
- Arm one timer for each `arrivesAt` that matters. Arm the timers again when the clock row changes.

## 13. Errors

| `ContractError.code` | Description |
|---|---|
| `offline` | No Supabase client. The app runs on the local clock and fixtures. |
| `not_signed_in` | The call needs a session. |
| `forbidden` | RLS or a director check refused the call. |
| `invalid` | The input breaks a rule that the client can check. |
| `conflict` | A unique violation that the function could not resolve. |
| `username_taken` | `users.username` is not unique. |
| `not_enough_pigeons` | The sender has fewer `home` pigeons than recipients. |
| `network` | Any other Supabase or fetch error. The original is in `cause`. |

## 14. Scope by milestone

### 14.1 Milestone 1

- U2: sign-in, home pin, starter pigeons, 1:1 chat shell.
- U1: multi-pigeon map from Supabase, director panel.

| Function | Owner | Why |
|---|---|---|
| `useSession`, `signInWithPassword`, `signInWithUsername`, `signUpAnonymous`, `signUpWithPassword`, `isUsernameAvailable`, `signOut`, `geocodePlace` | U2 | Sign-in and onboarding |
| `getUsers`, `useUsers`, `searchUsers` | U2 | Show names. Start a chat. |
| `usePigeons`, `createStarterFlock` | U2 | Starter pigeons |
| `useConversations`, `useConversation`, `findOrCreateDirect` | U2 | The 1:1 chat shell |
| `useMessages` (without receipts) | U2 | Show seeded messages |
| `createFlight`, `createFlights`, `useMyFlights`, `useFlight` | U2 | The map reads flights |
| `flightFromRow`, `flightToInsert` | both | Done |
| `derivePigeonStatus` | U1 | Map labels and the picker |
| `MultiFlightMap`, `DirectorPanel` | U1 | Map and clock |
| Seed script with `flightToInsert` and `createdBy` | U1 | Test data for both sides |

### 14.2 Milestone 2

Goal: user cam sends a message. The pigeon flies on both screens. The message lands in the inbox of user edi.

| Function | Owner | Why |
|---|---|---|
| `planFlight` | U1 | Builds the delivery flight |
| `sendMessage` | U2 | Message and flight insert |
| `usePigeonStatuses` | U2 | Pick a `home` pigeon |
| `useMessages` (arrival rule) | U2 | The message appears at `arrivesAt` |
| `useMyFlights` (Realtime) | U2 | Both screens see the new flight |
| `useConversationFlights` | U2 | The chat page shows its flight |

Return flights, receipts, interception, typing pings and seeds are not in milestone 2. Their stubs can stay.

### 14.3 After milestone 2

| Feature | Functions |
|---|---|
| Receipts (TRACKER task 7) | `markRead`, `ensureReturnFlight`, `useReturnSweeper`, `deriveReceipt`, `planReturnFlight` |
| Interception (task 9) | `unsendMessage`, `planInterceptFlight`, `canIntercept` |
| Scroll swaps (task 16) | `useSwaps`, `storeSwaps`, `planSwap`, `carriedMessageId` |
| Typing indicator (task 8) | `sendTypingPing`, `useTypingIndicator` |
| Seeds and feed (task 18) | `getSeedBalance`, `useSeedBalance`, `spendSeeds`, `feedPigeon` |
| Tracker page (task 14) | `getTracker` |

## 15. Decisions and open questions

### 15.1 Decided
1. **Feed cost.** One feed costs 2 seeds (`FEED_COST_SEEDS`). One breadcrumb lure costs 10 seeds (`BREADCRUMB_COST_SEEDS`). This comes from TECH.md §8.6.
2. **Anonymous sign-in.** It is on in the live project. The sign-up rate limit is raised (TRACKER.md S3 and S4).
3. **Group with too few pigeons.** The MVP blocks the send with `not_enough_pigeons`. The queue from TECH.md §8.4 is a stretch task.
4. **Demo directors.** The seed script inserts the `directors` row. It makes the `harriet` account the director.

### 15.2 Open (owner U2)
1. **Message and flight are not one transaction.** The send flow uses two requests.
   - Recommendation: accept the retry path (`retryDeliveries`) for milestone 2. Add a `send_message` RPC later only if a half-sent message occurs in tests.
2. **Duplicate 1:1 conversations.** No unique key exists for a pair of users. Two clients can create two conversations at the same time.
   - Recommendation: accept this for the hackathon. Before `createConversation` makes a 1:1 conversation, look for an existing conversation with the same two members.
