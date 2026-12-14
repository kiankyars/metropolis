import {
  atOrAfter, baseline, connectionProfile, examples, indexTrips, interchange,
  journeyLeg, legsOf, shift, summarize, validConnections, verifyTrips,
} from './engine.js'

function crossing(trip, a, b) {
  if (trip.mode !== 'train' || a === b) return -1
  const stops = trip.stops
  for (let i = 0; i < stops.length - 1; i++) {
    if ((stops[i] === a && stops[i + 1] === b) || (stops[i] === b && stops[i + 1] === a)) return i
  }
  return -1
}

export function isRailLink(network, a, b) {
  return network.trips.some((trip) => crossing(trip, a, b) >= 0)
}

function holdTrains(network, { a, b, at, duration }) {
  const queues = new Map([[a, []], [b, []]])
  const delayed = []
  const changes = new Map()
  for (const trip of network.trips) {
    const i = crossing(trip, a, b)
    if (i !== -1 && trip.departures[i] >= at)
      queues.get(trip.stops[i]).push({ trip, i, depart: trip.departures[i] })
  }
  const reopen = at + duration
  for (const [station, queue] of queues) {
    let next = reopen
    for (const { trip, i, depart } of queue.sort((x, y) => x.depart - y.depart)) {
      // Return to the published timetable as soon as the queue has cleared.
      if (depart >= next) break
      const delay = next - depart
      const held = shift(trip, delay, i + 1)
      held.departures[i] = next
      changes.set(trip, { held, i })
      delayed.push({ tripId: trip.id, station, i, depart, release: next, delay })
      next += 2
    }
  }
  const trips = network.trips.map((t) => changes.get(t)?.held ?? t)
  return { trips, changes, delayed: delayed.sort((x, y) => x.depart - y.depart) }
}

function addBridge(network, trips, { a, b, at, duration, fleet }) {
  const [from, to] = [a, b].map((id) => network.stations.find((s) => s.id === id))
  const km = Math.hypot(111.2 * (to.lat - from.lat),
    111.2 * Math.cos((from.lat + to.lat) * Math.PI / 360) * (to.lon - from.lon))
  // Use 14 modeled road km via the Bay Bridge for the Transbay crossing.
  const transbay = (a === 'EMBR' && b === 'WOAK') || (b === 'EMBR' && a === 'WOAK')
  const minutes = Math.ceil(2 + (transbay ? 14 : 1.35 * km) * 60 / 24)
  const response = 5
  if (fleet === 0 || duration <= response) return { minutes, headway: null, vehicles: 0, response }
  // Half the fleet starts at each end. The first bus from the other end
  // must be ready before that pool runs out, unless the link reopens first.
  const cover = Math.min(minutes + 3, duration - response)
  const headway = fleet == null ? 5 : Math.max(5, Math.ceil(cover / (fleet / 2)))
  const available = { [a]: [], [b]: [] }
  let vehicles = 0
  const routeId = 'M-' + a + '-' + b
  for (let depart = at + response; depart < at + duration; depart += headway) {
    for (const direction of [0, 1]) {
      const stops = direction ? [b, a] : [a, b]
      const pool = available[stops[0]]
      const vehicle = pool[0]?.ready <= depart ? pool.shift().vehicle : routeId + '-' + (++vehicles)
      const arrive = depart + minutes
      available[stops[1]].push({ vehicle, ready: arrive + 3 })
      trips.push({
        id: [routeId, direction, depart].join('-'), routeId, vehicle, direction, stops,
        mode: 'bus', line: 'shuttle', shuttle: true, platforms: stops.map((s) => 'M-' + s),
        departures: [depart, arrive], arrivals: [depart, arrive],
      })
    }
  }
  return { minutes, headway, vehicles, response }
}

// Demand is ordered by destination. A single backwards scan serves all
// affected groups going to that station, including transfers at Coliseum.
function router(trips, { at, transfer }) {
  let arcs, dest, routes
  return (to) => {
    if (to !== dest) {
      arcs ??= indexTrips(trips).filter((arc) => arc.depart >= at)
      routes = connectionProfile(arcs, to, transfer)
      dest = to
    }
    return routes
  }
}

function affected(path, changes) {
  for (let p = path; p; p = p.next) {
    const change = changes.get(p.trip)
    if (change && p.out > change.i) return true
  }
  return false
}

function stayOnService(group, changes, transfer, routes) {
  const legs = []
  for (let p = group.path; p; p = p.next) {
    const trip = changes.get(p.trip)?.held ?? p.trip
    const previous = legs.at(-1)
    if (previous && previous.arrive + interchange(previous.platforms.at(-1), trip.platforms[p.i], transfer) > trip.departures[p.i]) {
      const next = routes(group.to).onward(previous.to, previous.arrive, previous.platforms.at(-1))
      return legs.concat(legsOf(next))
    }
    legs.push(journeyLeg(trip, p.i, p.out))
  }
  return legs
}

function reroute(group, before, { at }, trips, routes) {
  const prefix = []
  let best = before
  let end = before.at(-1).to === group.to ? before.at(-1).arrive : Infinity
  for (const leg of before) {
    if (leg.depart >= at) break
    if (leg.arrive < at) {
      prefix.push(leg)
      continue
    }
    // Already aboard. Stay on this vehicle until an actual future call.
    // Staying seated through a station never incurs a transfer penalty.
    const trip = trips.get(leg.tripId)
    const start = trip.departures.indexOf(leg.depart)
    for (let j = start + 1; j < trip.stops.length; j++) {
      const arrival = trip.arrivals[j]
      if (arrival < at) continue
      if (arrival >= end) break
      if (trip.stops[j] === group.to) return [...prefix, journeyLeg(trip, start, j)]
      const path = routes.onward(trip.stops[j], arrival, trip.platforms[j])
      if (path && path.end < end && path.trip !== trip) {
        end = path.end
        best = [...prefix, journeyLeg(trip, start, j), ...legsOf(path)]
      }
    }
    return best
  }
  const previous = prefix.at(-1)
  const path = previous
    ? routes.onward(previous.to, previous.arrive, previous.platforms.at(-1))
    : atOrAfter(routes.options[group.from], group.ready)
  return path && path.end < end ? prefix.concat(legsOf(path)) : best
}

export function disrupt(network, input) {
  const scenario = { transfer: 1, seed: 42, ...input }
  const { type, a, b, at, duration, transfer, seed, fleet } = scenario
  if (type !== 'block' || !isRailLink(network, a, b)) throw new RangeError('Choose two adjacent rail stations')
  if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(duration) || duration < 1 ||
      duration > 1440 || !Number.isSafeInteger(at + duration)) throw new RangeError('Invalid blockage time or duration')
  if (!Number.isInteger(transfer) || transfer < 0 || transfer > 60) throw new RangeError('Invalid transfer time')
  if (fleet !== undefined && (!Number.isInteger(fleet) || fleet < 0 || fleet > 24 || fleet % 2))
    throw new RangeError('Choose an even number of buses from 0 to 24')

  const { trips, changes, delayed } = holdTrains(network, scenario)
  const revised = trips.slice()
  const bridge = addBridge(network, revised, scenario)
  const byId = new Map(trips.map((t) => [t.id, t]))
  const originalRoutes = router(trips, scenario)
  const revisedRoutes = router(revised, scenario)
  const original = []
  const noShuttle = []
  const repaired = []
  const groups = baseline(network, transfer, seed)
  for (const [index, g] of groups.entries()) {
    if (!affected(g.path, changes)) continue
    const { from, to, ready, count, hour } = g
    const legs = stayOnService(g, changes, transfer, originalRoutes)
    const regular = reroute(g, legs, scenario, byId, originalRoutes(to))
    const best = bridge.vehicles ? reroute(g, regular, scenario, byId, revisedRoutes(to)) : regular
    original.push({ index, from, to, ready, count, hour, normal: legsOf(g.path), legs })
    noShuttle.push({ from, to, ready, count, legs: regular })
    repaired.push({ from, to, ready, count, legs: best })
  }
  const before = summarize(trips, original)
  const rerouted = summarize(trips, noShuttle)
  const after = summarize(revised, repaired)
  const riders = examples(original, repaired, type)
  const checks = [
    { label: 'Link closed', ok: trips.every((t) => {
        const i = crossing(t, a, b)
        return i < 0 || t.departures[i] < at || t.departures[i] >= at + duration
      }),
      detail: delayed.length + ' delayed trains · two minutes between queue releases per direction' },
    { label: 'Timetable integrity', ok: verifyTrips(network, revised),
      detail: revised.length + ' trips · three minutes minimum shuttle turnaround' },
    { label: 'Journey replay', ok: before.total === rerouted.total && rerouted.total === after.total &&
        validConnections(original, trips, transfer) && validConnections(noShuttle, trips, transfer) &&
        validConnections(repaired, revised, transfer),
      detail: after.served + ' of ' + after.total + ' affected riders reach their destination' },
  ]
  const actions = [
    { title: 'Hold trains at both stations', detail: duration + ' min closure · ' + delayed.length + ' trains delayed' },
    { title: 'Reroute affected riders', detail: 'Keep journeys already in progress and compare remaining connections.' },
  ]
  if (bridge.vehicles) actions.push({ title: 'Run replacement buses',
    detail: bridge.vehicles + ' buses · ' + bridge.minutes + ' min each way · every ' + bridge.headway + ' min' })
  return {
    scenario, bridge, delayed, before, rerouted, after, riders, checks, actions,
    scope: 'Riders whose scheduled trips change during the blockage or queue recovery',
    *journeys() {
      for (const [i, g] of original.entries()) {
        const { legs, ...group } = g
        const alternate = noShuttle[i].legs
        const next = repaired[i].legs
        yield { ...group, before: legs, rerouted: alternate, after: next,
          beforeServed: legs.at(-1)?.to === g.to, reroutedServed: alternate.at(-1)?.to === g.to,
          afterServed: next.at(-1)?.to === g.to }
      }
    },
  }
}
