# Replaying the last train

Metropolis asks which scheduled journeys survive a disruption and what an operator could change. A rider is **stranded** if the modeled timetable provides no complete path after that rider is ready. People may have other ways home. No change is sent to a transit agency.

## Two different Sundays

- **Service, November 15, 2026.** BART [closed the track between 24th Street / Mission and Daly City](https://www.bart.gov/news/articles/2026/news20261015) and suspended Green Line trains. The [BART GTFS archive](https://www.bart.gov/schedules/developers/gtfs) provides a one-day replay with 50 stations, 100 active platforms or bus stops, 829 rail trips and 407 bus trips. There are 9,674 scheduled calls. BART published 208 southbound replacement runs, 199 northbound runs and both local and express patterns. The regular rail geometry provides map context. Only the selected day's trips can carry riders.
- **Demand, November 16, 2025.** BART's [hourly origin and destination counts](https://www.bart.gov/about/reports/ridership) describe exits. The [2025 archive](https://afcweb.bart.gov/ridership/origin-destination/date-hour-soo-dest-2025.csv.gz) contributes 18,015 hourly station-pair records covering 66,137 exits from 08:00 Sunday through 02:59 Monday, Pacific time. We excluded same-station trips and zero counts. This previous Sunday a year earlier supplies weights for a scenario. Individual boarding times, names and decisions are simulated.

The [extraction script](../scripts/transit.py) applies service calendars and exceptions. The source feed's publisher metadata lists an earlier end date than its calendars. The Sunday calendar explicitly adds service pattern `Sunday-094` for November 15, an exception removes the standard Sunday pattern, and the [published construction notice](https://www.bart.gov/news/articles/2026/news20261015) corroborates the closure. The airport connector has separate Sunday service IDs.

## The two holds

Consider the 17 origin and destination pairs with exits from midnight through 02:59 on November 17, 2025 that can use the last inbound train and then the Daly City or Millbrae corridor. Assign all 29 weighted trips to that final connection. Twelve end at Daly City, seven at Colma, one at South San Francisco, seven at San Bruno and two at Millbrae. These counts describe a stress test. They cannot establish how many travelers rode a particular train in 2026.

| Trip | Original time | Simulated delay and repair |
| --- | --- | --- |
| 2096728 to 24th Street | Arrive 01:19 | Arrive 01:31 after a 12-minute delay on the final segment |
| 2098132 direct bus | 01:26–01:41 | 01:32–01:47 after a six-minute hold |
| 2096771 to Millbrae | 01:47–02:02 | 01:48–02:03 after a one-minute hold |

All three calls fall on Monday, November 16 in local time. GTFS keeps them on Sunday's service day using hours 25 and 26. The two transfer minimums default to one minute, matching the archive's `transfers.txt` rows for M60-2 → M60-B and M90-B → M90-2. A dispatcher still needs to confirm that real people can make these walks.

For each final bus, hold it only until the delayed train arrival plus the selected transfer time. Apply the same rule to the last train using the revised bus arrival. Each extra minute on the bus can only increase the wait required of the train. Comparing these two minimums therefore yields the shortest combined hold within the two candidate chains. Ties favor the earlier Millbrae arrival. The local bus would need six minutes on the bus and sixteen on the train.

The [recorded verification](sponsor.md) separately searches 7,442 combinations with both holds bounded to 0–60 minutes. Eight of the 9,674 calls change, including the delayed inbound arrival. The second recorded case uses 14 minutes of delay and two minutes to walk. Its holds are nine and five minutes. The browser can also evaluate other values locally. Only a matching recorded case receives its verification file.

## Routing other disruptions

1. Distribute each group's exits across its recorded hour with seeded jitter. Use the latest feasible baseline departure meeting the target exit time, or the earliest scheduled arrival if the target is too early. Set readiness zero to seven minutes before boarding, after any preceding viable option.
2. Keep the groups whose ordinary paths use the affected bus bridge or station for boarding, alighting or an interchange. Both scenarios use the same readiness times and weights.
3. For each destination, scan scheduled connections backwards. Record an earlier departure when it improves arrival time or reduces transfers at the same arrival time. Riders can stay on a vehicle across intermediate stops. A vehicle change requires the selected transfer buffer. The airport connector interchange at Coliseum requires at least four minutes in either direction, as specified in the archive.
4. Reconstruct each path. Check times, trip IDs, legal boarding and alighting and transfer margins. A successful check can still leave riders without a route. Wait and duration averages include only completed journeys. Different completion rates can change the composition of those averages.

### Scenario outcomes

These runs use seed 42 and one minute to change vehicles. The scenario specifies what fails before intervention. The final column counts trips in the entire exported schedule.

| Scenario | Modeled riders | Stranded before | Stranded after | Exported trips |
| --- | ---: | ---: | ---: | ---: |
| Final train 12 minutes late | 29 | 29 | 0 | 1,236 |
| Bridge departures cut 20% | 15,318 | 1,149 | 0 | 1,155 |
| 24th Street closed | 18,731 | 18,716 | 66 | 1,494 |
| 24th Street elevator unavailable | 18,731 | 17,678 | 48 | 1,466 |
| Daly City elevator unavailable | 11,291 | 8,425 | 43 | 1,466 |
| MacArthur elevator unavailable | 9,226 | 3,094 | 4 | 1,696 |

**Fleet.** The incident removes the final 81 of 407 bus departures. The proposed timetable removes 81 across the day, preserving the first and last departures for each distinct stop pattern. Each step ranks candidates by their estimated demand plus the preceding gap in minutes, multiplied by the gap to the next departure. Removed demand moves to the next trip for scoring. The engine then reroutes affected travelers. This heuristic holds trip count fixed. Vehicle hours, crew duties and passenger capacity may differ. In this example the mean wait among completed journeys rises from 12.7 to 13.1 minutes as more travelers reach their destinations.

**Station closure.** Regular services cannot pick up or drop off passengers at the selected station. Through passengers can stay aboard. A run with fewer than two remaining usable calls is withdrawn. The proposal assumes an open curb nearby for a replacement bus.

**Elevator outage.** Treat all modeled rail users changing, entering or leaving at the station as needing step-free access. Block the rail platform while preserving existing curb bus service. At 24th Street and Daly City all 407 bridge runs remain available. At Glen Park and Balboa Park only buses call that day, so the elevator scenario leaves the schedule unchanged. This is a conservative access test. The data gives no count of actual elevator users.

**Shuttle assumptions.** Serve up to two nearby adjacent stations from the regular map, requiring an active rail stop for elevator alternatives. Depart every ten minutes from 07:30 through 02:30 the next day. Estimate each one-way run as two minutes plus the straight-line distance multiplied by 1.35 at 24 km/h, rounded up. Allocate enough vehicles for a round trip and at least three minutes at each turnaround. Check the sequence of each proposed vehicle's runs. The curb coordinates are station proxies. Road alignment, staffing, curb access, actual accessibility, physical capacity, track conflicts and knock-on delays require human review.

## Watching the city

The animated population assigns each of the 66,137 modeled journeys a stable integer in demand order. IDs preserve the origin, destination and recorded exit hour across experiments. The same scenario and seed reconstruct the same person's boarding times, transfers, destination and QR itinerary. Changing the transfer buffer or reassigning a late exit to the last connection can change the departure time.

The city counter covers all stations. At 5:07 PM with default settings, 2,588 people are riding, 2,048 are walking and 528 are waiting. Each active person is drawn individually if in view. Cyan shows riders aboard vehicles, orange shows walking, yellow shows waiting and red shows people without an onward route. A stranded person remains visible for 15 simulated minutes or through the end of the last train experiment. The dispatch result counts the full incident cohort once over the day. It differs from the number of people currently visible.

Passenger positions on vehicles spread along the route for visibility. Walking takes a modeled 8–12 minutes on illustrative neighborhood grids. A walk or road light is not GPS data. The scene uses terrain, building footprints, detailed landmark models, animated traffic and reflected light. Transit paths and people are drawn over the buildings so underground trains remain visible. The sun angle approximates San Francisco on November 15 in Pacific standard time, including dusk and the next day’s early hours. The lighting, clouds, trees and shadows are illustrative. Browsers without WebGL use the flat map with the same service clock.

The playback graph samples active riders every six minutes. Hovering queries the nearest minute. Each trip enters the count when the walk to the first station starts. Trips leave it when the final walk ends or their stranded marker expires. The graph and the moving layer use the same passenger assignments.

The 29-person experiment only retimes its selected cohort. Other riders follow their original paths, including two local bus passengers outside this cohort. Station boards count a boarding or alighting only if its time matches the call shown. The model does not propagate crowding, blocking or track conflicts.

## Testing every station

A browser worker runs the same routing and timetable checks for 50 independent closures. For each case, it removes regular boarding and alighting, evaluates the proposed shuttles, then reports the number stranded in each timetable. The CSV includes affected demand, riders reconnected, extra vehicles, connecting stops and check results. A trip can be affected by several different closures, so the rows must not be summed. Selecting a result reconstructs its complete dispatch plan with the same transfer setting.


## Reproduce and audit

The [committed data](../public/data/transit.json) is sufficient for offline tests. `python3 scripts/transit.py` fetches the source archives, checks both SHA-256 digests and regenerates the data. The upstream timetable URL changes over time. To use exact archived files, pass the GTFS ZIP and hourly CSV.GZ paths as the two arguments. Digests are also recorded under `network.sources`.

Run from the repository root with Node 24 and the project dependencies installed.

```sh
node --test test/engine.test.mjs test/sponsor.test.mjs
```

The tests compare 150 route queries with an independent forward scan. They also reopen every example feed, check every stop time, reconcile group counts in the operations packs and check incident-specific receipts. The operations ZIP includes a printable dispatch memo, driver changes, rider legs, assumptions and a GTFS ZIP. Count each rider group once per phase in the CSV. A journey can span multiple rows. For a recorded case the pack includes the receipt only after validating the pinned digest, source network, scenario, holds and exact exported stop-time hash.

For an independent check, download the [MobilityData 9.0.1 CLI JAR](https://github.com/MobilityData/gtfs-validator/releases/tag/v9.0.1) and use Java 21. Set `JAVA` to the executable path if it is absent from your shell's search path. The script checks the JAR digest, extracts the GTFS archives from the generated operations packs and runs the validator locally.

```sh
node scripts/validate-feed.mjs /path/to/gtfs-validator-9.0.1-cli.jar /tmp/metropolis-reports
```

On December 13, 2026 the delayed train, 20% fleet cut, 24th Street closure and MacArthur elevator exports each produced **zero errors and eight warnings**. Three warnings concerned historical service dates, three concerned source platform coordinates close together, one concerned missing contact information and one concerned omitted route shapes. The closure also produced informational notices for trips displaying their last usable stop as the destination before the closed terminus. Repeated runs produced identical GTFS ZIP digests. The output directory contains the HTML and JSON reports plus a combined `summary.json`. These checks address feed structure and internal consistency. They do not establish operational feasibility.
