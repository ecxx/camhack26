# CrossedWings

CrossedWings is a messaging app where pigeons carry the messages. Each flight uses real distance and real weather.

Read the design documents before you change the code:

- [Idea](docs/IDEA.md)
- [Technical plan](docs/TECH.md)
- [Technical review](docs/TECH-REVIEW.md)
- [Backlog](docs/BACKLOG.md)
- [Interface spec](docs/INTERFACE.md)
- [Task tracker](docs/TRACKER.md)

## Setup

1. Run `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`.
4. Run `npm run dev`.

The app works without Supabase. The clock then runs on the local machine. The `/sky` page then shows a set of local flights.

## Supabase setup

You do these steps one time. Use your own Supabase project.

1. Create a Supabase project.
2. Run `npx supabase login`.
3. Run `npx supabase link --project-ref YOUR-REF`.
4. Run `npx supabase db push`.
5. Open Authentication, then Sign In / Providers. Enable "Allow anonymous sign-ins".
6. Raise the anonymous sign-in rate limit. The default is 30 per hour for each IP address. A venue network uses one IP address.
7. Put `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DEMO_PASSWORD` in `.env.seed.local`. Do not give the key to the browser. `DEMO_PASSWORD` is the password of `harriet`, the director. The other demo accounts use their username as the password.
8. Run `npm run seed`.
9. The seed script makes the `harriet` demo account the director. Only the director can change the clock.

## Scripts

| Command | Action |
|---|---|
| `npm run dev` | Start the Vite dev server. |
| `npm run build` | Check types and build the app. |
| `npm test` | Run the Vitest tests. |
| `npm run lint` | Run ESLint. |
| `npm run typecheck` | Run the TypeScript check. |
| `npm run seed` | Create the demo users and data. Use `-- --dry-run` to write nothing. Use `-- --world <id>` to pick the clock world. |
| `npm run rig-seeds` | Find the rigged seeds for the demo. Write `scripts/rigged-seeds.json`. |
| `npm run record-fixtures` | Record the Open-Meteo fixtures again. |

## Rules

- Read the time only through `src/clock`. ESLint blocks `Date.now` and `new Date()` elsewhere.
- Keep `src/engine` pure. Do not use React, Supabase, `fetch` or the clock in it.
- Do not edit a flight row. Flights are insert-only.

## Folder map

| Path | Content |
|---|---|
| `src/engine/` | Pure flight engine and its tests. |
| `src/clock/` | Virtual clock, skew sync, `useNow`. |
| `src/api/` | Supabase client and Open-Meteo client. |
| `src/map/` | MapLibre map and pigeon marker. |
| `src/pages/` | Route pages. `src/pages/secrets/` has the staff pages. |
| `src/ui/` | Shared UI: theme kit, icons, the pigeon sprite, the app shell. |
| `src/copy/` | Text templates for the UI. |
| `design/` | The UI design prototype with mock data. See `design/README.md`. |
| `supabase/migrations/` | Schema, RLS, realtime. |
| `scripts/seed.ts` | Demo seed script. |
| `fixtures/` | Recorded weather and the town list. |

## Routes

| Route | Page |
|---|---|
| `/inbox` | Letters: the conversations and the pigeons in the air. |
| `/new` | New letter. |
| `/chat/:id` | One conversation. |
| `/sky` | The map of your flights. `?race=1&flight=<id>` shows an interception race. |
| `/loft` | Your pigeons and your seeds. |
| `/track/:flightId` | The public parcel tracker. You do not have to sign in. |
| `/secrets` | Staff tools: the director's booth, the demo user switch and the component kit. |

Put all dev tools and staff tools under `/secrets/`. Do not put dev controls on the player pages.

## Query strings

- `?offline=1` loads recorded weather.

## Credits

Open-Meteo data uses the CC BY 4.0 licence. GeoNames data uses the CC BY 4.0 licence. The map uses OpenFreeMap and OpenStreetMap data.
