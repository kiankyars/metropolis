import './pass.css'
import { BusFront, TrainFront, ChevronDown, ArrowRight, createElement } from 'lucide'

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function icon(shape, size = 16) {
  const el = createElement(shape)
  for (const [key, value] of Object.entries({ width: size, height: size, 'stroke-width': 1.85, 'aria-hidden': true })) el.setAttribute(key, value)
  return el.outerHTML
}
const clock = m => (Math.floor(m / 60) % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (m % 1440 < 720 ? ' AM' : ' PM')
const duration = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + m % 60 + ' min' : '')
function calendar(date, minute) {
  const utc = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6), 0, minute)
  return new Date(utc).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function tripLabel(t, l) {
  if (t?.shuttle) return 'Proposed shuttle'
  if (l.mode === 'bus') return l.stops?.length === 2 && t?.stops.length === 2 ? 'Express bus' : 'Local bus'
  if (l.line === 'grey') return 'Airport connector'
  return (l.line ? l.line[0].toUpperCase() + l.line.slice(1) + ' Line' : 'Train')
}
const motif = `<svg class="mp-motif" aria-hidden="true" viewBox="0 0 290 82" fill="none">
 <g stroke="currentColor" stroke-width="1.8">
  <path d="M3 81h71q10 0 17-7l31-31q7-7 17-7h70q10 0 17-7L255 0"/>
  <path d="M26 81h72q10 0 17-7l21-21q7-7 17-7h78q10 0 17-7l42-42"/>
  <path d="M155 84l21-21q7-7 17-7h90"/>
 </g><g stroke="currentColor" stroke-width="2" fill="#0b1825">
  <circle cx="140" cy="36" r="4"/><circle cx="212" cy="36" r="4"/><circle cx="232" cy="46" r="4"/><circle cx="194" cy="56" r="4"/>
 </g></svg>`

export function renderPass(network, plan, rider) {
  if (!rider) return '<article class="mp-card"><div class="mp-empty">No rider is available for this replay.</div></article>'
  const names = new Map(network.stations.map(s => [s.id, s.name]))
  const station = code => escape(names.get(code) ?? code)
  const { before, after, beforeServed, afterServed } = rider
  const start = after[0]?.depart ?? rider.ready
  const end = after.at(-1)?.arrive
  const date = m => calendar(String(network.date), m)
  const nextDay = m => Math.floor(m / 1440) > Math.floor(start / 1440) ? ' <sup>+1</sup>' : ''
  const crossDay = end != null && nextDay(end)
  const scenario = plan.scenario
  const title = rider.affected===false?'Scheduled trip':{
    delay: 'Last train delay',
    fleet: 'Bus shortage',
    closure: 'Station closure',
    elevator: 'Elevator outage'
  }[scenario.type]
  const status = afterServed ? (beforeServed ? 'Connected' : 'Reconnected') : 'Incomplete'
  const extras = afterServed ? duration(end - start) + ' · ' + (after.length === 1 ? 'Direct' : (after.length - 1) + (after.length === 2 ? ' transfer' : ' transfers')) : 'No complete journey'
  const trips = new Map(plan.after.trips.map(t => [t.id, t]))
  const events = after.map((l, i) => {
    const trip = trips.get(l.tripId)
    const wait = i ? l.depart - after[i - 1].arrive : 0
    const gap = i ? `<div class="mp-change">Arr. ${clock(after[i-1].arrive)} · ${wait} min transfer</div>` : ''
    const note = trip?.shuttle ? 'Shuttle ' + escape(l.tripId) : 'Route ' + escape(trip?.routeId ?? '—') + ' · Trip ' + escape(l.tripId)
    const held = plan.holds?.find(h => h.tripId === l.tripId && h.at === l.from)?.minutes
    return `<li>
      <div class="mp-time">${clock(l.depart)}${nextDay(l.depart)}</div>
      <div class="mp-point">${icon(l.mode === 'bus' ? BusFront : TrainFront, 16)}</div>
      <div class="mp-call"><div class="mp-place">${station(l.from)}</div>
        ${gap}
        <div class="mp-mode">${escape(tripLabel(trip, l))} · ${duration(l.arrive - l.depart)}${held ? ` <span class="mp-held">+${held} min hold</span>` : ''}</div>
        <div class="mp-ref">${note}</div>
      </div>
    </li>`
  }).join('')
  const previous = before.map(l => `<li><b>${clock(l.depart)}–${clock(l.arrive)}</b>
    <div>${station(l.from)} → ${station(l.to)}</div></li>`).join('')
  const missed = !beforeServed && scenario.type === 'delay' && before.length
    ? plan.holds.find(h => h.at === before.at(-1).to) : null
  const missedTrip = missed ? plan.before.trips.find(t => t.id === missed.tripId) : null
  const why = beforeServed ? '' : missedTrip
    ? `The last ${missedTrip.mode} was scheduled for ${clock(missedTrip.departures[0])}. The connection needed ${scenario.transfer} min.`
    : `There was no complete route from ${station(rider.from)} to ${station(rider.to)} after ${clock(rider.ready)}.`
  return `<article class="mp-card" aria-label="Simulated rider itinerary">
    <div class="mp-top">
      ${motif}
      <div class="mp-brand"><img src="/mark.svg" width="24" height="24" alt="">Metropolis<span>Simulation</span></div>
      <div class="mp-name">${escape(rider.name)}’s journey <span>${escape(title)}</span></div>
      <div class="mp-codes"><b>${escape(rider.from)}</b>${icon(ArrowRight, 29)}<b>${escape(rider.to)}</b></div>
      <div class="mp-names"><div>${station(rider.from)}</div><div>${station(rider.to)}</div></div>
    </div>
    <div class="mp-paper">
      <div class="mp-summary">
        <div class="mp-result${afterServed ? '' : ' mp-incomplete'}">${status}</div>
        <span>${extras}</span>
      </div>
      <div class="mp-date">${date(start)} · Pacific time</div>
    </div>
    <div class="mp-tear" aria-hidden="true"></div>
    <div class="mp-body">
      ${events ? `<ol class="mp-list" aria-label="Revised itinerary">${events}
        <li class="mp-end"><div class="mp-time">${clock(end)}${nextDay(end)}</div><div class="mp-point"></div>
          <div class="mp-call"><div class="mp-place">${station(after.at(-1).to)}</div>
            <div class="mp-arrive">${afterServed ? 'Arrive' : 'Route ends here'}${crossDay ? ' · ' + date(end) : ''}</div>
          </div>
        </li>
      </ol>` : '<div class="mp-empty">The revised timetable still has no complete route.</div>'}
      <details class="mp-previous">
        <summary>Before the repair <span>${beforeServed ? 'Connected' : 'Stranded'}</span>${icon(ChevronDown,17)}</summary>
        ${previous ? '<ol>' + previous + '</ol>' : ''}
        ${why ? '<div class="mp-why">' + why + '</div>' : ''}
      </details>
      <div class="mp-fine">Historical simulation only. No fare value or live travel guidance.</div>
    </div>
  </article>`
}
