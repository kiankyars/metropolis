const cache = new WeakMap()
const clock = m => Math.floor(m / 60) % 24 + ':' + String(m % 60).padStart(2, '0')
const fmt = n => n.toLocaleString('en-US')
const check = (label, ok, detail) => ({ label, ok, detail })
const integer = (n, lo, hi) => {
  if (!Number.isInteger(n) || n < lo || n > hi) throw new RangeError('Expected an integer between ' + lo + ' and ' + hi)
  return n
}
const stationName = (network, id) => network.stations.find(s => s.id === id).name
const journeyLeg = (trip, start, end) => ({
  from: trip.stops[start], to: trip.stops[end], tripId: trip.id, mode: trip.mode, line: trip.line,
  depart: trip.departures[start], arrive: trip.arrivals[end], stops: trip.stops.slice(start, end + 1),
  times: trip.arrivals.slice(start, end + 1), platforms: trip.platforms.slice(start, end + 1)
})

function shift(trip, minutes, start = 0) {
  const move = (m, i) => i >= start ? m + minutes : m
  return { ...trip, arrivals: trip.arrivals.map(move), departures: trip.departures.map(move), shift: minutes }
}

function lateConnection(network, scenario, proposed) {
  const { delay, transfer } = scenario
  const inbound = network.trips.find(t => t.id === '2096728')
  const late = shift(inbound, delay, inbound.stops.length - 1)
  const byDeparture = (a, b) => b.departures[0] - a.departures[0]
  const onward = network.trips.filter(t => t.stops[0] === 'DALY' && t.stops.at(-1) === 'MLBR').sort(byDeparture)[0]
  const buses = network.trips.filter(t => t.mode === 'bus' && t.stops[0] === '24TH' && t.stops.at(-1) === 'DALY').sort(byDeparture)
  const choices = buses.filter(t => t.departures[0] === buses[0].departures[0]).map(bus => {
    const first = Math.max(0, late.arrivals.at(-1) + transfer - bus.departures[0])
    const second = Math.max(0, bus.arrivals.at(-1) + first + transfer - onward.departures[0])
    return { bus, first, second, cost: first + second }
  }).sort((a, b) => a.cost - b.cost || a.second - b.second)
  const best = choices[0]
  const holds = [
    { tripId: best.bus.id, at: '24TH', minutes: best.first },
    { tripId: onward.id, at: 'DALY', minutes: best.second }
  ]
  if (proposed != null) {
    if (!Array.isArray(proposed) || proposed.length !== 2 ||
        !holds.every(h => proposed.some(p => p.tripId === h.tripId && p.at === h.at && p.minutes === h.minutes))) {
      throw new Error('Proposed holds differ from the minimum verified repair')
    }
    for (const h of holds) h.minutes = proposed.find(p => p.tripId === h.tripId).minutes
  }
  const before = network.trips.map(t => t === inbound ? late : t)
  const coach = shift(best.bus, holds[0].minutes)
  const train = shift(onward, holds[1].minutes)
  const after = before.map(t => t === best.bus ? coach : t === onward ? train : t)
  const first = coach.departures[0] - late.arrivals.at(-1)
  const second = train.departures[0] - coach.arrivals.at(-1)
  const actions = holds.filter(h => h.minutes > 0).map(h => {
    const bus = h.at === '24TH'
    const original = bus ? best.bus : onward
    const revised = bus ? coach : train
    return { ...h, title: 'Hold ' + (bus ? 'express bus' : 'Millbrae train') + ' · ' + h.minutes + ' min',
      detail: (bus ? '24th St' : 'Daly City') + ' · ' + h.tripId + ' · ' + clock(original.departures[0]) + ' → ' + clock(revised.departures[0]) + ' AM' }
  })
  if (!actions.length) actions.push({ title: 'Keep the timetable', detail: 'Both connections still have sufficient transfer time.' })
  const checks = [
    check('24th Street transfer', first >= transfer, clock(late.arrivals.at(-1)) + ' → ' + clock(coach.departures[0]) + ' AM · ' + first + ' min'),
    check('Daly City transfer', second >= transfer, clock(coach.arrivals.at(-1)) + ' → ' + clock(train.departures[0]) + ' AM · ' + second + ' min'),
    check('Minimum total hold', choices.every(c => c.cost >= best.cost), choices.length + ' final buses compared · ' + best.cost + ' min total')
  ]
  const groups = []
  for (const [o, d, hour, count] of network.demand) {
    const from = network.stations[o].id, to = network.stations[d].id
    const i = late.stops.indexOf(from)
    if (hour < 24 || i < 0 || i === late.stops.length - 1 || !onward.stops.includes(to)) continue
    groups.push({ from, to, count, hour, ready: late.departures[i], start: i })
  }
  groups.sort((a, b) => Number(b.from === 'MONT' && b.to === 'MLBR') - Number(a.from === 'MONT' && a.to === 'MLBR'))
  const run = (bus, final) => groups.map(g => {
    const legs = [journeyLeg(late, g.start, late.stops.length - 1)]
    if (late.arrivals.at(-1) + transfer <= bus.departures[0]) {
      legs.push(journeyLeg(bus, 0, bus.stops.length - 1))
      if (g.to !== 'DALY' && bus.arrivals.at(-1) + transfer <= final.departures[0]) {
        legs.push(journeyLeg(final, 0, final.stops.indexOf(g.to)))
      }
    }
    return { ...g, legs }
  })
  return { before, after, holds, checks, actions, original: run(best.bus, onward), revised: run(coach, train),
    scope: 'Midnight exits reassigned to the final southbound connection', alternatives: choices.map(c => ({
      tripId: c.bus.id, busHold: c.first, trainHold: c.second, total: c.cost
    })) }
}

// For each destination, scan connections backwards. Keep only the latest
// departure for each arrival time. Staying seated never costs a transfer.
function indexTrips(trips) {
  const arcs = []
  for (const trip of trips) {
    for (let i = 0; i < trip.stops.length - 1; i++) {
      arcs.push({ trip, i, depart: trip.departures[i], arrive: trip.arrivals[i + 1] })
    }
  }
  return arcs.sort((a, b) => b.depart - a.depart || a.arrive - b.arrive)
}

function atOrAfter(options, ready) {
  if (!options?.length || options[0].depart < ready) return null
  let lo = 0, hi = options.length
  while (lo + 1 < hi) {
    const m = (lo + hi) >>> 1
    if (options[m].depart >= ready) lo = m
    else hi = m
  }
  return options[lo]
}

// The published transfers.txt gives the Coliseum airport connector four
// minutes in either direction. Track separate departure profiles there so
// a fast, unreachable train cannot hide a valid later transfer.
const airportSide = platform => platform === 'H10' ? 1 : platform === 'A30-1' || platform === 'A30-2' ? 2 : 0
const interchange = (a, b, minimum) => airportSide(a) * airportSide(b) === 2 ? Math.max(4, minimum) : minimum

function appendPath(list, trip, i, depart, path) {
  const prev = list.at(-1)
  if (prev && (prev.end < path.end || (prev.end === path.end && prev.changes <= path.changes))) return
  if (prev?.depart === depart) list.pop()
  list.push({ trip, i, depart, ...path })
}

function profile(arcs, dest, transfer) {
  return connectionProfile(arcs, dest, transfer).options
}

export function connectionProfile(arcs, dest, transfer) {
  const options = Object.create(null)
  const onBoard = new Map()
  const coliseum = [[], [], []]
  const platforms = ['M-COLS', 'H10', 'A30-1']
  function onward(to, arrival, platform) {
    if (to !== 'COLS' || !airportSide(platform) || transfer >= 4) return atOrAfter(options[to], arrival + transfer)
    let best = null
    for (let j = 0; j < coliseum.length; j++) {
      const path = atOrAfter(coliseum[j], arrival + interchange(platform, platforms[j], transfer))
      if (path && (!best || path.end < best.end || (path.end === best.end && path.changes < best.changes))) best = path
    }
    return best
  }
  for (const { trip, i, depart, arrive } of arcs) {
    const from = trip.stops[i], to = trip.stops[i + 1]
    let path = onBoard.get(trip)
    if (to !== trip.blocked) {
      const next = to === dest ? null : onward(to, arrive, trip.platforms[i + 1])
      if (to === dest || next) {
        const end = next?.end ?? arrive, changes = next ? next.changes + 1 : 0
        if (!path || end < path.end || (end === path.end && changes < path.changes)) {
          path = { out: i + 1, next, end, changes }
          onBoard.set(trip, path)
        }
      }
    }
    if (!path || from === trip.blocked || from === dest) continue
    appendPath(options[from] ??= [], trip, i, depart, path)
    if (from === 'COLS' && transfer < 4) appendPath(coliseum[airportSide(trip.platforms[i])], trip, i, depart, path)
  }
  return { options, onward }
}

function legsOf(path) {
  const legs = []
  for (let p = path; p; p = p.next) legs.push(journeyLeg(p.trip, p.i, p.out))
  return legs
}

export function route(trips, from, to, ready, transfer = 1) {
  return legsOf(atOrAfter(profile(indexTrips(trips), to, transfer)[from], ready))
}

function baseline(network, transfer, seed) {
  const previous = cache.get(network)
  if (previous?.transfer === transfer && previous.seed === seed) return previous.groups
  const arcs = indexTrips(network.trips)
  const groups = []
  const demands = network.stations.map(() => [])
  for (const [o, d, h, n] of network.demand) demands[d].push([network.stations[o].id, h, n])
  let state = seed >>> 0
  const random = () => ((state = Math.imul(1664525, state) + 1013904223 >>> 0) / 4294967296)
  for (const [d, records] of demands.entries()) {
    const to = network.stations[d].id
    const options = profile(arcs, to, transfer)
    for (const [from, hour, count] of records) {
      const variants = options[from]
      if (!variants?.length) continue
      // Exit counts have hour precision. Spread exits inside each hour and
      // infer the latest viable departure on the unmodified service day.
      const buckets = new Map()
      let k = variants.length - 1
      for (let i = 0; i < count; i++) {
        const deadline = 60 * hour + Math.floor(60 * (i + random()) / count)
        while (k > 0 && variants[k - 1].end <= deadline) k--
        const path = variants[k]
        const ready = Math.max(path.depart - Math.floor(8 * random()), (variants[k + 1]?.depart ?? 0) + 1)
        const existing = buckets.get(ready)
        if (existing) existing.count++
        else buckets.set(ready, { from, to, ready, hour, count: 1, path })
      }
      groups.push(...buckets.values())
    }
  }
  cache.set(network, { transfer, seed, groups })
  return groups
}

function affected(group, type, station) {
  for (let p = group.path; p; p = p.next) {
    if (type === 'fleet' ? p.trip.mode === 'bus' :
        p.trip.stops[p.i] === station || p.trip.stops[p.out] === station) return true
  }
  return false
}

function reroute(trips, groups, transfer) {
  const arcs = indexTrips(trips)
  let dest, options
  return groups.map(g => {
    if (dest !== g.to) {
      dest = g.to
      options = profile(arcs, dest, transfer)
    }
    const path = atOrAfter(options[g.from], g.ready)
    return { from: g.from, to: g.to, ready: g.ready, count: g.count, legs: legsOf(path) }
  })
}

function reschedule(network, groups, cut) {
  const buses = network.trips.filter(t => t.mode === 'bus').sort((a,b) => a.departures[0] - b.departures[0])
  const removed = Math.round(buses.length * cut / 100)
  const beforeCut = new Set(buses.slice(buses.length - removed))
  const demand = new Map()
  for (const g of groups) for (let p = g.path; p; p = p.next) {
    if (p.trip.mode === 'bus') demand.set(p.trip, (demand.get(p.trip) || 0) + g.count)
  }
  // Preserve first and last local/express trips in both directions, then
  // remove the smallest marginal delay under a demand-weighted headway model.
  const patterns = new Map()
  for (const bus of buses) {
    const key = bus.stops.join('-')
    if (!patterns.has(key)) patterns.set(key, [])
    patterns.get(key).push({ trip: bus, time: bus.departures[0], count: demand.get(bus) || 0 })
  }
  const afterCut = new Set()
  while (afterCut.size < removed) {
    let best = Infinity, line, index
    for (const pattern of patterns.values()) {
      for (let i = 1; i < pattern.length - 1; i++) {
        const loss = (pattern[i].count + pattern[i].time - pattern[i-1].time) * (pattern[i+1].time - pattern[i].time)
        if (loss < best) { best = loss; line = pattern; index = i }
      }
    }
    if (!line) throw new Error('Too few trips to protect terminal departures')
    line[index+1].count += line[index].count
    afterCut.add(line[index].trip)
    line.splice(index, 1)
  }
  const before = network.trips.filter(t => !beforeCut.has(t))
  const after = network.trips.filter(t => !afterCut.has(t))
  const kept = buses.length - removed
  const actions = [
    { title: 'Protect first and last buses', detail: 'Keep the original service span in both directions.' },
    { title: 'Spread ' + removed + ' cuts across the day', detail: 'Rank each cut by added wait and estimated demand.' },
    { title: 'Retain ' + kept + ' of ' + buses.length + ' trips', detail: 'Recheck all modeled journeys on the new schedule.' }
  ]
  const checks = [
    check('Same bus budget', before.length === after.length, kept + ' departures in both cases'),
    check('Last buses protected', [...patterns.values()].every(p => after.includes(p.at(-1).trip)), 'Local and express service retained')
  ]
  return { before, after, actions, checks, scope: 'Riders using the bus bridge · end-of-day cuts vs distributed cuts' }
}

function accessPlan(network, scenario) {
  const { station, type } = scenario
  const location = network.stations.find(s => s.id === station)
  const stepFree = type === 'elevator'
  const blocks = t => t.stops.includes(station) && (!stepFree || t.mode === 'train')
  const before = network.trips.map(t => blocks(t) ? { ...t, blocked: station } : t)
    .filter(t => !t.blocked || t.stops.filter(s => s !== station).length > 1)
  if (!network.trips.some(blocks)) {
    return { before, after: before, links: [], scope: 'Existing bus bridge riders at ' + location.name,
      actions: [{ title: 'Keep the curb service', detail: 'Only buses serve this stop on the replay date.' }],
      checks: [check('No platform connection', !network.trips.some(blocks), 'The elevator outage does not affect bus access.')] }
  }
  const adjacent = new Set()
  for (const line of network.lines) {
    const index = line.stations.indexOf(station)
    if (index < 0) continue
    if (index > 0) adjacent.add(line.stations[index-1])
    if (index < line.stations.length - 1) adjacent.add(line.stations[index+1])
  }
  const railStops = new Set(network.trips.filter(t => t.mode === 'train').flatMap(t => t.stops))
  const links = network.stations.filter(s => adjacent.has(s.id) && (!stepFree || railStops.has(s.id))).map(s => {
    const km = Math.hypot(111.2 * (s.lat - location.lat), 111.2 * Math.cos(location.lat * Math.PI / 180) * (s.lon - location.lon))
    return { id: s.id, minutes: Math.ceil(2 + km * 1.35 * 60 / 24), km }
  }).sort((a,b) => a.km - b.km).slice(0, 2)
  const after = [...before]
  const actions = []
  for (const { id, minutes } of links) {
    const label = stationName(network, id)
    const headway = 10
    const vehicles = Math.ceil((2 * minutes + 6) / headway)
    actions.push({ title: 'Shuttle to ' + label, detail: minutes + ' min modeled · every ' + headway + ' min · ' + vehicles + ' buses' })
    for (let i = 0, start = 450; start <= 1590; i++, start += headway) {
      for (const direction of [0, 1]) {
        const depart = start + (direction ? minutes + 3 : 0)
        const stops = direction ? [id, station] : [station, id]
        const times = [depart, depart + minutes]
        after.push({ id: ['M', station, id, direction, i].join('-'), routeId: 'M-' + station + '-' + id,
          mode: 'bus', line: 'shuttle', shuttle: true, direction, stops, platforms: stops.map(s => 'M-' + s),
          arrivals: times, departures: times, vehicle: 'M-' + id + '-' + (i % vehicles) })
      }
    }
  }
  const checks = [
    check(stepFree ? 'Rail platform bypassed' : 'Station bypassed',
      after.every(t => t.shuttle || !blocks(t) || t.blocked === station),
      stepFree ? 'Keep any existing curb service available.' : 'Regular services cannot board or drop off here.'),
    check('Shuttle turnaround', verifyShuttles(after), 'At least 3 min between modeled runs on each bus.')
  ]
  return { before, after, actions, checks, links,
    scope: stepFree ? 'Step-free stress test · affected rail journeys assumed to need the elevator' :
      'Journeys boarding, changing or alighting at ' + location.name }
}

function verifyShuttles(trips) {
  const latest = new Map()
  for (const t of trips.filter(t => t.shuttle).sort((a,b) => a.departures[0] - b.departures[0])) {
    const prev = latest.get(t.vehicle)
    if (prev && (prev.arrivals.at(-1) + 3 > t.departures[0] || prev.stops.at(-1) !== t.stops[0])) return false
    latest.set(t.vehicle, t)
  }
  return true
}

function complete(g) {
  return g.legs.at(-1)?.to === g.to
}

function summarize(trips, groups) {
  let total = 0, served = 0, wait = 0, duration = 0
  const load = Object.create(null)
  for (const g of groups) {
    total += g.count
    let previous = g.ready
    const reached = complete(g)
    for (const leg of g.legs) {
      if (reached) wait += (leg.depart - previous) * g.count
      previous = leg.arrive
      load[leg.tripId] = (load[leg.tripId] || 0) + g.count
    }
    if (reached) {
      served += g.count
      duration += (previous - g.ready) * g.count
    }
  }
  return { total, served, stranded: total - served, avgWait: served ? +(wait / served).toFixed(1) : 0,
    avgDuration: served ? +(duration / served).toFixed(1) : 0, trips, load, busCount: trips.filter(t => t.mode === 'bus').length }
}

export { shift, journeyLeg, summarize }
export { baseline, indexTrips, atOrAfter, interchange, legsOf, examples, validConnections }

export function verifyTrips(network, trips) {
  const stations = new Set(network.stations.map(s => s.id))
  const ids = new Set()
  for (const t of trips) {
    if (ids.has(t.id) || t.stops.length < 2 ||
        [t.departures, t.arrivals, t.platforms].some(a => a.length !== t.stops.length)) return false
    ids.add(t.id)
    for (let i = 0; i < t.stops.length; i++) {
      if (!stations.has(t.stops[i]) || !Number.isInteger(t.arrivals[i]) || !Number.isInteger(t.departures[i]) ||
          t.arrivals[i] < 0 || t.departures[i] < t.arrivals[i] || (i > 0 && t.arrivals[i] <= t.departures[i - 1])) return false
    }
  }
  return verifyShuttles(trips)
}

function validConnections(groups, trips, transfer) {
  const index = new Map(trips.map(t => [t.id, t]))
  for (const g of groups) {
    let at = g.from, previous = null
    for (const leg of g.legs) {
      const ready = previous ? previous.arrive + interchange(previous.platforms.at(-1), leg.platforms[0], transfer) : g.ready
      const t = index.get(leg.tripId)
      if (!t || leg.from !== at || leg.depart < ready || t.blocked === at || t.blocked === leg.to) return false
      const i = t.departures.indexOf(leg.depart), j = t.arrivals.indexOf(leg.arrive)
      if (i < 0 || i >= j || t.stops[i] !== at || t.stops[j] !== leg.to) return false
      at = leg.to
      previous = leg
    }
  }
  return true
}

function examples(original, revised, type) {
  const names = ['Maya', 'Theo', 'Sam', 'Nia', 'Alex', 'Kai', 'Sofia', 'Leo']
  const riders = []
  const seen = new Set()
  for (const g of revised.map((g,i) => ({ ...g, old: original[i] })).sort((a,b) => {
    if (type === 'delay') return 0
    const score = g => (complete(g) ? 100 : 0) + (complete(g.old) ? 0 : 100)
      + (g.legs.length === 2 ? 10 : 0) - Math.abs(g.ready - 1360) / 500
    return score(b) - score(a)
  })) {
    const key = g.from + '-' + g.to
    if (seen.has(key)) continue
    seen.add(key)
    riders.push({ id: key, name: names[riders.length], from: g.from, to: g.to, ready: g.ready,
      before: g.old.legs, after: g.legs, beforeServed: complete(g.old), afterServed: complete(g) })
    if (riders.length === names.length) break
  }
  return riders
}

export function simulate(network, input = {}, proposed = null) {
  const scenario = { type: 'delay', station: '24TH', delay: 12, transfer: 1, cut: 20, seed: 42, ...input }
  const { type, transfer, station, cut, seed } = scenario
  if (!['delay', 'closure', 'elevator', 'fleet'].includes(type)) throw new Error('Unknown scenario')
  if (!network.stations.some(s => s.id === station)) throw new Error('Unknown station')
  integer(transfer, 0, 60)
  let plan
  if (type === 'delay') {
    integer(scenario.delay, 0, 180)
    plan = lateConnection(network, scenario, proposed)
  } else {
    if (proposed != null) throw new Error('Holds require the final train scenario')
    const groups = baseline(network, transfer, seed).filter(g => affected(g, type, station))
    plan = type === 'fleet' ? reschedule(network, groups, integer(cut, 0, 97)) : accessPlan(network, scenario)
    plan.original = reroute(plan.before, groups, transfer)
    plan.revised = reroute(plan.after, groups, transfer)
  }
  const { original, revised, before: first, after: last, ...details } = plan
  const before = summarize(first, original), after = summarize(last, revised)
  const riders = examples(original, revised, type)
  details.checks.push(
    check('Timetable integrity', verifyTrips(network, last), fmt(last.length) + ' trips · ordered stop times'),
    check('Journey replay', validConnections(revised, last, transfer) && before.total === after.total,
      fmt(after.served) + ' of ' + fmt(after.total) + ' modeled riders reach their destination')
  )
  return { ...details, before, after, riders, scenario,
    *journeys() {
      for (let i = 0; i < original.length; i++) {
        const g = original[i]
        yield { from: g.from, to: g.to, count: g.count, ready: g.ready,
          before: g.legs, after: revised[i].legs, beforeServed: complete(g), afterServed: complete(revised[i]) }
      }
    }
  }
}

// Preserve OD, exit hour and readiness so a replay can replace just the
// disrupted journeys. Many ready times share the same scheduled itinerary.
export function dayJourneys(network, transfer = 1, seed = 42) {
  const itineraries = new Map()
  return baseline(network, transfer, seed).map(({ from, to, ready, hour, count, path }) => {
    if (!itineraries.has(path)) itineraries.set(path, legsOf(path))
    return { from, to, ready, hour, count, legs: itineraries.get(path) }
  })
}
