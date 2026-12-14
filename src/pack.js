import { strToU8, unzipSync, zipSync } from 'fflate'
import { exportFeed } from './export.js'
import { verifyReceipt } from './receipts.js'

function localTime(m) {
  if (m == null) return ''
  const h = Math.floor(m / 60)
  return String(h % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + (h >= 24 ? ' +1' : '')
}

const pretty = n => n.toLocaleString('en-US')
const cell = v => '"' + String(v ?? '').replaceAll('"', '""') + '"'
const row = values => values.map(cell).join(',') + '\r\n'
const html = v => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function timetable(network, plan, names) {
  const source = new Map(network.trips.map(t => [t.id, t]))
  const before = new Map(plan.before.trips.map(t => [t.id, t]))
  const after = new Map(plan.after.trips.map(t => [t.id, t]))
  const changes = []
  for (const trip of [...network.trips, ...plan.after.trips.filter(t => !source.has(t.id))]) {
    const original = source.get(trip.id)
    const incident = before.get(trip.id)
    const repair = after.get(trip.id)
    if (original === incident && incident === repair) continue
    for (let i = 0; i < trip.stops.length; i++) {
      const id = trip.stops[i]
      const skipped = repair?.blocked === id
      const moved = original && repair && original.arrivals[i] !== repair.arrivals[i]
      const restored = !incident && original && repair
      if (original && repair && !moved && !skipped && !restored) continue
      const action = !repair ? 'Cancel' : !original ? 'Add shuttle' : skipped ? 'No boarding or exit' :
        restored ? 'Restore' : incident.arrivals[i] === repair.arrivals[i] ? 'Late arrival' : i === 0 ? 'Hold departure' : 'Revised call'
      const time = t => t?.departures[i]
      changes.push({ minute: time(repair) ?? time(original), action, trip: trip.id,
        route: trip.routeId, mode: trip.mode, block: trip.vehicle, station: names.get(id), platform: trip.platforms[i],
        source: localTime(time(original)), before: localTime(time(incident)), after: localTime(time(repair)),
        arrival: localTime(repair?.arrivals[i]), delta: repair && original ? time(repair) - time(original) : '' })
    }
  }
  changes.sort((a,b) => a.minute - b.minute || a.trip.localeCompare(b.trip))
  let csv = row(['Action','Mode','Route','Trip','Shuttle block','Station','Platform','Original departure PT',
    'Incident departure PT','Revised arrival PT','Revised departure PT','Change from original (min)'])
  for (const c of changes) csv += row([c.action, c.mode, c.route, c.trip, c.block, c.station, c.platform, c.source, c.before, c.arrival, c.after, c.delta])
  return { changes, csv }
}

function riderSheet(plan, names) {
  const lines = [row(['Group','Modeled riders','Origin','Destination','Ready PT','Phase','Result','Leg',
    'Mode','Trip','Board at','Departure PT','Alight at','Arrival PT','Wait (min)'])]
  let i = 0, total = 0, served = 0
  for (const g of plan.journeys()) {
    total += g.count
    if (g.afterServed) served += g.count
    const id = ++i
    for (const phase of ['before','after']) {
      const info = [id, g.count, names.get(g.from), names.get(g.to), localTime(g.ready), phase,
        g[phase + 'Served'] ? 'Reached destination' : 'No complete route']
      if (!g[phase].length) lines.push(row([...info, '', '', '', '', '', '', '', '']))
      let previous = g.ready
      for (const [j, leg] of g[phase].entries()) {
        lines.push(row([...info, j+1, leg.mode, leg.tripId, names.get(leg.from), localTime(leg.depart),
          names.get(leg.to), localTime(leg.arrive), leg.depart - previous]))
        previous = leg.arrive
      }
    }
  }
  if (total !== plan.after.total || served !== plan.after.served) throw new Error('Rider totals failed reconciliation')
  return lines.join('')
}

function assumptions(network, plan) {
  const { type, transfer, seed } = plan.scenario
  const method = {
    delay: 'Use 00:00 through 02:59 exits on November 17, 2025 between stations served by the last inbound train and those on the Millbrae connection. Reassign this group to the last train as a stress test. Compare both final southbound buses and minimize total hold minutes while protecting both transfers. The simulated delay affects the final inbound segment only.',
    fleet: 'In the incident, remove the last requested share of bridge departures by time. In the repair, cut the same number across the day. Keep the first and last runs for each stop pattern, then trim trips by estimated added waiting cost. The cost uses observed demand weights and the gaps between neighboring departures. This heuristic constrains trip counts, not vehicle hours.',
    closure: 'Prevent boarding, changing and alighting at the affected station. Trains may pass through. The model assumes an open curb by the station for proposed shuttle stops.',
    elevator: 'Test the case where every affected trip requires step-free access. Block rail boarding and alighting while retaining any existing curb service. The model assumes accessible substitute service from a nearby curb. It does not estimate actual elevator use.'
  }
  return [
    'METROPOLIS   /   SIMULATION NOTES',
    'Historical exercise for November 15, 2026. No live service or rider instructions.',
    '',
    'How to read the files',
    'Open dispatch.html first. All times use Pacific local time. A +1 suffix means Monday, November 16. GTFS retains service-day hours of 24 or greater.',
    'The timetable lists calls that differ from either the source or incident. See the feed for all unchanged calls. The rider CSV represents modeled groups. Count each group once, even when several legs or phases appear.',
    '',
    'Model',
    method[type],
    type !== 'delay' && 'Spread exits within each hour with seed ' + seed + '. Infer the latest feasible baseline trip by each target exit time, using the first available arrival if needed. Set readiness zero to seven minutes before departure, after any preceding viable option. Replay affected journeys with a backward scan of timetable connections.',
    plan.links?.length && 'Shuttles link up to two adjacent stations. Estimate travel as two minutes plus 1.35 times straight-line distance at 24 km/h, rounded up. Proposed service starts at 07:30 with ten-minute gaps and at least three minutes at turnarounds. Curb positions use station coordinates as placeholders.',
    'Changing vehicles requires at least ' + transfer + ' min. Changing between the airport connector and mainline trains at Coliseum requires at least four minutes. Mean wait includes initial boarding and transfers on completed journeys. A stranded rider has no complete trip in the modeled schedule.',
    'The simulation does not confirm passenger capacity, walking paths, movements beyond the modeled network, crew availability, track conflicts or agency approval. It does not determine what happened to actual riders.',
    '',
    'Source data',
    'Bay Area Rapid Transit published the original timetable and aggregated exit data. Metropolis selected one service day and applied the scenario changes.',
    'https://www.bart.gov/news/articles/2026/news20261015',
    'https://www.bart.gov/schedules/developers/gtfs',
    'https://www.bart.gov/about/reports/ridership',
    'The historical demand sample includes ' + pretty(network.sources.demandCount) + ' distinct-station exits from November 16, 2025 at 08:00 through November 17 at 02:59.',
    'GTFS source SHA-256  ' + network.sources.gtfsSha256,
    'Demand source SHA-256  ' + network.sources.demandSha256
  ].filter(line => typeof line === 'string').join('\n') + '\n'
}

function dispatch(plan, names, changes, receipt, passes) {
  const { scenario, before, after } = plan
  const title = {
    delay: 'Protect the final Millbrae connection',
    fleet: 'Keep the bus bridge running through the last train',
    closure: 'Restore access near ' + names.get(scenario.station),
    elevator: 'Restore step-free access near ' + names.get(scenario.station)
  }[scenario.type]
  const incident = {
    delay: 'The last inbound train reaches 24th Street / Mission ' + scenario.delay + ' min late.',
    fleet: 'The bus bridge loses ' + scenario.cut + '% of scheduled trips.',
    closure: 'Regular service cannot pick up or drop off passengers here.',
    elevator: 'The station elevator is unavailable in this exercise.'
  }[scenario.type]
  const explain = after.stranded ?
    'Review alternate transport for ' + pretty(after.stranded) + ' riders who still lack a complete journey.' :
    'All modeled riders have a scheduled path. Confirm available capacity and physical transfer times before any operational decision.'
  const calls = changes.slice(0, 12).map(c => '<tr><td>' + [c.action, c.trip, c.station, c.source || '—', c.after || '—'].map(html).join('</td><td>') + '</td></tr>').join('')
  const parts = [
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Metropolis · Dispatch review</title>',
    '<style>body{background:#eef2f3;margin:0;color:#12232a;font:15px/1.5 system-ui,sans-serif}main{max-width:850px;margin:24px auto;background:white;padding:36px}header,footer{border-top:3px solid #07816c;padding-top:12px}header{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font:600 13px monospace;letter-spacing:.08em}h1{line-height:1.15;letter-spacing:-.035em;margin:28px 0 12px}h2{font-size:18px;margin:24px 0 8px}p{margin:7px 0}section{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:14px}th,td{padding:6px 10px 6px 0;text-align:left;white-space:nowrap;border-bottom:1px solid #d5dddd}th{color:#366568}footer{margin-top:20px;font-size:13px}a{color:#006554}li{margin:4px 0}ul,ol{padding-left:22px}strong{color:#055f50}@media(max-width:700px){main{margin:0;padding:18px}}@media print{main{margin:0;padding:0}body{background:white;font-size:12px}table{font-size:11px}td,th{white-space:normal;padding:4px}section{overflow:visible}footer{break-inside:avoid}}</style>',
    '<main><header><span>METROPOLIS / DISPATCH REVIEW</span><span>SIMULATION ONLY · 15 NOV 2026</span></header>',
    '<h1>' + html(title) + '</h1><p>' + html(incident) + ' Allow ' + scenario.transfer + ' min per transfer.</p>',
    '<h2>Modeled impact</h2><p><strong>' + pretty(before.stranded) + ' → ' + pretty(after.stranded) + ' stranded</strong> among ' + pretty(after.total) + ' modeled riders. ' + html(explain) + '</p>',
    '<p>' + html(plan.scope) + '.</p>',
    ...(passes ? ['<p><a href="rider-passes.html">Print ' + pretty(after.total) + ' individual rider passes</a> · Scan each code to compare the original and revised journeys.</p>'] : []),
    '<h2>Proposed changes</h2><ol>' + plan.actions.map(a => '<li><b>' + html(a.title) + '</b> &nbsp; ' + html(a.detail) + '</li>').join('') + '</ol>',
    '<h2>Driver timetable</h2><p>Pacific time · +1 means the following day. <a href="driver-timetable.csv">All ' + pretty(changes.length) + ' changed calls</a></p>',
    '<section><table><thead><tr><th>Action</th><th>Trip</th><th>Station</th><th>Original</th><th>Revised</th></tr></thead><tbody>' + calls + '</tbody></table></section>',
    '<h2>Replay checks</h2><ul>' + plan.checks.map(c => '<li>' + html(c.label) + ' &nbsp; ' + html(c.detail) + '</li>').join('') + '</ul>',
    receipt ? '<p>Factory proposed these holds. A Vercel Sandbox checked ' + pretty(receipt.tested) + ' options and ' + pretty(receipt.totalRows) + ' stop times. ' +
      '<a href="verification.json">Open the recorded run</a></p><p>' + html(receipt.report.caveat) + '</p>' : '',
    '<footer><p><a href="rider-itineraries.csv">Rider itineraries</a> · <a href="assumptions.txt">Assumptions and sources</a> · <a href="replay.gtfs.zip">GTFS feed</a></p>',
    'Historical exercise using Bay Area Rapid Transit data. This proposal has no agency authorization and makes no changes to actual service.</footer></main></html>'
  ]
  return parts.join('\n')
}

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

async function verifiedReceipt(evidence, plan, network, feed) {
  if (!await verifyReceipt(evidence, network, plan.scenario)) return null
  const { holds } = evidence.report
  if (holds.length !== plan.holds.length ||
      !plan.holds.every(h => holds.some(r => r.at === h.at && r.minutes === h.minutes && r.tripId === h.tripId)) ||
      await digest(unzipSync(feed)['stop_times.txt']) !== evidence.stopTimesSha256) return null
  return evidence
}

export async function exportPack(network, scenario, plan, evidence = null) {
  const feed = await exportFeed(network, scenario, plan)
  const names = new Map(network.stations.map(s => [s.id, s.name]))
  const { changes, csv } = timetable(network, plan, names)
  const receipt = await verifiedReceipt(evidence, plan, network, feed)
  const passes = plan.scenario.type === 'delay' ? (await import('./passes.js')).renderPasses(network, plan) : null
  return zipSync({
    'dispatch.html': strToU8(dispatch(plan, names, changes, receipt, passes)),
    ...(passes ? { 'rider-passes.html': strToU8(passes) } : {}),
    ...(receipt ? { 'verification.json': strToU8(JSON.stringify(receipt, null, 2) + '\n') } : {}),
    'driver-timetable.csv': strToU8(csv),
    'rider-itineraries.csv': strToU8(riderSheet(plan, names)),
    'assumptions.txt': strToU8(assumptions(network, plan)),
    'replay.gtfs.zip': [feed, { level: 0 }]
  }, { level: 6, mtime: new Date(2026, 10, 15) })
}
