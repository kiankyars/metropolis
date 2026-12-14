# Metropolis

[Explore the Bay Area](https://metropolis-night-shift.vercel.app/?camera=1) · [Run a simulation](https://metropolis-night-shift.vercel.app/?run=1) · [Inspect the checks](docs/rail-check.md)

Metropolis simulates 66,137 journeys on BART’s November 15, 2026 timetable. What happens if one stretch of track closes? How much time would replacement buses save?

[![San Francisco at night, rendered inside Metropolis](public/metropolis.jpg)](https://metropolis-night-shift.vercel.app/?cinema=1&camera=1)

## Interrupt service

**Run simulation** draws a rail link at the current hour and closes it for 25 to 60 minutes. The draw weights links by scheduled rider crossings and favors links with trains due within ten minutes. It happens before computing outcomes. **Auto** draws another independent incident when the last affected trip ends. **Run log** keeps the last 50 runs until you reload.

**Pick a track** lets you choose any of the 48 rail links, the clock, a closure of 5 to 90 minutes and a fleet of up to 24 buses. Trains already on the link finish crossing. Later trains queue in each direction, then leave at two-minute intervals as service resumes.

Each run compares three responses for the same passengers.

| Response | What changes |
| --- | --- |
| Wait | Riders stay on delayed service and take the next available connection. |
| Reroute | Riders can switch to a faster route on the existing timetable. |
| Add buses | Shuttles start at both stations after five minutes. They can turn around after three minutes. The green arc connects the stops served. |

Total delay sums the minutes that riders arrive late. If anyone loses their last connection, the map highlights riders without a route instead. **Compare outcomes** shows both measures. The graph counts passengers past their scheduled arrival who still have a route.

**Riders** opens individual itineraries and QR passes. The **Dispatch ZIP** includes a revised GTFS feed, driver assignments, a report and rider links. **Copy replay link** shares the incident and fleet.

## Check the work

Factory Droid selected four stress conditions and supplied acceptance rules through Vercel Board. A second worker replayed 96 incidents in an isolated Vercel Sandbox. The results match the local replay. Open **Checks** for the current calculation and the saved Board handoffs. [Read the method](docs/rail-check.md) or inspect the [policy and results](public/data/rail-check.json) and [task history](public/data/rail-trace.json).

Changes in the browser run locally. The simulation combines BART’s published timetable with November 16, 2025 exit counts. Individual trips, street paths, incidents and shuttle times are modeled. Vehicles have no passenger limits. Crew availability, station capacity, street routes and transfers require dispatcher review. Nothing is sent to a real transit system.

## Explore the city

Drag to pan, shift-drag to rotate and scroll to zoom. The arrow keys switch between seven cameras. **C** hides controls. Space pauses playback. Select a moving dot to inspect a trip or a station for its next departures.

**Scenarios** also includes [the last connection to Millbrae](https://metropolis-night-shift.vercel.app/?demo=1), station closures, elevator outages and bus shortages. The [last connection workflow](docs/sponsor.md) compares two buses and checks 7,442 different pairs of departure holds.

[Model and sources](docs/model.md) · [Map attribution](public/maps/credits.html)

## Run locally

Use Node.js 24 or newer. The public app needs no environment variables.

```sh
npm ci
npm run dev
npm test
npm run build
```

For the signed-out desktop and mobile checks, install Chromium with `npx playwright install chromium` and run `npm run smoke`. It targets the public deployment by default. Use `BASE_URL=http://localhost:5173/ npm run smoke` to test a local server.

## Credits

Built by Kian Kyars and [Ivar Åkerholm](https://github.com/ivarakerholm-wq) for Sleigh the Backlog.

Source timetable and demand data from the San Francisco Bay Area Rapid Transit District under the [developer license](https://www.bart.gov/schedules/developers/developer-license-agreement). Map data © OpenStreetMap contributors, OpenMapTiles and OpenFreeMap. Derived geographic data is available under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Elevation from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
