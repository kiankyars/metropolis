import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { dayJourneys } from '../../src/engine.js'
import { disrupt } from '../../src/disruption.js'

const phases = ['before', 'rerouted', 'after']
const peak = { at: 1027, duration: 45, fleet: 8 }
const required = {
  releaseGap: 2, unchangedUpstream: true, response: 5, turnaround: 3, minHeadway: 5,
  limitFleet: true, preserveBoardings: true, maxArrivalRegression: 0,
}

// Only literals cross the Board handoff. Never evaluate agent-supplied expressions.
export function validatePolicy(policy) {
  const { stress, ...rules } = policy
  assert.deepEqual(rules, required, 'Acceptance rules must match the operational constraints')
  const windows = [[480, 600], [720, 840], [1200, 1320], [1430, 1500]]
  assert(Array.isArray(stress) && stress.length === windows.length)
  for (const [i, entry] of stress.entries()) {
    const { at, duration, fleet } = entry
    assert.deepEqual(entry, { at, duration, fleet })
    assert(Number.isInteger(at) && at >= windows[i][0] && at <= windows[i][1])
    assert(Number.isInteger(duration) && duration >= 10 && duration <= 90)
    assert(Number.isInteger(fleet))
  }
  assert.deepEqual(stress.map((t) => t.fleet).sort((a, b) => a - b), [0, 2, 4, 24])
  assert(new Set(stress.map((t) => t.duration)).size >= 3)
  return policy
}

function linkPairs(network) {
  const keys = new Set()
  for (const t of network.trips) {
    if (t.mode !== 'train') continue
    for (let i = 1; i < t.stops.length; i++) {
      const pair = [t.stops[i - 1], t.stops[i]]
      if (pair[0] !== pair[1]) keys.add(pair.sort().join('/'))
    }
  }
  return [...keys].sort().map((s) => s.split('/'))
}

// Reconstruct the queues from scheduled calls, independently of the simulation's
// delay list. Do not let an omitted or extra trip disappear from the audit.
function inspectRail(network, plan, policy) {
  const { a, b, at, duration } = plan.scenario
  const expected = new Map()
  for (const [from, to] of [[a, b], [b, a]]) {
    const calls = []
    for (const trip of network.trips) {
      if (trip.mode !== 'train') continue
      for (let i = 0; i < trip.stops.length - 1; i++) {
        if (trip.stops[i] === from && trip.stops[i + 1] === to && trip.departures[i] >= at)
          calls.push({ tripId: trip.id, station: from, i, depart: trip.departures[i] })
      }
    }
    let release = at + duration
    for (const call of calls.sort((x, y) => x.depart - y.depart)) {
      if (call.depart >= release) break
      expected.set(call.tripId, { ...call, release, delay: release - call.depart })
      release += policy.releaseGap
    }
  }
  assert.equal(plan.delayed.length, expected.size)
  assert.equal(new Set(plan.delayed.map((d) => d.tripId)).size, expected.size)
  for (const d of plan.delayed) assert.deepEqual(d, expected.get(d.tripId))
  const tables = phases.map((phase) => {
    const byId = new Map(plan[phase].trips.map((t) => [t.id, t]))
    assert.equal(byId.size, plan[phase].trips.length)
    assert.equal([...byId.values()].filter((t) => !t.shuttle).length, network.trips.length)
    if (phase !== 'after') assert.equal(byId.size, network.trips.length)
    return byId
  })
  for (const t of network.trips) {
    const change = expected.get(t.id)
    const actual = tables[0].get(t.id)
    assert.deepEqual(actual, tables[1].get(t.id))
    assert.deepEqual(actual, tables[2].get(t.id))
    for (const k of ['mode', 'routeId', 'stops', 'platforms', 'direction', 'line']) assert.deepEqual(actual[k], t[k])
    assert.equal(actual.arrivals.length, t.stops.length)
    assert.equal(actual.departures.length, t.stops.length)
    for (let i = 0; i < t.stops.length; i++) {
      assert.equal(actual.arrivals[i], t.arrivals[i] + (change && i > change.i ? change.delay : 0))
      assert.equal(actual.departures[i], t.departures[i] + (change && i >= change.i ? change.delay : 0))
    }
  }
  return tables
}

function inspectBuses(plan, policy) {
  const { a, b, at, duration, fleet } = plan.scenario
  const { minutes, vehicles, headway, response } = plan.bridge
  const runs = plan.after.trips.filter((t) => t.shuttle).sort((x, y) => x.departures[0] - y.departures[0])
  const last = new Map()
  assert.equal(response, policy.response)
  assert(Number.isSafeInteger(minutes) && minutes > 0)
  for (const bus of runs) {
    const [start, end] = bus.arrivals
    assert.equal(bus.mode, 'bus')
    assert.equal(bus.stops.length, 2)
    assert.deepEqual([...bus.stops].sort(), [a, b].sort())
    assert.deepEqual(bus.arrivals, bus.departures)
    assert.equal(end - start, minutes)
    assert(start >= at + response && start < at + duration)
    assert(bus.vehicle)
    const prev = last.get(bus.vehicle)
    if (prev) {
      assert.equal(prev.stops[1], bus.stops[0])
      assert(start >= prev.arrivals[1] + policy.turnaround, 'Insufficient shuttle turnaround')
    }
    last.set(bus.vehicle, bus)
  }
  assert.equal(vehicles, last.size)
  assert(vehicles <= fleet, 'Fleet exceeded')
  if (!fleet || duration <= response) {
    assert.equal(runs.length, 0)
    assert.equal(headway, null)
    return
  }
  // Count vehicles needed by each candidate frequency up to the first
  // possible return from the opposite terminal, or until service stops.
  let tightest = policy.minHeadway
  while (Math.min(duration - response, minutes + policy.turnaround) > tightest * fleet / 2) tightest++
  assert.equal(headway, tightest)
  const departures = []
  for (let t = at + response; t < at + duration; t += headway) departures.push(t)
  for (const id of [a, b]) assert.deepEqual(runs.filter((r) => r.stops[0] === id).map((r) => r.departures[0]), departures)
}

function inspectJourney(group, phase, table, { at, transfer }) {
  const legs = group[phase]
  const boardings = (items) => items.filter((l) => l.depart < at).map((l) => [l.tripId, l.from, l.depart])
  assert.deepEqual(boardings(legs), boardings(group.normal), 'Changed a prior boarding')
  for (const [i, leg] of group.normal.entries()) {
    if (leg.depart >= at) break
    if (leg.arrive < at) assert.deepEqual(legs[i], leg)
    else assert(legs[i].arrive >= at, 'Passenger left a moving train before the incident')
  }
  let station = group.from, ready = group.ready, platform
  for (const l of legs) {
    const trip = table.get(l.tripId)
    assert(trip && station === l.from)
    const i = trip.departures.indexOf(l.depart)
    const j = trip.arrivals.indexOf(l.arrive)
    assert(i >= 0 && i < j && trip.stops[i] === station && trip.stops[j] === l.to)
    const beforeAirport = platform === 'H10'
    const afterAirport = trip.platforms[i] === 'H10'
    const extra = station === 'COLS' && beforeAirport !== afterAirport && platform &&
      /^A30-[12]$/.test(beforeAirport ? trip.platforms[i] : platform)
    const wait = platform ? Math.max(transfer, extra ? 4 : 0) : 0
    assert(l.depart >= ready + wait, 'Unreachable transfer')
    assert.deepEqual(l.stops, trip.stops.slice(i, j + 1))
    assert.deepEqual(l.times, trip.arrivals.slice(i, j + 1))
    ready = l.arrive
    station = l.to
    platform = trip.platforms[j]
  }
  assert.equal(group[phase + 'Served'], station === group.to)
  return station === group.to ? ready : Infinity
}

export function inspectCase(network, day, plan, policy) {
  const tables = inspectRail(network, plan, policy)
  inspectBuses(plan, policy)
  const changes = new Map(plan.delayed.map((d) => [d.tripId, d.depart]))
  const count = [0, 0, 0]
  let total = 0
  const iter = plan.journeys()
  for (const [index, original] of day.entries()) {
    if (!original.legs.some((l) => l.arrive > changes.get(l.tripId))) continue
    const g = iter.next().value
    assert(g && g.index === index, 'Affected rider missing or out of order')
    assert.deepEqual(g.normal, original.legs)
    for (const key of ['from', 'to', 'hour', 'ready', 'count']) assert.equal(g[key], original[key])
    total += g.count
    let deadline = Infinity
    for (const [i, phase] of phases.entries()) {
      const arrival = inspectJourney(g, phase, tables[i], plan.scenario)
      if (arrival === Infinity) count[i] += g.count
      assert(arrival <= deadline + policy.maxArrivalRegression, 'Routing made a journey worse')
      deadline = arrival
    }
  }
  assert(iter.next().done)
  for (const [i, phase] of phases.entries()) {
    assert.equal(plan[phase].total, total)
    assert.equal(plan[phase].stranded, count[i])
    assert.equal(plan[phase].served, total - count[i])
  }
  const { a, b, at, duration, fleet } = plan.scenario
  return { a, b, at, duration, fleet, affected: total, delayed: changes.size, waiting: count[0],
    rerouted: count[1], after: count[2], vehicles: plan.bridge.vehicles }
}

export function auditRail(network, policy) {
  validatePolicy(policy)
  const day = dayJourneys(network, 1, 42)
  const pairs = linkPairs(network)
  const results = []
  for (const [i, [a, b]] of pairs.entries()) {
    for (const params of [peak, policy.stress[i % policy.stress.length]]) {
      const scenario = { type: 'block', a, b, ...params, transfer: 1, seed: 42 }
      const plan = disrupt(network, scenario)
      assert.deepEqual(plan.scenario, scenario)
      results.push(inspectCase(network, day, plan, policy))
    }
  }
  const affected = results.reduce((n, r) => n + r.affected, 0)
  const delayed = results.reduce((n, r) => n + r.delayed, 0)
  const checks = [
    { label: 'Rail queues', ok: true, detail: delayed + ' delayed trains across ' + results.length + ' incidents. Both directions checked.' },
    { label: 'Original timetable', ok: true, detail: 'All upstream calls preserved. All downstream times match the delay.' },
    { label: 'Bus assignments', ok: true, detail: 'Fleet limits, frequency, response and turnaround verified.' },
    { label: 'Rider continuity', ok: true, detail: affected + ' affected journeys checked across scenarios, including prior boardings.' },
    { label: 'Arrival times', ok: true, detail: 'Rerouting and adding buses never worsened a modeled arrival.' },
  ]
  return { links: pairs.length, tested: results.length, checks, results }
}

if (import.meta.main) {
  const read = (path) => JSON.parse(readFileSync(path))
  console.log(JSON.stringify(auditRail(read('public/data/transit.json'), read('policy.json'))))
}
