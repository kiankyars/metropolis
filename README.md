# Metropolis

**The last bus leaves at 1:26 AM. Maya’s train arrives at 1:31.**

[Start at the Bay Bridge](https://metropolis-night-shift.vercel.app/?show=1) · [Last train to Millbrae](https://metropolis-night-shift.vercel.app/?demo=1) · [Explore the city](https://metropolis-night-shift.vercel.app/) · [Maya’s pass](https://metropolis-night-shift.vercel.app/?case=delay&delay=12&transfer=1&pass=0)

[![San Francisco at night, rendered inside Metropolis](public/metropolis.jpg)](https://metropolis-night-shift.vercel.app/?cinema=1&camera=1)

Track work put buses between 24th Street and Daly City. Metropolis simulates a twelve-minute delay on BART’s November 15 timetable. Dispatch can hold a bus for Maya, but the last train south still leaves at 1:47. How long should each driver wait?

The city follows 66,137 simulated journeys across 50 stations. The picture above is a frame from the browser.

## Last train to Millbrae

1. Open [the Bay Bridge view](https://metropolis-night-shift.vercel.app/?show=1) and press **Space**. Twelve seconds take you from noon to night. The clock stops at the missed bus. **→** skips the opening.
2. **Hold the bus for 6 min**. The bus now leaves at 1:32 and arrives in Daly City at 1:47. Twelve riders finish here. Seventeen need the train.
3. **Hold the train for 1 min**. Maya reaches Millbrae at 2:03. Try taking the minute away, then put it back.
4. Open **Factory run** for the Vercel Board handoff and Sandbox checks. Compare the express with the local. Hover over a chart or use the arrow keys to see who misses each departure.
5. Pick a green dot or **Open 29 rider passes**. Scan the code for that rider’s trip. The dispatch ZIP includes four passes per Letter sheet, driver times, all rider itineraries, the revised GTFS feed, assumptions, a memo and the saved receipt.

[Try the second run](https://metropolis-night-shift.vercel.app/?demo=slow). A fourteen-minute delay and two minutes per transfer require nine minutes on the bus and five on the train.

## Explore the city

- **Follow a rider.** Click a moving passenger or choose **Follow a rider**. Close that person’s origin station and choose **Reroute with shuttles**. Compare both itineraries and open the QR pass on another device. Riders without a viable route remain visible in the results.
- **Scenarios → Compare closures.** Replay an independent full-day closure at each station. The highest initial count is 24th Street, with 18,716 stranded. The proposed shuttles reduce it to 66. Sort by **After shuttles** and SFO rises to the top with 78 unresolved journeys. Inspect any station or download all 50 results in a CSV.
- **[Watch 42s replay](https://metropolis-night-shift.vercel.app/?night=1).** Follow Maya’s last connection in 42 seconds. Jump between the eight scenes, pause to inspect a transfer or open the [second verified run](https://metropolis-night-shift.vercel.app/?night=slow) with more time needed to change vehicles.

The camera tour starts at 5:07 PM Pacific. Use the left and right arrows to change shots, **C** to hide or restore controls, and space to pause. Drag to pan, shift-drag to rotate and scroll to zoom. The seven views use the same timetable and passenger population.

## How the work gets checked

Factory Droid compared both final buses. An independent worker read the structured result back from Board. A network-isolated Vercel Sandbox compared 7,442 hold combinations and checked all 9,674 exported stop times against the original timetable and the proposed changes. Two runs are saved with their [Board events](public/data/trace.json). The public app validates their digests and replays the matching proposal. Other settings run a deterministic simulation in the browser without sending a new request to a provider.

[Operating the Board and Droid workflow](docs/sponsor.md) · [Model, sources and limitations](docs/model.md) · [Map attribution](public/maps/credits.html)

The independent historical simulation combines a November 15, 2026 schedule with November 16, 2025 exit counts. Passenger names, individual timing and disruptions are modeled. The app has no live dispatch connection. Crew availability, vehicle capacity, street routes and transfer paths require field review.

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
