import './pass.css'
import { BusFront, TrainFront, ChevronDown, createElement } from 'lucide'

const escape = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function icon(shape, size = 16) {
  const el = createElement(shape)
  for (const [key, value] of Object.entries({ width: size, height: size, 'stroke-width': 1.85, 'aria-hidden': true })) {
    el.setAttribute(key, value)
  }
  return el.outerHTML
}
const clock = (m) =>
  (Math.floor(m / 60) % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (m % 1440 < 720 ? ' AM' : ' PM')
const duration = (m) =>
  m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : '')
function calendar(date, minute) {
  const utc = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6), 0, minute)
  return new Date(utc).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function tripLabel(trip, leg) {
  if (trip?.shuttle) return 'Proposed shuttle'
  if (leg.mode === 'bus') return leg.stops?.length === 2 && trip?.stops.length === 2 ? 'Express bus' : 'Local bus'
  if (leg.line === 'grey') return 'Airport connector'
  return leg.line ? leg.line[0].toUpperCase() + leg.line.slice(1) + ' Line' : 'Train'
}

export function renderPass(network, plan, rider) {
  if (!rider) return '<article class="mp-card"><div class="mp-empty">No rider found for this trip.</div></article>'
  const names = new Map(network.stations.map((s) => [s.id, s.name]))
  const station = (code) => escape(names.get(code) ?? code)
  const { before, after, beforeServed, afterServed } = rider
  const start = after[0]?.depart ?? rider.ready
  const end = after.at(-1)?.arrive
  const date = (m) => calendar(String(network.date), m)
  const nextDay = (m) => Math.floor(m / 1440) > Math.floor(start / 1440)
  const time = (m) => {
    const [digits, period] = clock(m).split(' ')
    return `<div class="mp-time">${digits} <span>${period}</span>${nextDay(m) ? '<sup>+1</sup>' : ''}</div>`
  }
  const scenario = plan.scenario
  const scheduled = scenario.type === 'normal' || rider.affected === false
  const title = scheduled ? 'Scheduled trip' : {
    delay: 'Last train delay',
    block: 'Track closure',
    fleet: 'Bus shortage',
    closure: 'Station closure',
    elevator: 'Elevator outage',
  }[scenario.type]
  const block = scenario.type === 'block' && !scheduled
  const saved = block && beforeServed && afterServed ? before.at(-1).arrive - end : 0
  const status = saved > 0 ? duration(saved) + ' earlier'
    : afterServed ? (beforeServed ? 'Connected' : 'Reconnected') : 'Incomplete'
  const previousTitle = {
    delay: 'Without holds',
    block: 'Delayed service',
    fleet: 'Before rescheduling',
    closure: 'Without shuttles',
    elevator: 'Without shuttles',
  }[scenario.type]
  const changes = after.length - 1
  const extras = afterServed
    ? duration(end - start) + ' · ' + (changes ? changes + (changes === 1 ? ' transfer' : ' transfers') : 'Direct')
    : 'No complete route'
  const trips = new Map(plan.after.trips.map((t) => [t.id, t]))
  const events = after.map((leg, i) => {
    const arrival = after[i - 1]?.arrive
    const gap = i ? `<div class="mp-change">Arr. ${clock(arrival)} · ${leg.depart - arrival} min transfer</div>` : ''
    const held = plan.holds?.find((h) => h.tripId === leg.tripId && h.at === leg.from)?.minutes
    const mode = tripLabel(trips.get(leg.tripId), leg)
    return `<li>
      <div>${time(leg.depart)}${held ? `<div class="mp-held">${held} min hold</div>` : ''}</div>
      <div class="mp-call">
        <div class="mp-place">${station(leg.from)}</div>
        ${gap}
        <div class="mp-mode">${icon(leg.mode === 'bus' ? BusFront : TrainFront, 15)}${escape(mode)} · ${duration(leg.arrive - leg.depart)}</div>
      </div>
    </li>`
  }).join('')
  const references = after.map((leg) => {
    const trip = trips.get(leg.tripId)
    const note = trip?.shuttle
      ? 'Shuttle ' + escape(leg.tripId)
      : 'Route ' + escape(trip?.routeId ?? '—') + ' · Trip ' + escape(leg.tripId)
    return `<li><b>${escape(leg.from)}</b><span class="mp-ref">${note}</span></li>`
  }).join('')
  const previous = before.map((leg) => `<li><b>${clock(leg.depart)}–${clock(leg.arrive)}</b>
    <div>${station(leg.from)} → ${station(leg.to)}</div></li>`).join('')
  const incident = block
    ? `<div class="mp-date">${station(scenario.a)} ↔ ${station(scenario.b)}<br>Closed ${clock(scenario.at)}–${clock(scenario.at + scenario.duration)}</div>`
    : ''
  const missed = !beforeServed && scenario.type === 'delay' && before.length
    ? plan.holds.find((h) => h.at === before.at(-1).to) : null
  const missedTrip = missed ? plan.before.trips.find((t) => t.id === missed.tripId) : null
  const why = beforeServed ? '' : missedTrip
    ? `The last ${missedTrip.mode} was scheduled for ${clock(missedTrip.departures[0])}. The transfer takes ${scenario.transfer} min.`
    : `There was no complete route from ${station(rider.from)} to ${station(rider.to)} after ${clock(rider.ready)}.`
  return `<article class="mp-card" aria-label="Simulated rider itinerary">
    <div class="mp-top">
      <div class="mp-brand"><img src="/mark.svg" width="22" height="22" alt="">Metropolis<span>Bay Area</span></div>
      <div class="mp-name">${escape(rider.name)}’s journey <span>${escape(title)}</span></div>
      <div class="mp-codes"><b>${escape(rider.from)}</b><span aria-hidden="true"></span><b>${escape(rider.to)}</b></div>
      <div class="mp-names"><div>${station(rider.from)}</div><div>${station(rider.to)}</div></div>
    </div>
    <div class="mp-body">
      <div class="mp-summary">
        <span>${extras}</span>
        <div class="mp-result${afterServed ? '' : ' mp-incomplete'}">${status}</div>
      </div>
      <div class="mp-date">${date(start)} · Pacific time</div>
      ${incident}
      ${events ? `<ol class="mp-list" aria-label="Revised itinerary">${events}
        <li class="mp-end">${time(end)}
          <div class="mp-call"><div class="mp-place">${station(after.at(-1).to)}</div>
            <div class="mp-arrive">${afterServed ? 'Arrival' : 'Route ends here'}${nextDay(end) ? ' · ' + date(end) : ''}</div>
          </div>
        </li>
      </ol>` : `<div class="mp-empty">No route to ${station(rider.to)} after ${clock(rider.ready)}.</div>`}
      ${scheduled ? '' : `<details class="mp-previous">
        <summary>${previousTitle} <span>${beforeServed ? (block ? 'Arr. ' + clock(before.at(-1).arrive) : 'Connected') : 'Stranded'}</span>${icon(ChevronDown, 16)}</summary>
        ${previous ? '<ol>' + previous + '</ol>' : ''}
        ${why ? '<div class="mp-why">' + why + '</div>' : ''}
      </details>`}
      ${references ? `<details class="mp-trips"><summary>Route and trip IDs ${icon(ChevronDown, 16)}</summary><ol>${references}</ol></details>` : ''}
      <div class="mp-fine">Historical simulation · No fare value</div>
    </div>
  </article>`
}
