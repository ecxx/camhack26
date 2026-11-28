# CrossedWings: Idea Backlog 🗃️

These suggestions are not in the current scope. The team has not planned any of them. If there is time, or if one idea is a better fit, move it into [IDEA.md](IDEA.md).

> The numbers are the same as in the original suggestion list. The team already adopted these ideas into [IDEA.md §3.2](IDEA.md): 1–5, and also 6 (payload weight), 7 (weather damage), 9 (return flights), 10 (mid-air gossip) and 11 (jet lag).

---

## 🔧 Medium: adds depth

8. **Homing mechanic (true to life).** Real homing pigeons fly only *home*. To send a message to a person, you need one of *their* pigeons, so friends swap pigeons. This is an authentic detail. It also works as a friend-request system.
17. **Greggs and bread feed the pigeon.** A Greggs stop or a bread stop is a meal. It resets the hunger of the pigeon, the same as the Feed button.
    - *Now:* only `feedPigeon` resets hunger (it sets `fed_at`). A stall adds a delay only.
    - *Proposed design:* do not store the meal. Add a pure engine function `lastFedAt(fed_at, pigeonFlights, nowMs)`. It gives the later of `fed_at` and the last Greggs or bread stall that already started.
    - Use `lastFedAt` in the planners, in the compose ETA and in the Loft hunger meter.
    - The engine calculates hunger one time, at take-off. Thus a meal changes only the next flights. The rigged seeds stay the same.
    - Only stalls in the past count. Thus the Loft cannot show a future event.
    - *Open question:* is bread a full meal or a half meal?
18. **A better land check for flight events.** Now, the random events (Greggs, bread, turbine, rivals, hawk) occur only within 80 km of a town in `fixtures/towns.json`. Other places count as sea. This rule has these errors:
    - A Greggs can occur near New York. Greggs is only in the UK.
    - Sea up to 80 km from a coastal town counts as land. Thus a Greggs can occur in the Irish Sea or in the Channel.
    - The town list has no Irish towns. Thus Ireland counts as sea. A pigeon lost over Ireland is "over the Atlantic".
    - Land more than 80 km from a town counts as sea (for example, parts of the Highlands and central Wales).
    - *Fixes (the easiest first):*
      1. Allow the Greggs event only when the nearest town has `country = 'GB'`.
      2. Add more towns: Dublin, Belfast, Cork, Aberdeen, Perth, Fort William and Aberystwyth.
      3. Replace the 80 km rule with a coarse coastline polygon for Great Britain, Ireland and the US east coast.
    - Each fix changes some flight timelines. After a fix, run `npx tsx scripts/rig-seeds.ts --check`.

## 🌈 Stretch / polish

12. **Pigeon diary / flight log.** After each delivery, the pigeon writes a short diary entry in the voice of its personality ("Saw a Greggs. Did not stop. I am a professional."). An LLM such as Claude Haiku is a good tool for this. Template strings are the fallback.
13. **Lost & Found.** Lost messages arrive at the windowsills of random strangers.
    - *Related:* the "strays" stretch item in IDEA.md §3.4 does the same for lost *pigeons*. The team can merge the two ideas.
14. **Pigeon insurance.** The user pays seeds to insure an important message against hawks.
15. **A "Sync" button.** When the user pushes it, the state gets worse (it scrambles the order and launches a confused pigeon). This gives an easy laugh in the pitch.
16. **Sound design.** Coos, wing flaps, and a sad trombone when a message is lost.
    - *Partly adopted:* sounds are in the MVP polish task (TECH.md §11, #12).
17. **More personalities.** The game has `fussy` and `disorganised` (TRACKER #25). These three are not in the scope:
    - *Timid:* fast, but more hawk scares and diversions, and it gets hungry sooner. Only add more hawk scares, not more hawk losses. Hunger is the same for all personalities now, so this needs a new modifier.
    - *Prepared:* rarely gets lost, but slow in bad weather and bad at races. This is too close to `fussy`.
    - *Dedicated:* fast, but it gets hungry sooner and hits more wind turbines. This is too close to `loyal`.
18. **Drone-only flight labels.** A government drone flight has no random events (TRACKER #21), so its feed shows only the departure and the arrival. Add some labels that only a drone gets, for example "Uploaded 4 GB of footage to the cloud" or "Hovered over a garden for no stated reason".
    - Use a new RNG stream for the rolls. Do not use the `events` stream.
    - Put the text in `src/copy/templates.ts`. Do not use emoji in the labels.
---

## Quick-win picks if there is spare time
- **#15 Sync button:** approximately 30 minutes of work. It gives a certain laugh on stage.
- **#14 Insurance:** a one-line modifier to the hawk event. It also gives seeds another use.
