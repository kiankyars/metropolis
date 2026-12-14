# Rail blockage replay

The [saved run](../public/data/rail-check.json) covers **96 incidents on 48 rail links** from the November 15, 2026 timetable. All five checks passed in Vercel Sandbox and the results matched the local replay. Dispatcher review remains open.

[Replay the Mission closure](https://metropolis-night-shift.vercel.app/?case=block&a=16TH&b=24TH&at=1439&duration=61&fleet=4&transfer=1). At 11:59 PM, the link between 16th Street and 24th Street closes for 61 minutes. Nine trains and 244 modeled riders are affected. Waiting for delayed trains leaves 51 people with no complete route. Rerouting on existing service reduces that to 40. Four replacement buses bring the number to 35. These are simulated journeys based on historical demand.

## Coverage

The checker enumerates distinct pairs of consecutive stations on scheduled trains. It combines opposing directions, skips repeated calls at the same station and excludes existing bus routes. Each link gets the 5:07 PM case and one additional case. The checker sorts the pairs by station code and cycles through the four additional cases in order.

| Start, Pacific | Closure | Bus limit | Links |
|---|---:|---:|---:|
| 5:07 PM | 45 min | 8 | 48 |
| 8:23 AM | 90 min | 0 | 12 |
| 12:59 PM | 10 min | 24 | 12 |
| 8:59 PM | 47 min | 2 | 12 |
| 11:59 PM | 61 min | 4 | 12 |

Each case starts from the original service day with seed 42 and a one-minute minimum transfer. Changing between the airport connector and mainline at Coliseum requires four minutes. The run counts 839 train delays and 106,300 affected rider journeys across cases. A train or rider can appear in multiple cases. Other choices of clock, closure duration and fleet run locally in the browser.

## Board history

The [redacted task history](../public/data/rail-trace.json) records three hosted Board tasks, their dependencies, UTC event times and results. The replay became ready when the Factory proposal completed. Dispatcher review became ready when the Sandbox check completed and remains blocked for approval. The worker names are Board profiles. The trace omits account identities and credentials. Run `node --test test/rail-trace.test.mjs` to check the handoffs against the saved policy and replay digest.

## How the checks work

1. A Vercel Board workflow creates three dependent tasks in `metropolis/dispatch`. The first worker runs Factory Droid in an empty directory. The prompt describes the simulation constraints, four time windows and available fleet sizes. Droid encodes the constraints and selects the four additional incidents. The runner accepts only the declared JSON fields, fixed safety margins and allowed test ranges. It never evaluates generated code.
2. A second worker reads the proposal back from Board. A temporary Vercel Sandbox with outbound network access disabled receives the public timetable and demand, simulator sources, [audit script](../scripts/sponsor/rail-audit.mjs) and validated policy. The same inputs run locally. Both copies use the application’s simulator to generate plans. The checker reconstructs the expected queues from the source timetable and tests the plans independently of their built-in checks.
3. The checker verifies that each direction waits for reopening and releases its queue at two-minute intervals. It checks every original call, including the arrival at the holding station, and the delay through all later stops. Replacement buses start after five minutes. Their spacing must be at least five minutes and as frequent as the allowed fleet and three-minute turnaround permit.
4. The checker compares each affected rider group with its normal journey, checks prior boardings and connections against the revised timetable, and reconciles the rider totals. Rerouting on existing service must never worsen arrival compared with waiting. Adding buses must never worsen arrival compared with rerouting. A missing complete trip counts as an infinite arrival time.
5. The replay task records the Sandbox identifiers and a digest of the results after the local and remote outputs agree. The runner reads the completed tasks and the blocked dispatcher review back from Board. The public receipt identifies the source files by SHA-256. Its final digest covers the minified JSON object in field order with the `sha256` field removed.

The checks establish consistency with the modeled timetable. They do not determine the best response to every possible incident. The model holds trains at the two adjacent stations and propagates delays downstream. It assumes sufficient room for those queues, available crews, unconstrained vehicle capacity and a separate road route. It estimates road distance as 1.35 times straight-line distance, with 14 modeled road kilometers via the Bay Bridge for Embarcadero to West Oakland. It uses 24 km/h and adds two minutes per shuttle trip. Street traffic, physical transfer paths and real fleet availability require separate review.

## Reproduce the result

Run from the repository root with Node.js 24 or newer. The test checks the pinned digest, all four source hashes and the 96 results offline. It also injects invalid schedules and policies to exercise rejection paths.

```sh
node --test test/rail-check.test.mjs test/disruption.test.mjs
```

To compare the recorded claims with the hosted Board tasks, use the linked project's signed-in Vercel account.

```sh
npm ci --prefix scripts/sponsor
node scripts/sponsor/rail-check.mjs --readback
```

A fresh run creates new Board tasks and consumes Factory and Vercel resources. It requires the signed-in Droid CLI and the project's current Sandbox OIDC token in `.env.local`. Use an unused output filename to preserve the reviewed record. A fresh proposal may select different stress cases.

```sh
mkdir -p output
node --env-file=.env.local scripts/sponsor/rail-check.mjs --live --output output/rail-repeat.json
node scripts/sponsor/rail-check.mjs --readback --output output/rail-repeat.json
```

To resume interrupted work, add `--resume ID1,ID2,ID3` with the three printed task IDs in order. The runner validates the task text and dependencies and leaves dispatcher review open.
