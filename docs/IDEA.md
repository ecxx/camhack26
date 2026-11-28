# PigeonPost 🐦 *(draft title)*

> **Messaging at the speed of carrier pigeons.** Virtual pigeons fly the messages over real distances, in real weather. The messages do not always arrive in order. Sometimes they do not arrive at all.

**Hackathon theme:** *Out of Sync*

---

## 1. The pitch

Every messaging app is built to be instant. PigeonPost is slow on purpose. A pigeon that you own and look after carries each message. The pigeon flies the real distance to your friend at real pigeon speed. Real wind pushes the pigeon off course. On the way, the pigeon can meet hawks, wind turbines and the occasional Greggs.

Pigeons take different routes and fly at different speeds. Because of this, **conversations get out of sync**. A reply can arrive before the question. In a group chat, each person reads a different conversation.

**Why it fits the theme:** the delay is the joke. The judges understand it in a few seconds, with no explanation.

---

## 2. Core concept

| Pillar | What it means |
|---|---|
| **Slow delivery** | Messages travel at approximately pigeon speed (~80 km/h) over the real map distance between users. |
| **Out-of-order arrival** | Each message has its own pigeon and route. A scenic route or a headwind can let a later message overtake an earlier message. **This is the theme hook. Make it a main feature.** |
| **Everything is delayed** | Messages are not the only delayed items. Read receipts, typing indicators and "unsend" also travel by pigeon. |
| **Messages are physical** | A message is a scroll on a bird. The scroll has weight, rain can fall on it, and it can go to the wrong pigeon. |
| **Real-world data** | The app uses real map distances and a live weather API (headwinds slow the bird down, tailwinds make it faster). A live map shows your pigeon as it flaps across the country. |
| **Pigeons are a resource** | A pigeon is busy for the whole round trip. The number of pigeons that you have limits your actions. You feed the pigeons, raise them and attract new ones. |
| **Chaos** | Random events in flight delay messages, change their route or lose them. |

---

## 3. Features

### 3.1 Messages
- **Send a message.** A pigeon takes off from your loft and flies to the loft of the recipient.
- **Live map** that shows each pigeon in flight and an ETA.
- **Out-of-order arrival:** pigeons overtake each other (scenic routes, wind, events). A reply can refer to a message that you did not receive yet. The app shows *"🙈 replying to a message still in the air"*.
- **Lost messages:** *"Your message to Mum was lost over Swindon."*

### 3.2 Out-of-sync mechanics
1. **Read receipts by pigeon.**
   - After the delivery, your pigeon waits at the window of the recipient until the recipient reads the message.
   - Then the pigeon flies home and carries the "Seen" receipt.
   - You learn that the recipient read the message only when the pigeon arrives home. This can be hours later.
   - If the recipient never reads the message, the pigeon stops the wait and flies home without a receipt.
   - In both cases, you cannot send a message with that pigeon until it is home.
2. **Stale typing indicator.** Typing pings also travel at pigeon speed. You see *"Alex was typing… (3 hours ago)"*. This is often after the message arrives.
3. **Unsend means interception.**
   - You cannot delete a message in flight.
   - Instead, you launch a second pigeon to chase the first pigeon. The race is live on the map.
   - If the chaser stops at a Greggs and loses, your friend gets the original message **and then** *"please ignore my last message"*.
4. **Group chat desync.**
   - In a group, each member gets their own pigeon. Because of this, each member receives the messages in a different order and reads a different conversation.
   - A **"compare timelines"** view shows the version of each person side by side. Lines that cross show where the orders are different.
5. **Parcel-tracker updates.** Each flight has a tracking page that you can share. The page looks like the page of a courier site: *"Departed Cambridge loft → Passing Stevenage → ⚠️ Delayed: distracted by a Greggs → Out for delivery. Est. arrival 14:32 (unless hawks)."*
6. **Payload weight.**
   - A longer message is heavier, so it flies slower.
   - The compose box shows the ETA as it grows while you type.
   - A short "lol" that you send later can overtake the long message that it answers.
   - The limit is 280 characters. This is the maximum that fits on the scroll.
7. **Weather damage.**
   - Real rain along the route smudges the ink. Some words arrive as `███` or with spelling errors.
   - In a group chat, the rain affects the copy of each member in a different way. The members do not read the same words.
8. **Mid-air gossip.**
   - When two pigeons pass close to each other in the air, they sometimes swap scrolls. Your message then arrives at the wrong person.
   - If a question and its reply cross, each person can get their own message back.
9. **Jet lag.** Pigeons that cross time zones arrive tired and fly home slowly. Timestamps follow the "body clock" of the pigeon (the local time of the sender). A stamp such as "sent 09:14 🕰️" can be wrong by hours.

### 3.3 Pigeon care & upgrades
- **Food:** feed your pigeon. A pigeon that is not fed flies slower.
- **Personalities:** each pigeon has a temperament that changes how it flies.
  - 😴 *Lazy:* stops for long naps. Greggs is twice as attractive to it.
  - 😎 *Show-off:* takes the scenic route to be seen. It cannot avoid a race with a rival.
  - (more ideas: *anxious*, *loyal*, *chaotic*)
- **Upgrades (stretch):**
  - **Battery pack:** recharges on power lines in flight.
  - **"Government drone" update:** a joke top-tier upgrade. It is fast and sleek, and slightly sinister ("birds aren't real"). It is ideal for interceptions.

### 3.4 How to get more pigeons 🆕
**Why you need more pigeons:** a pigeon is busy for the whole round trip. It flies out, waits to be read and flies home. A group message needs one pigeon for each member. An unsend needs a spare pigeon for the chase. Because of this, the number of pigeons is the real resource in the game.

| Source | How it works | Tier |
|---|---|---|
| **Starter flock** | Each user starts with **2 pigeons**. This is enough to send a message and also chase it. | MVP |
| 🍞 **Scatter breadcrumbs** *(main source)* | Spend seeds to scatter breadcrumbs at your loft. A wild pigeon with a random personality arrives in the next few hours. You can see it fly in on the map. A Greggs can distract it on the way. | Tier 1 |
| 🥚 **Eggs** *(progression)* | After every 5 successful deliveries, a pigeon lays an egg. The egg hatches a few hours later. The chick usually has the personality of its parent. | Tier 1 |
| 🐦 **Strays** | Sometimes a pigeon that a chaos event made lost arrives at the windowsill of a stranger. The stranger can keep it or fly it home. This links to the windowsill feature. | Stretch |

- **Seeds 🌾 are the currency.** You get seeds from deliveries (more for longer flights). You spend seeds on food and breadcrumbs (and on upgrades, if the team builds them).
- **Pigeons never die.** A pigeon that meets a hawk limps home late with the bad news. The loss of all birds must feel like a temporary shortage, not a punishment.
- *The team did not choose a plain shop, because it is not funny. The team did not choose a trade system between players, because it needs more users than a hackathon has.*

### 3.5 Chaos events (in flight)
Random events that cause delays, detours or lost messages:
- 🦅 Hawk attack
- 🎯 Falconer
- 🌬️ Wind turbine
- 🍞 Toddler with bread
- 🥐 "Distracted by a Greggs"
- 🏢 Chased by rival corporate messenger pigeons
- *(add more events here, because this list is a large part of the comedy)*

### 3.6 Social (stretch)
- **"A stranger's pigeon landed on your windowsill":** random pairing of users, to meet new people.
- **Pigeon racing leagues:** users compete on delivery times.

---

## 4. Known problems & how we solve them

| Problem | Solution |
|---|---|
| **Out of Sync, not only slow.** Slowness alone fits the theme only in part. | The main features are out-of-order delivery, group desync, and delayed receipts and typing. |
| **Demo time.** Nobody waits 6 hours in a 3-minute pitch. | A **shared time-warp slider** makes the clock faster for all users at the same time. The team also sends messages **the night before**, so they arrive live on stage. |
| **Prior art.** *Slowly* is a pen-pal app that already delivers letters based on distance. | The app is different because of **pigeon care + chaos + out-of-sync mechanics**. Slowly is calm and wholesome. PigeonPost is chaotic and funny. |

---

## 5. Scope: suggested MVP cut

| Tier | Features |
|---|---|
| **MVP (must demo)** | Send → pigeon flies on live map → real distance + weather → out-of-order arrival → chaos events → shared time warp · round trips with **read receipts** · **stale typing** · **group chats** (each member has their own order) · **unsend interception** · **payload weight** · starter pigeons, feeding, personalities |
| **Tier 1** | **Compare-timelines** view · **parcel tracker** page · **weather damage** · **mid-air gossip** · **jet lag** · breadcrumbs · eggs · scenic routes |
| **Stretch** | Upgrades (battery pack, government drone) · real Greggs/turbine locations · windowsill strangers + strays · racing leagues · push notifications |

For hour estimates and the order to cut features, see [TECH.md §11](TECH.md).

---

## 6. Demo script (draft, ~3 min)

1. **Hook (15s):** "Every messaging app is racing to be instant. We went the other way."
2. **Send a message live (20s):**
   - While you type, the ETA grows with the weight of the message.
   - The pigeon takes off. The live map shows an ETA in hours. The audience laughs.
   - Show a QR code on the screen. The judges use it to open the **parcel tracker** on their phones.
3. **Time warp (30s):**
   - Drag the slider and watch the pigeon fly.
   - A headwind over the Pennines slows it down.
   - Then a **"distracted by a Greggs"** event appears.
4. **Panic, unsend! (30s):**
   - Launch an interceptor.
   - Two pigeons race on the map.
   - The chaser catches the first pigeon while it is stopped at the Greggs.
5. **Group desync (40s):**
   - Open the 3-person group chat and the compare-timelines view.
   - Each person saw a different conversation. Rain fell on the copy of Sam over Peterborough.
   - Show *"Alex was typing… (4 hours ago)"*.
6. **Receipts (15s):** a pigeon arrives home with "Seen ✓✓". *"She read it at lunchtime. We've only just found out."*
7. **Close (15s):** a message that the team sent last night arrives live on stage. *"…and that one's been in the air since 9pm yesterday."*

---

## 7. Open questions
- Name: PigeonPost? Coo-rier? Squawk? Flock? *(decide this later; the name is not urgent)*
- How long does a pigeon wait to be read before it stops? (Proposed: 2 hours of in-game time.)
- How severe is the penalty for pigeon neglect? A penalty that is a nuisance is acceptable for a joke, but it must not stop the demo.
- Do we use the real locations of users (this needs permission), or do users pick a home loft on a map?
- What is the maximum group size? (Proposed: 4, because each member costs the sender one pigeon.)
- ~~Mid-air gossip privacy~~ **Decided:** swaps happen only inside one conversation. A message never leaves the chat that it was sent to.
- Spare demo beats, if the pitch has time: a mid-air swap, or a jet-lagged pigeon that comes back from New York.

> For the technical plan, see **[TECH.md](TECH.md)**. For parked ideas, see **[BACKLOG.md](BACKLOG.md)**.
