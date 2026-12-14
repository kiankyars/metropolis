import { dayJourneys } from './engine.js'

const demand = new WeakMap()

function segmentLoads(network, transfer = 1, seed = 42) {
  const standard = transfer === 1 && seed === 42
  if (standard && demand.has(network)) return demand.get(network)
  const trips = new Map(network.trips.filter((t) => t.mode === 'train').map((t) => [t.id, t]))
  const loads = new Map()
  let first = 1
  const ids = []
  for (const group of dayJourneys(network, transfer, seed)) {
    ids.push(first)
    first += group.count
    for (const leg of group.legs) {
      const trip = trips.get(leg.tripId)
      if (!trip) continue
      if (!loads.has(trip)) loads.set(trip, new Int32Array(trip.stops.length))
      const load = loads.get(trip)
      const end = trip.arrivals.indexOf(leg.arrive)
      for (let i = trip.departures.indexOf(leg.depart); i < end; i++) load[i] += group.count
    }
  }
  const links = new Map()
  for (const trip of trips.values()) {
    for (let i = 0; i < trip.stops.length - 1; i++) {
      const [a, b] = [trip.stops[i], trip.stops[i + 1]].sort()
      if (a === b) continue
      const key = a + '-' + b
      if (!links.has(key)) links.set(key, { a, b, key, calls: [] })
      links.get(key).calls.push({ depart: trip.departures[i], count: loads.get(trip)?.[i] ?? 0 })
    }
  }
  const data = { ids, links: [...links.values()] }
  if (standard) demand.set(network, data)
  return data
}

export function railLinks(network, at, duration) {
  return segmentLoads(network).links.map(({ a, b, key, calls }) => {
    let passengers = 0,
      trains = 0,
      next = Infinity
    for (const call of calls) {
      if (call.depart < at) continue
      next = Math.min(next, call.depart)
      if (call.depart >= at + duration) continue
      passengers += call.count
      trains++
    }
    return { a, b, key, passengers, trains, next }
  })
}

// Draw from scheduled passenger crossings before running either counterfactual.
// Every occupied link has a chance. A link with twice the traffic has twice the weight.
export function drawIncident(network, minute, random = Math.random) {
  const at = Math.floor(minute)
  const duration = 25 + 5 * Math.floor(random() * 8)
  const links = railLinks(network, at, duration)
  const active = links.filter((s) => s.passengers && s.next < at + 10)
  const pool = active.length ? active : links.filter((s) => s.passengers)
  let ticket = random() * pool.reduce((sum, s) => sum + s.passengers, 0)
  for (const { a, b, passengers } of pool) {
    ticket -= passengers
    if (ticket < 0) return { type: 'block', a, b, at, duration, transfer: 1, seed: 42 }
  }
  return null
}

const totals = () => ({ lost: 0, late: 0, stranded: 0 })
export function incidentStats(network, plan) {
  const before = totals(),
    after = totals(),
    rerouted = totals()
  let saved = 0,
    people = 0,
    restored = 0,
    onboard = 0,
    rerouteSaved = 0,
    busSaved = 0,
    busPeople = 0
  const shuttleTrips = new Set(plan.after.trips.filter((t) => t.shuttle).map((t) => t.id))
  const stations = new Map()
  const riders = []
  const ids = segmentLoads(network, plan.scenario.transfer, plan.scenario.seed).ids
  const { at, duration } = plan.scenario
  const clear = at + duration
  let end = clear
  const late = []
  for (const g of plan.journeys()) {
    const due = g.normal.at(-1).arrive
    const arrival = (phase, stats) => {
      if (!g[phase + 'Served']) {
        stats.stranded += g.count
        return null
      }
      const minute = g[phase].at(-1).arrive
      if (minute > due) {
        stats.lost += (minute - due) * g.count
        stats.late += g.count
      }
      end = Math.max(end, minute)
      return minute
    }
    const first = arrival('before', before),
      revised = arrival('after', after),
      other = g.rerouted ? arrival('rerouted', rerouted) : first
    if (first != null && other != null) rerouteSaved += (first - other) * g.count
    if (other != null && revised != null) busSaved += (other - revised) * g.count
    if (revised != null && (other == null || other > revised)) busPeople += g.count
    const usesBus = g.after.some((l) => shuttleTrips.has(l.tripId))
    if (usesBus) onboard += g.count
    if (first != null && revised != null) {
      saved += (first - revised) * g.count
      if (first > revised) people += g.count
    } else if (revised != null) restored += g.count
    if (first == null || first > due || revised == null || revised > due) {
      late.push({ due, first, revised, other, count: g.count })
      const row = stations.get(g.to) ?? { station: g.to, before: 0, after: 0 }
      if (first == null || first > due) row.before += g.count
      if (revised == null || revised > due) row.after += g.count
      stations.set(g.to, row)
    }
    if (first !== revised || first !== due || usesBus) {
      const base = ids[g.index]
      for (let i = 0; i < g.count; i++)
        riders.push({ id: 'rider-' + (base + i), from: g.from, to: g.to, first, revised, due, usesBus })
    }
  }
  riders.sort(
    (a, b) =>
      Number(b.usesBus) - Number(a.usesBus) ||
      (b.first ?? end) - (b.revised ?? end) - ((a.first ?? end) - (a.revised ?? end)) ||
      a.due - b.due,
  )
  const affected = [...stations.values()].sort((a, b) => b.before - a.before)
  const recovery = plan.delayed.reduce((last, trip) => Math.max(last, trip.release), clear)
  end = late.reduce((last, s) => Math.max(last, s.due), Math.max(end, recovery))
  const curve = (field) => {
    const n = new Int32Array(end - at + 2)
    for (const row of late) {
      if (row[field] == null || row[field] <= row.due) continue
      n[row.due - at] += row.count
      n[row[field] - at] -= row.count
    }
    for (let i = 1; i < n.length; i++) n[i] += n[i - 1]
    return n
  }
  const curves = { before: curve('first'), after: curve('revised'), rerouted: curve('other') }
  const delayed = plan.delayed
  function current(minute) {
    const offset = Math.floor(minute) - at
    const queued = delayed.filter((d) => minute >= d.depart && minute < d.release)
    return {
      queued,
      departed: delayed.filter((d) => minute >= d.release).length,
      before: curves.before[offset] ?? 0,
      after: curves.after[offset] ?? 0,
      rerouted: curves.rerouted[offset] ?? 0,
    }
  }
  return {
    before,
    after,
    rerouted,
    busSaved,
    rerouteSaved,
    busPeople,
    saved,
    people,
    restored,
    onboard,
    affected,
    riders,
    current,
    curves,
    clear,
    recovery,
    end,
  }
}
