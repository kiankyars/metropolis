import { strToU8, zipSync } from 'fflate'
import QRCode from 'qrcode'
import { createRiderIndex } from './crowd.js'
import { exportFeed } from './export.js'
import { incidentStats } from './incident.js'
import { linkFor, readLink } from './links.js'

const pretty = (n) => n.toLocaleString('en-US')
const pad = (n) => String(n).padStart(2, '0')
const time = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}${m >= 1440 ? ' +1' : ''}`
const csv = (row) => row.map((x) => '"' + String(x ?? '').replaceAll('"', '""') + '"').join(',') + '\r\n'
const escape = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function timetable(network, plan, names) {
  const source = new Map(network.trips.map((t) => [t.id, t]))
  const calls = []
  for (const trip of plan.after.trips) {
    const original = source.get(trip.id)
    for (const [i, stop] of trip.stops.entries()) {
      const arrival = trip.arrivals[i]
      const departure = trip.departures[i]
      if (original && original.arrivals[i] === arrival && original.departures[i] === departure) continue
      const action = !original
        ? 'Add shuttle'
        : arrival === original.arrivals[i]
          ? 'Hold departure'
          : 'Delayed stop'
      calls.push({
        departure,
        row: csv([
          action,
          trip.routeId,
          trip.id,
          trip.vehicle,
          i + 1,
          names.get(stop),
          trip.platforms[i],
          original && time(original.arrivals[i]),
          original && time(original.departures[i]),
          time(arrival),
          time(departure),
          original && departure - original.departures[i],
        ]),
      })
    }
  }
  return (
    csv([
      'Action',
      'Route',
      'Trip',
      'Vehicle',
      'Stop sequence',
      'Station',
      'Platform',
      'Scheduled arrival PT',
      'Scheduled departure PT',
      'Arrival PT',
      'Departure PT',
      'Delay (min)',
    ]) +
    calls
      .sort((a, b) => a.departure - b.departure)
      .map((c) => c.row)
      .join('')
  )
}

function riderSheet(network, plan, names, origin) {
  const index = createRiderIndex(network, plan.scenario.transfer, plan.scenario.seed)
  index.bind(plan)
  const itinerary = (legs) =>
    legs
      .map(
        (l) =>
          `${l.mode} ${l.tripId} · ${names.get(l.from)} ${time(l.depart)} → ${names.get(l.to)} ${time(l.arrive)}`,
      )
      .join(' / ')
  const rows = [
    csv([
      'Rider',
      'Origin',
      'Destination',
      'Ready PT',
      'Scheduled arrival PT',
      'Delayed service arrival PT',
      'Rerouted arrival PT',
      'Minutes saved',
      'Rider pass',
      'Scheduled itinerary',
      'Delayed service itinerary',
      'Rerouted itinerary',
    ]),
  ]
  let example
  for (const group of index.groups) {
    const g = group.change
    if (!g) continue
    const before = g.beforeServed ? g.before.at(-1).arrive : null
    const after = g.afterServed ? g.after.at(-1).arrive : null
    const saved = before !== null && after !== null ? before - after : null
    const arrivals = [
      names.get(g.from),
      names.get(g.to),
      time(g.ready),
      time(g.normal.at(-1).arrive),
      before === null ? 'No route' : time(before),
      after === null ? 'No route' : time(after),
      saved,
    ]
    const routes = [itinerary(g.normal), itinerary(g.before), itinerary(g.after)]
    const shuttle = g.after.some((leg) => leg.line === 'shuttle')
    for (let n = group.first; n < group.first + group.count; n++) {
      const id = 'rider-' + n
      const url = linkFor(origin, plan.scenario, id)
      rows.push(csv([id, ...arrivals, url, ...routes]))
      if (
        !example ||
        (shuttle && !example.shuttle) ||
        (shuttle === example.shuttle && (saved ?? -1) > (example.saved ?? -1))
      ) {
        example = { n, url, from: names.get(g.from), to: names.get(g.to), before, after, saved, shuttle }
      }
    }
  }
  if (rows.length - 1 !== plan.after.total) throw new Error('The rider count differs from the incident report')
  return { riders: rows.join(''), example }
}

const styles = `
*{box-sizing:border-box}
body{margin:0;background:#e9eae5;color:#202320;font:15px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:800px;padding:40px;margin:24px auto;background:white}
header,footer,aside{display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid;padding-top:12px}
header,footer{flex-wrap:wrap;font-size:13px}
header{border-width:3px;font-weight:650}
h1,h2{letter-spacing:-.035em;line-height:1.15;margin:26px 0 8px;text-wrap:balance}
h1{font-size:30px}
h2{font-size:20px}
p{margin:6px 0}
a,strong{color:#0a604d}
table{border-collapse:collapse;width:100%;margin:14px 0}
th,td{text-align:right;padding:7px 0 7px 8px;border-bottom:1px solid #d7dad6}
th:first-child,td:first-child{padding-left:0;text-align:left}
th{font-size:13px}
tbody th{font-size:inherit;font-weight:450}
aside,footer{margin-top:22px;break-inside:avoid}
aside svg{display:block;width:118px;height:auto}
small{display:block;color:#4a514d;font-size:13px;line-height:1.45}
@media(max-width:600px){body{font-size:14px}main{margin:0;padding:18px}h1{font-size:24px}aside svg{width:100px}}
@page{margin:.55in}
@media print{
  body{font-size:11pt;background:white}main{margin:0;padding:0}
  h1{font-size:21pt}h2{font-size:15pt}small,header,footer,thead th{font-size:9.5pt}
  h1,h2,aside,footer{margin-top:14pt}th,td{padding-block:4pt}
  a{color:inherit}aside svg{width:1.25in}
}`

async function riderExample(example) {
  if (!example) return ''
  const { n, url, from, to, before, after, shuttle } = example
  const qr = await QRCode.toString(url, { type: 'svg', margin: 4 })
  const arrival = (minute) => (minute === null ? 'no complete route' : 'arrives at ' + time(minute))
  return `<aside><div><b>Rider ${n} · ${escape(from)} → ${escape(to)}</b>
    <p>Delayed service · ${arrival(before)}<br>${shuttle ? 'Via shuttle' : 'Rerouted'} · ${arrival(after)}</p>
    <a href="${escape(url)}">Open rider pass</a></div>
    <a aria-label="Rider ${n} pass" href="${escape(url)}">${qr}</a></aside>`
}

function shuttleService({ scenario, bridge, after }, { onboard, busSaved }) {
  if (!bridge.vehicles) {
    return scenario.fleet === 0
      ? 'No buses assigned. Riders can switch to other scheduled services.'
      : 'The track reopens before the first shuttle can depart. Riders can switch to other scheduled services.'
  }
  const departures = after.trips.filter((trip) => trip.shuttle).map((trip) => trip.departures[0])
  const serviceWindow =
    departures.length > 2
      ? `every ${bridge.headway} min each way from ${time(Math.min(...departures))} to ${time(Math.max(...departures))}`
      : `one departure each way at ${time(departures[0])}`
  const buses =
    scenario.fleet == null
      ? `${bridge.vehicles} buses`
      : `${bridge.vehicles} of ${scenario.fleet} available buses`
  return `${buses} · ${bridge.minutes} min per trip · ${serviceWindow}.<br>
    ${pretty(onboard)} shuttle ${onboard === 1 ? 'rider' : 'riders'} · ${pretty(busSaved)} passenger minutes saved compared with rerouting on existing services alone.`
}

async function report(network, plan, names, origin, example) {
  const { scenario, bridge, delayed, after } = plan
  const { a, b, at, duration } = scenario
  const stats = incidentStats(network, plan)
  const { before: base, after: revised, people, saved } = stats
  const stations = escape(names.get(a)) + ' ↔ ' + escape(names.get(b))
  const date = network.date
  const dateText = new Date(
    Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6)),
  ).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
  const row = (label, key) =>
    `<tr><th scope="row">${label}</th><td>${pretty(base[key])}</td><td>${pretty(revised[key])}</td></tr>`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Metropolis · ${stations} · Incident report</title><style>${styles}</style></head>
<body><main>
<header><span>Metropolis / Incident report</span><span>Simulation · ${dateText}</span></header>
<h1>${stations}</h1>
<p>Track closed ${time(at)}–${time(at + duration)} · ${duration} min · Pacific time</p>
<p>${pretty(delayed.length)} delayed ${delayed.length === 1 ? 'service' : 'services'} · ${pretty(after.total)} affected ${after.total === 1 ? 'rider' : 'riders'}</p>
<h2>Passenger impact</h2>
<table><thead><tr><th scope="col">Affected journeys</th><th scope="col">Delayed service</th><th scope="col">${bridge.vehicles ? 'With shuttles' : 'Rerouted'}</th></tr></thead>
<tbody>${row('Passenger minutes lost', 'lost')}${row('Late arrivals', 'late')}${row('Unfinished trips', 'stranded')}</tbody></table>
<p><strong>${pretty(saved)} passenger minutes saved</strong> · ${pretty(people)} ${people === 1 ? 'rider arrives' : 'riders arrive'} earlier.</p>
<small>Lost minutes count only delays past the scheduled arrival. Savings include early arrivals and compare riders who finish under both plans. Unfinished trips carry no time estimate.</small>
<h2>Shuttle service</h2>
<p>${shuttleService(plan, stats)}</p>
<small>The first plan keeps riders on delayed trains. The second allows changes en route. The simulation assumes available seats and crews. Street access and travel times need field review.</small>
${await riderExample(example)}
<footer><a href="${escape(linkFor(origin, scenario))}">Replay incident</a>
<a href="driver-timetable.csv">Driver timetable</a><a href="rider-itineraries.csv">Rider itineraries</a>
<a href="replay.gtfs.zip">GTFS feed</a></footer>
<small>+1 marks the next day. The driver timetable lists changed stops and shuttle runs. Each rider has one row and a personal link. Historical simulation using BART schedules and ridership counts.</small>
</main></body></html>`
}

export async function exportIncident(
  network,
  plan,
  origin = globalThis.location?.origin ?? 'https://metropolis-night-shift.vercel.app',
) {
  const { scenario } = plan
  const replay = readLink(new URL(linkFor(origin, scenario)).search, network).scenario
  if (
    scenario.type !== 'block' ||
    replay.type !== 'block' ||
    scenario.transfer !== replay.transfer ||
    scenario.seed !== replay.seed
  ) {
    throw new Error('This incident cannot be replayed from a rider link')
  }
  const feed = await exportFeed(network, scenario, plan)
  const names = new Map(network.stations.map((s) => [s.id, s.name]))
  const { riders, example } = riderSheet(network, plan, names, origin)
  return zipSync(
    {
      'incident.html': strToU8(await report(network, plan, names, origin, example)),
      'driver-timetable.csv': strToU8(timetable(network, plan, names)),
      'rider-itineraries.csv': strToU8(riders),
      'replay.gtfs.zip': [feed, { level: 0 }],
    },
    { level: 6, mtime: new Date(2026, 10, 15) },
  )
}
