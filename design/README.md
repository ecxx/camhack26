# CrossedWings UI playground

This folder contains a design prototype of the CrossedWings user interface. The prototype uses mock data only. It does not connect to Supabase, Open-Meteo or a tile server.

The playground is a separate Vite app. It uses the `node_modules` folder at the repo root. It does not import code from `src/`.

## Start the playground

1. Install the packages at the repo root (`npm install`), if necessary.
2. Run this command from the repo root:

   ```
   npx vite --config design/vite.config.ts
   ```

3. Open `http://localhost:5174` in a browser.

The first page is the design index. It has a link to each screen.

## Check the code

Run these commands from the repo root:

```
npx tsc -p design/tsconfig.json
npx eslint design
```

Vite keeps its cache in the temporary folder of the operating system, not in the repo.

The lint rules of the project also apply to this folder. Do not use `Date.now()` or `new Date()` without arguments. Use the mock clock in `design/src/mock/clock.ts`.

## Screens

| Route | Screen | Tasks in TRACKER.md |
|---|---|---|
| `/` | Design index | – |
| `/onboarding` | Name, home loft and starter pigeons | #1, #6 |
| `/inbox` | Letters: pigeons in the air and conversations | #4, #8 |
| `/chat/sam` | 1:1 chat: the reply lands before the question, payload weight, unsend | #4, #7, #9, #10 |
| `/chat/saturday` | Group chat: group receipts, rain damage, reply placeholders | #4, #15 |
| `/chat/mum` | Lost message | #5 |
| `/chat/jo` | Jet lag and body-clock timestamps | #17 |
| `/chat/alex` | Mid-air gossip (swapped scrolls) | #16 |
| `/sky` | Illustrated sky map, flight log and wind line | #3, #5 |
| `/sky?race=1&flight=f7` | Interception race | #9 |
| `/loft` | Pigeon cards, hunger, breadcrumbs, eggs and seeds | #6, #18, #19 |
| `/track/f1` | Public parcel tracker with a QR code | #14 |
| `/new` | New letter (pick friends) | #4 |
| `/director` | Director's booth: clock worlds, warp presets and demo script | #3, #12c |
| `/kit` | Component kit | #12 |

## Mock clock

- The clock starts at 14:00 on Saturday 28 November 2026.
- The default speed is 60×. Use the warp control to change it (1×, 60×, 600× or 3600×).
- The clock goes back to the start after 9 virtual hours. Thus, the flights continue to move during a demo.
- The interception race sets the clock to 14:00 and the speed to 60×. The chaser catches the target after approximately one minute of real time.

## Design language

- **Theme:** whimsical. Use warm paper, thick ink outlines and "sticker" shadows. Interactive items look like stickers that you can peel off.
- **Colours:** the tokens are in `design/src/styles.css` (`@theme`). Use `sun` for highlights, `coral` for send and urgent actions, `sky` for items in flight, `mint` for success, `lilac` for desync and swaps, and `bubblegum` for incoming and wild pigeons.
- **Type:** Fredoka for headings and Nunito for body text. Both fonts come from Google Fonts.
- **Text from data:** build all text that contains data with the functions in `design/src/copy/templates.ts`. A template can use only fields that the real app has (names, towns, status, personality, event kinds, times and distances). Do not write text for one mock case. Do not use "he" or "she" for a pigeon or a person, because the data has no pronouns.
- **Icons:** use `design/src/ui/Icon.tsx` for all icons in the UI. The icons are line drawings in the text colour, with a transparent fill. Do not use emoji in the UI. This rule also applies to the engine labels, the copy in `src/copy/templates.ts`, the toasts and the markers. Message text from users can contain emoji.
- **Mascot:** `design/src/ui/Pigeon.tsx` draws one SVG pigeon. Each skin changes the colours. Each personality adds an accessory (a nightcap, sunglasses, a scarf or a messy tuft).
- **Map:** `design/src/ui/SkyMap.tsx` draws a hand-drawn map of Great Britain and Ireland in SVG. It has no tiles and no network calls.
- **Desktop layout:** on a wide screen, the letters pages have two panes (the list of conversations and the open chat). A third pane shows the people in the chat and your pigeons. The side rail of the app shows icons only, except on very wide screens.
- **Flight colours:** blue for my deliveries, green for return flights and red for interceptors. The map does not show wild pigeons.

## Rules for the UI (from TECH.md)

- Show the player only their own pigeons. The map, the inbox and the chat show only the flights of the player. They do not show the position, the route or the weather of a pigeon that another person sent. The director screen is a staff tool, so it shows all of the pigeons.
- Do not tell the player that a message overtook another message. The player can compare the "sent" times.
- Do not tell the player that someone intercepted a message to them.
- Show the reply placeholder ("replying to a message still in the air"). This is a feature in TECH.md §8.4.

- Do not show future timeline entries. The flight log shows only the entries that started.
- Do not show the true `arrives_at`. Show a naive ETA with the suffix "(unless hawks)".
- Do not show a message body on the parcel tracker.
- Show a receipt only when the return pigeon lands. Before that, show "no news yet".

## How to move a screen into the app

1. Copy the `@theme` tokens from `design/src/styles.css` into `src/index.css`.
2. Copy `design/src/ui/Pigeon.tsx` and `design/src/ui/kit.tsx` into the app.
3. Replace the mock data in `design/src/mock/` with the hooks in `src/api/contract.ts`.
4. Replace the mock clock with the clock in `src/clock`.
5. Keep the MapLibre map for the real app. Use `SkyMap.tsx` as a reference for the sprite style, the route colours and the event bubbles.
