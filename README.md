# Metropolis

**If your station closed tonight, could you still get home?**

[Explore the city](https://metropolis-night-shift.vercel.app/) · [Run the night shift](https://metropolis-night-shift.vercel.app/?night=1) · [Test every station](https://metropolis-night-shift.vercel.app/?stress=1) · [Open a rider pass](https://metropolis-night-shift.vercel.app/?case=delay&delay=12&transfer=1&pass=0)

[![San Francisco at night, rendered inside Metropolis](public/metropolis.jpg)](https://metropolis-night-shift.vercel.app/?cinema=1&camera=1)

Metropolis replays 66,137 modeled journeys across 50 Bay Area stations. A dispatcher can take a train out of sequence, close a station or cut bus service, then inspect each affected route and export a replacement timetable. The picture above is a frame from the browser.

## Try it

- **Follow a rider.** Click a moving passenger or choose **Follow a rider**. Close that person’s origin station and choose **Reroute with shuttles**. Compare both itineraries and open the QR pass on another device. Riders without a viable route remain visible in the results.
- **Stress test.** Replay an independent full-day closure at each station. The highest initial count is 24th Street, with 18,716 stranded. The proposed shuttles reduce it to 66. Sort by **After shuttles** and SFO rises to the top with 78 unresolved journeys. Inspect any station or download all 50 results in a CSV.
- **Run the night shift.** Follow Maya’s last connection in 42 seconds. Jump between the eight scenes, pause to inspect a transfer or open the [second verified run](https://metropolis-night-shift.vercel.app/?night=slow) with more time needed to change vehicles.

The camera tour starts at 5:07 PM Pacific. Use the left and right arrows to change shots, **C** to hide or restore controls, and space to pause. Drag to pan, shift-drag to rotate and scroll to zoom. The seven views use the same timetable and passenger population.

## Walk through the decision

The last replacement bus leaves 24th Street at 1:26 AM. A twelve-minute delay puts Maya there at 1:31 AM. Holding the bus six minutes gets everyone to Daly City, where 17 of 29 modeled riders would still miss the last train. Holding that train one more minute gives all 29 a complete route. Maya reaches Millbrae at 2:03 AM.

1. Open [Dispatch](https://metropolis-night-shift.vercel.app/?case=delay) and choose **Find recovery plan**. In **Test holds**, reduce the train hold to zero and watch the rider count change. Restore the plan, then compare the slower local bus.
2. Open **Dispatch log → Inspect run and IDs**. Follow the original Vercel Board task, Factory Droid’s proposal and the independent replay in Vercel Sandbox. The human review stays open.
3. Select **Apply in simulation**, then follow Maya. Scan her QR code from the rider pass. The link reconstructs the revised itinerary without an account.
4. **Export dispatch pack** produces a printable memo, driver timetable, affected rider itineraries, assumptions and a GTFS feed. For either verified scenario, the pack also includes the matching run receipt.
5. [Change the incident](https://metropolis-night-shift.vercel.app/?case=slow). A 14-minute delay with two minutes per transfer needs nine minutes on the bus and five on the train. Or close a station, take an elevator out of service, or remove a share of the 407 replacement bus trips.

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
