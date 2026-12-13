# The last connection

The dispatch job solves one specific service problem. On BART’s [November 15, 2026 timetable](https://www.bart.gov/dev/schedules/google_transit.zip), the late-night express and local replacement buses both leave 24th St Mission at 1:26 AM. In the simulation train 2096728 reaches that transfer at 1:31 AM, twelve minutes late. The last Millbrae train leaves Daly City at 1:47 AM. All times are local on the following calendar day.

## What runs

1. [Vercel Board](https://vercel.com/docs/board/concepts/tasks) creates three dependent tasks in `metropolis/dispatch`. Independent replay must wait for the proposal. Dispatcher review must wait for replay.
2. The published run used Factory’s `droid exec` in read-only mode. It receives the final departures and the incident in an empty working directory. Droid compares both alternatives and returns the trip IDs, stations, minutes, dispatch brief and limitation as structured data. The runner checks the proposed holds and stores them on the Board task.
3. A second worker reads the proposal back from Board. [Vercel Sandbox](https://vercel.com/docs/sandbox/sdk/javascript) receives the public network, proposed holds, the exported GTFS stop times and two standalone Node scripts. Outbound network access is disabled. The verifier enumerates all 7,442 combinations of two buses and two 0–60 minute holds, checks both transfers and minimizes total holding time. Ties favor earlier arrival at Millbrae. A second check compares every exported arrival, departure, platform and boarding flag against the input service and the proposed changes. The local checks must reproduce the sandbox result.
4. A successful run leaves the final Board task blocked for a dispatcher. The default one-minute minimum matches the archived GTFS transfer rules for M60-2 to M60-B and M90-B to M90-2. Staff would have to check actual platform access, equipment availability and operator limits. The tool has no connection to live dispatch.
5. The runner writes `public/data/evidence.json` after reading back all three task states. It includes service and verifier hashes, the returned proposal, evaluated alternatives, run identifiers and checks. Its SHA-256 covers the minified JSON object excluding the `sha256` field, preserving key order. This catches accidental changes. It cannot authenticate the service providers. The test suite recomputes the result independently.

For the reference incident, six minutes on express bus 2098132 and one minute on train 2096771 preserve both transfers. Choosing local bus 2098133 would require a sixteen-minute hold on the train. These comparisons cover the last bus pair and the final train only. The second run increases the delay to fourteen minutes and requires two minutes per transfer. The express now needs nine minutes and the train needs five. The local would require twenty minutes on the train. The final arrival moves from 2:03 AM to 2:07 AM. Each run checked 9,674 stop times and found eight changed rows. The two reviewed records are in [evidence.json](../public/data/evidence.json) and [evidence-slow-walk.json](../public/data/evidence-slow-walk.json). Other app scenarios run in the browser.

## Evidence and approval

The browser accepts only reviewed runs whose digest is in [receipts.js](../src/receipts.js). It checks the network digest, scenario, successful replay and outstanding dispatcher review before attaching a run. The downloadable pack also checks the exact stop times in its own GTFS feed. SHA-256 binds a record to this release. It does not prove agency authorization. The Board approval task is separate from exporting a draft.

Team members can verify both recorded runs against the hosted Board with `node scripts/sponsor/readback.mjs` after signing into Vercel and linking the same project. This read-only check compares the task dependencies, returned trip holds, replay result and the open approval reason. It fails if any of these have changed.

### Read the Board history

[trace.json](../public/data/trace.json) is a redacted snapshot of the six task threads. The two profiles, `factory-droid` and `vercel-sandbox`, identify the workers running under the operator’s account. The first task initially blocked when SDK credentials were unavailable. The operator resumed it using the signed-in Droid CLI. The second claim on that same task completed successfully. For both runs the replay became ready at the same instant that the proposal completed. Both human reviews remain pending in the snapshot.

To reproduce the snapshot, run `node scripts/sponsor/trace.mjs` with the linked developer login. It reads only the two pinned sets of task IDs, checks the public task text and results, and writes a local trace. It makes no changes to Board. The browser checks a separate digest for the entire trace and matches each workflow to a validated receipt. Event times are in UTC.

## Reproduce offline

Use Node 24 or newer from the repository root. The unit tests use the application dependencies. The optional integration step installs the integration tools and exercises the real Board SDK in memory with a deterministic local solver. Offline mode leaves the published evidence untouched.

```sh
npm ci
node --test test/sponsor.test.mjs
npm ci --prefix scripts/sponsor
node scripts/sponsor/run.mjs --local
```

## Run against the services

The live command creates Board tasks, runs Droid and starts a temporary sandbox. It can consume credits. Use the intended team’s linked Vercel project and a Factory account with a working Droid CLI session. Supply a current project OIDC token through `.env.local`, obtainable with `vercel env pull .env.local` on a linked project. Keep secrets out of the public directory. Run from the project root after installing the integration tools.

```sh
node --env-file=.env.local scripts/sponsor/run.mjs --cli --developer-board --name reference-trial
node --test test/sponsor.test.mjs
```

The `--developer-board` option uses the signed-in team member’s Vercel login for the linked team, reserving the project OIDC credential for Sandbox. Omit the flag if the project already has Board access. Set `DROID_MODEL` to request a model available to the Factory account.

For a fresh incident, specify the delay and minimum transfer time in minutes. This example generates a new trial of the second incident while keeping both published receipts intact.

```sh
node --env-file=.env.local scripts/sponsor/run.mjs --cli --developer-board --delay 14 --transfer 2 --name slow-walk-trial
```

The runner accepts 1–60 minutes of delay and 1–15 minutes to transfer. It checks that the original bus is missed and that some repair fits both 60-minute limits before creating tasks. A custom scenario without a name uses the delay and transfer values in the filename. A new run stays out of the browser until its digest and filename are reviewed and pinned. To recover a failed planning task, append `--resume-plan ID1,ID2,ID3` with the three printed task IDs in their original order. The runner checks the task text, dependencies and blocked state before resuming.

An optional [Factory Droid SDK](https://docs.factory.com/sdk/typescript) path requires `FACTORY_API_KEY`. Omit `--cli` to use a structured session with the read-only `test_holds` tool or add `--plain` to supply the schedule without that tool. The SDK path allows one correction after a failed check. Review the brief and caveat before publishing.
