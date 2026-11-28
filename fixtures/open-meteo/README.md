# Open-Meteo fixtures

These files are real Open-Meteo responses. The app loads them in offline mode (`?offline=1`) and when the live API fails.

## Format

- Each file is a list of 5 locations. The locations are evenly spaced along the great-circle route.
- Each location has 72 hourly values: `wind_speed_10m` (km/h), `wind_direction_10m` (degrees) and `precipitation` (mm).
- The time values are Unix seconds (`timeformat=unixtime`, time zone GMT).
- The app moves hour 0 to the real time of the flight. The recorded date does not matter.

## Files

| File | Source | Recorded |
|---|---|---|
| `cambridge-edinburgh.json` | Forecast API | 2026-11-28 |
| `cambridge-bristol.json` | Forecast API | 2026-11-28 |
| `bristol-edinburgh.json` | Forecast API | 2026-11-28 |
| `new-york-cambridge.json` | Forecast API | 2026-11-28 |
| `cambridge-edinburgh-rainy.json` | Archive API (`archive-api.open-meteo.com`) | Hour 0 is 2026-10-26 09:00 UTC |

## The rainy fixture

- The day has steady rain along the whole route. It has no storm.
- The rain in the first 12 hours is 3.9, 3.7, 4.1, 4.5 and 2.6 mm at the 5 points (Cambridge to Edinburgh).
- A Cambridge to Edinburgh flight on this fixture gets `damage` of about 0.17. The target is 0.1 or more (TECH.md section 8.8).
- The earlier file was synthetic data. The recorded data replaces it.

## Record the fixtures again

Do this before the demo, to get the weather of the day.

1. Run `npm run record-fixtures`.
2. Run `npm run rig-seeds`. The weather changes the flights, so the rigged seeds can change.
3. Run `npm test`.

Use `--no-rainy` to keep the old rainy file. Use `--rainy-only` to search only for a new rainy day. Use `--days 90` to look further back.

The archive API fails sometimes for the newest days. The script tries again and skips a failed period.

Open-Meteo data is CC BY 4.0. The free tier is for non-commercial use.
