# CrossedWings: the full feature set

This document gives all of the features of CrossedWings as they are on `main`. It gives each flight event, each personality and each upgrade, with the numbers that they change. The source of the numbers is the code in `src/engine/` and `src/api/contract.ts`.

For the technical side, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## 1. The idea in one paragraph

CrossedWings is a messaging app where a pigeon carries each message. The pigeon flies the real distance between the two lofts, at pigeon speed, in the real weather. Events on the route delay the pigeon, push it off course or lose it. Because each message has its own pigeon, messages arrive out of order. Read receipts, typing indicators and "unsend" also travel by pigeon. Thus each person in a conversation sees a different conversation.

---

## 2. Flights

A flight is one trip of one pigeon. The app has four kinds of flight.

| Kind | What it is | Speed change | Notes |
|---|---|---|---|
| **Delivery** | Carries a message from the sender to the recipient. | None | Only a delivery can lose words (the "dropped" event) or end in a marriage. |
| **Return** | Brings the pigeon home after a delivery. It carries the read receipt. | Loyal pigeons ×1.15 | It uses the delivery path in reverse. It never takes a scenic route. |
| **Limping home** | A return after a loss or after an interception. | ×0.5 | The pigeon flies home from the point of the loss or the catch. |
| **Interceptor** | A second pigeon that chases a delivery (see §6.3). | ×1.25 ("urgent") | It uses the same path as its target. |
| **Wild** | A wild pigeon that flies to your loft after you scatter breadcrumbs. | None | It starts 20–80 km from your loft. The map does not show it. |

All kinds of flight roll the same events. Thus a return or an interceptor can also meet a Greggs.

### 2.1 Speed

A pigeon has a still-air speed of **80 km/h**. The app multiplies this value by these factors:

| Factor | Effect |
|---|---|
| **Payload** (message length) | The first 40 characters are free (×1.0). The speed then falls in a straight line to **×0.65 at 280 characters**. 280 characters is the limit. |
| **Personality** | See §4. |
| **Hunger** | A pigeon is fully fed for 12 h after it eats. Over the next 24 h, the speed falls to **×0.75**. |
| **Jet lag** | ×0.7 (see §6.7). |
| **Upgrades** | See §5. |
| **Flight kind** | Interceptor ×1.25, limping home ×0.5, loyal return ×1.15. |
| **Rain** | ×0.6 when the rain is 2 mm/h or more (fussy: ×0.4). |

**Wind** then changes the speed over the ground:
- A tailwind adds speed. A headwind removes speed.
- A crosswind makes the pigeon turn into the wind, so it also removes speed.
- The ground speed is always between **5 km/h and 140 km/h**. A drone has a limit of 420 km/h.

The app sends real wind data from Open-Meteo for each part of the route.

### 2.2 Scenic routes

A flight can take a scenic route. The route then curves through 1–3 extra points. Each point is up to 25% of the distance off the straight line.

- A normal pigeon takes a scenic route on **30%** of its flights.
- A show-off takes a scenic route on **60%** of its flights.
- A return or an interceptor never takes a scenic route.

---

## 3. Flight events

### 3.1 How the events work

The app cuts each route into **15 km buckets**. For each bucket, the app rolls a chance for each event. The app computes the full flight once, when the pigeon departs. The app shows each event only when it occurs in the shared clock. Thus nobody sees the future.

These rules apply to all random events:
- The random events occur only **over land** (a town within 80 km). Over the sea, only the weather has an effect.
- The **chaotic** personality multiplies the chance of all random events by **1.8**.
- The **government drone** sets the chance of all random events to **0**.
- The base chances have a fixed total. The stall group (Greggs, toddler, Wetherspoons) has a total of 10% for each bucket. The other events have a total of 8%. Thus a new kind of event does not give more events.

### 3.2 The event table

The column "Chance in 100 km" is the approximate chance that a normal pigeon meets the event at least once in 100 km over land.

| Event | Chance per bucket | Chance in 100 km | Effect | Changed by |
|---|---|---|---|---|
| **Distracted by a Greggs** | 4.5% | 26% | Stops for 20–90 min. | Lazy ×2, loyal ×0.5, jet lag ×2. |
| **Toddler with bread** | 3% | 18% | Stops for 10–30 min. The pigeon is **3% slower** for the rest of the flight. | Lazy ×2, loyal ×0.5, jet lag ×2. |
| **Wetherspoons beer garden** | 2.5% | 16% | Stops for 30–120 min. | Lazy ×2, loyal ×0.5, jet lag ×2. |
| **Wind turbine** | 1.5% | 10% | Detour of +5 km. | – |
| **Hawk** | 1.5% | 10% | 96%: the hawk scares the pigeon, detour of +20–60 km. **4%: the hawk takes the pigeon, and the message is lost.** | Fussy ×0.3. |
| **Corporate rival pigeons** | 2% | 13% | A race. 50%: the pigeon loses and stops for 5–20 min. 50%: the pigeon wins and is **5% faster** for the rest of the flight. | Show-off ×3. |
| **Flew into a tree** | 0.5% | 3% | Stops for 5–15 min. *"Shook it off."* | – |
| **Flew into Max** | 0.5% | 3% | Stops for 5–15 min. The same roll as the tree. | – |
| **Roundabout** | 1% | 7% | Detour of +8–25 km, 3–9 laps. In Swindon, the label is about the Magic Roundabout. | – |
| **Hitched a ride on a 747** | 0.5% | 3% | A jump of 40–150 km at 800 km/h. The jump is never more than 70% of the remaining distance. | – |
| **Dropped part of the scroll** | 0.48% | 3% | Stops for 5–15 min. **10–25% of the words** are gone. | Deliveries only. |
| **Married and retired** | 0.02% | 0.1% | The pigeon meets someone, marries and does not come back. See §6.9. | Deliveries only. Only when the loft has 3 or more pigeons. |
| **Wrong turn** | 0% | 0% | Detour of +10–30 km. | Disorganised: 5% (29% in 100 km). |
| **Recharged on a power line** | 0% | 0% | Stops for 5–10 min. Then the pigeon is **10% faster** (maximum +30% in one flight). | Battery pack: 4% (24% in 100 km). |

A detour does not change the line on the map. A detour adds the time that the pigeon needs to fly the extra kilometres.

The hawk loss chance is approximately **0.4% in 100 km**. A 210 km flight has a loss chance of approximately 1%. A 470 km flight has a loss chance of approximately 2.2%.

### 3.3 Weather events

The weather events come from the real weather data, not from a random roll. They also occur over the sea.

| Event | When | Effect | Changed by |
|---|---|---|---|
| **Rain (slow)** | Rain of 2 mm/h or more | Speed ×0.6. | Fussy: ×0.4. The drone ignores rain. |
| **Heavy rain** label | Rain of more than 1 mm/h | The feed shows *"Heavy rain over <town>, message getting soggy"*. One label for each wet part of the route. | |
| **Grounded by a storm** | Rain of 8 mm/h or more | The pigeon stops for 1 h. It then flies at least 60 km before the next stop. | Fussy: stops from 4 mm/h (*"Refused to fly in this rain"*). The drone ignores it. |
| **Soggy message** | All rain on the route | See §6.6. | The drone ignores it. |

---

## 4. Personalities

Each pigeon has one personality. The personality changes how the pigeon flies. All of the values that are not in the table are the same as a normal pigeon.

| Personality | Speed | Changes | What it means |
|---|---|---|---|
| **Lazy** | ×0.9 | Stall events (Greggs, toddler, Wetherspoons) ×2 | Slow, and it stops a lot. |
| **Show-off** | ×1.0 | Rival races ×3. Scenic route 60% (normal: 30%) | Takes the long way to be seen. It cannot avoid a race. |
| **Loyal** | ×1.0 | Stall events ×0.5. Return flights ×1.15 | Focused. Fast to fly home. |
| **Chaotic** | ×1.0 | All random events ×1.8 | Anything can happen. This includes hawk losses. |
| **Fussy** | ×1.0 | Rain speed ×0.4 (normal: ×0.6). Stops for rain from 4 mm/h (normal: 8 mm/h). Hawk events ×0.3 | Hates rain, but it is careful near hawks. |
| **Disorganised** | ×1.05 | Wrong turn: 5% for each bucket, +10–30 km each | Slightly fast, but it gets lost. |

Where the personality comes from:
- A **starter** pigeon gets a random personality.
- A **wild** pigeon gets a random personality from its lure.
- A **chick** gets the personality of its parent (80%) or a random personality (20%).

---

## 5. Upgrades

You buy an upgrade for one pigeon with seeds. The upgrade is permanent. A return flight uses the upgrades of its delivery.

| Upgrade | Price | Effect |
|---|---|---|
| **Battery pack** | 40 seeds | Adds the power line event (4% for each bucket over land). Each stop takes 5–10 min. After each stop, the pigeon is 10% faster. The maximum bonus is +30%. |
| **Government drone** | 500 seeds | Speed ×3, and the ground speed limit ×3. No random events, so no hawk loss. Rain, hunger, jet lag and the message length have no effect. **The wind still has an effect.** |

The government drone is a **mystery upgrade**:
- The shop hides its name and its price.
- The shop shows the drone only after the first flight with the drone departs.
- The map and the tracker show a drone in place of the pigeon.
- The tracker page of a drone flight is "classified". It has a dark theme, black bars over the text and a different voice.

A pigeon can have the two upgrades. The battery pack then still adds the power line stops.

---

## 6. Out-of-sync features

### 6.1 Out-of-order messages

Each message has its own pigeon, route, speed and events. Thus a later message can arrive before an earlier message.
- Your chat shows the messages in the order that **your** pigeons arrived.
- A small stamp shows when each message was sent.
- If a reply arrives before its question, the reply shows *"replying to a message still in the air"*.
- A short reply is light and fast. Thus it often overtakes the long message that it answers.

### 6.2 Read receipts by pigeon

1. The pigeon lands and waits at the window of the recipient.
2. The pigeon waits until the recipient reads the message, for a maximum of **2 h**.
3. The pigeon then flies home.
4. You see the receipt only when the pigeon lands at home.

The receipt has one of these states:

| State | Meaning |
|---|---|
| In flight | The pigeon is not home yet. You know nothing yet. |
| Seen | The recipient read the message before the pigeon left. |
| Delivered | The message arrived, but the recipient did not read it in 2 h. |
| Lost | A hawk took the pigeon. It limps home with the bad news. |
| Intercepted | Your interceptor caught the pigeon. |
| Married | The pigeon married on the route and retired. |

A pigeon is busy for the full round trip. You cannot use it again until it is home.

### 6.3 Unsend is an interception

You cannot delete a message in flight. Instead, you send a second pigeon to chase the first pigeon.

- The interceptor flies the same route at **×1.25 speed**. It rolls its own events.
- The app computes the result at launch, but it shows the race live on the map.
- **Caught:** the message does not arrive. The two pigeons limp home from the catch point. The recipient sees *"A message to you was intercepted near <town>"*.
- **Escaped:** the original message arrives. The interceptor then arrives with *"please ignore my last message"*.

You can unsend a message only when all of these conditions are true:
- The message is at least **60 s** (virtual) from its arrival.
- The message did not swap scrolls (§6.8).
- You have a pigeon at home.

In a group, you pick which recipients to chase. Each chase uses one pigeon.

### 6.4 Stale typing indicator

- When you type, the app sends a typing ping a maximum of one time in 20 s.
- The ping travels at **80 km/h** in a straight line. It does not use a pigeon.
- Your friend sees *"Alex was typing… (3 hours ago)"* when the ping arrives.
- The indicator stays for 5 virtual minutes or 8 real seconds, whichever is longer.

### 6.5 Group chat desync

- A group has a maximum of **4 members**.
- A group message sends one pigeon to each other member. Thus you need that number of pigeons at home.
- Each member gets the messages in a different order.
- Each member gets a copy with different rain damage.

### 6.6 Rain damage

The rain on the route damages the ink.
- The damage is 4% of the words for each 1 mm of rain that the pigeon flew through. Each "dropped scroll" event adds 10–25%.
- The maximum damage is **40%** of the words.
- A damaged word becomes `███` (60%) or has two letters in the wrong order (40%).
- The sender sees the damage only when the return pigeon lands.

### 6.7 Jet lag

- The app stores the time zone of each loft.
- A delivery that crosses **2 h or more** of time zones makes the pigeon jet lagged.
- The jet lag lasts for **2 h for each hour** that the pigeon crossed. For example, New York to Cambridge (5 h) gives 10 h of jet lag.
- A jet lagged pigeon flies at **×0.7** speed. The stall events are **×2**. This normally includes the return flight.
- Message stamps show the "body clock" of the pigeon (the local time of the sender). Tap the stamp to see the real local time.

### 6.8 Mid-air gossip (scroll swaps)

- Two pigeons of the same conversation can pass within **3 km** of each other.
- When this occurs, there is a **15%** chance that they swap scrolls.
- Each flight can swap a maximum of one time.
- The recipient then gets the wrong message. The label is *"This pigeon seems to have swapped scrolls with another pigeon"*.
- If a question and its reply cross, each person can get their own message back.
- A swap occurs only inside one conversation. A message never goes to a person outside the chat.

### 6.9 Marriage

- A delivery can end in a marriage (0.02% for each bucket).
- This can occur only when your loft has **3 or more** pigeons. Thus your loft always keeps a minimum of 2 pigeons.
- The pigeon retires. It does not come home. The message is lost.
- The pigeon sends an egg home. The chick takes the place of the pigeon.
- If an interceptor catches the pigeon before the marriage, the marriage does not occur.

---

## 7. The loft and the economy

### 7.1 Pigeons

- Each new user starts with **2 pigeons**.
- A pigeon never dies. A lost pigeon limps home.
- You can rename a pigeon.

Each pigeon has a status:

| Status | Meaning |
|---|---|
| Home | Ready to fly. |
| Outbound | Flies a delivery or a chase. |
| Waiting | At the window of the recipient, until the message is read. |
| Returning | Flies home. |
| Incoming | A wild pigeon on its way to your loft. |
| Retired | Married. It does not fly again. |

### 7.2 Seeds

Seeds are the currency.

| Item | Seeds |
|---|---|
| Start balance | **+16** |
| Each return flight that lands at your loft | **+1 for each 10 km** of the return route (rounded up) |
| Feed one pigeon | −2 |
| Scatter breadcrumbs | −10 |
| Battery pack | −40 |
| Government drone | −500 |

### 7.3 How to get more pigeons

| Source | How it works |
|---|---|
| **Starter flock** | 2 pigeons at sign-up. |
| **Breadcrumbs** | Spend 10 seeds. A wild pigeon starts 20–80 km away and flies to your loft. It rolls all of the events, so a Greggs can delay it. If a hawk takes it, the card shows "No pigeon came". |
| **Eggs** | After each **5 delivered messages**, the pigeon lays an egg. The egg hatches after **4 h**. The chick is called "<parent> Jr.". |
| **Marriage egg** | A pigeon that marries sends one egg home (§6.9). |

---

## 8. Screens

| Page | What it shows |
|---|---|
| `/inbox` | All of your conversations. |
| `/new` | Start a 1:1 chat or a group. |
| `/chat/:id` | The conversation. It has the compose box with a weight meter and a live ETA, the receipts and the unsend sheet. |
| `/sky` | A map with all of your pigeons in flight. |
| `/loft` | Your pigeons, their status and hunger, eggs, breadcrumbs and the upgrade shop. |
| `/track/:flightId` | The public parcel tracker. Anyone with the link can open it without a sign-in. It shows milestones (*"Spotted over Stevenage"*), a progress bar, an ETA *"(unless hawks)"*, an optional map and a QR code. It never shows the message text. |
| `/secrets/director` | The demo director panel. It sets the shared clock speed: 1×, 60×, 600× or 3600×. |
| `/secrets/users` | Sign in as a demo user. |
| `/secrets/kit` | The UI kit. |

The tracker ETA is "remaining distance ÷ current speed". It does not include future events. Thus it does not spoil the surprise.

The **shared clock** makes time faster for all users at the same time. At 3600×, one hour of flight takes one second. Only the director can change the clock.
