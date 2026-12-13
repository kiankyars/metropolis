# Metropolis

**Which departure should a dispatcher hold to get the last rider home?**

[Open the simulation](https://metropolis-bay.vercel.app/) · [Try a two-minute transfer](https://metropolis-bay.vercel.app/?case=slow) · [Open Maya’s rider pass](https://metropolis-bay.vercel.app/?case=delay&delay=12&transfer=1&pass=0)

The last replacement bus leaves 24th Street at 1:26 AM. A twelve-minute delay puts Maya there at 1:31 AM. Holding the bus six minutes gets everyone to Daly City, where 17 of 29 modeled riders would still miss the last train. Holding that train one more minute gives all 29 a complete route. Maya reaches Millbrae at 2:03 AM.

## Walk through the decision

1. Open **Find recovery plan**. In **Test holds**, reduce the train hold to zero and watch the rider count change. Restore the plan, then compare the slower local bus.
2. Open **Dispatch log → Inspect run and IDs**. Follow the original Vercel Board task, Factory Droid’s proposal and the independent replay in Vercel Sandbox. The human review stays open.
3. Select **Apply in simulation**, then follow Maya. Scan her QR code from the rider pass. The link reconstructs the revised itinerary without an account.
4. **Export dispatch pack** produces a printable memo, driver timetable, full rider itineraries, assumptions and a GTFS feed. For either verified scenario, the pack also includes the matching run receipt.
5. Change the incident. A 14-minute delay with two minutes per transfer needs nine minutes on the bus and five on the train. Or close a station, take an elevator out of service, or remove a share of the 407 replacement bus trips.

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
