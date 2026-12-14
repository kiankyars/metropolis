import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import { dayJourneys, verifyTrips } from '../src/engine.js'
import { disrupt, isRailLink } from '../src/disruption.js'

const incident = { type: 'block', a: 'MONT', b: 'POWL', at: 1027, duration: 45, transfer: 1, seed: 42 }
const plan = disrupt(network, incident)
const phases = ['before', 'rerouted', 'after']
const end = (g, phase) => g[phase + 'Served'] ? g[phase].at(-1).arrive : Infinity

test('a closure queues each direction independently and changes only the departure and downstream calls', () => {
  const { a, b, at, duration } = incident
  assert.deepEqual(plan.scenario, incident)
  assert(plan.checks.every((c) => c.ok))
  assert.deepEqual(plan.rerouted.trips, plan.before.trips)
  assert(verifyTrips(network, plan.after.trips))
  assert.equal(plan.delayed.length, 19)
  assert(plan.delayed.some((d) => d.depart >= at + duration))
  for (const station of [a, b]) {
    const queue = plan.delayed.filter((d) => d.station === station)
    assert(queue.length > 1)
    for (const [j, d] of queue.entries()) {
      assert.equal(d.release, at + duration + 2 * j)
      assert.equal(d.delay, d.release - d.depart)
    }
  }
  for (const [index, trip] of network.trips.entries()) {
    const held = plan.before.trips[index]
    const change = plan.delayed.find((d) => d.tripId === trip.id)
    if (!change) assert.equal(held, trip)
    else {
      assert.equal(held.id, trip.id)
      assert.deepEqual(held.stops, trip.stops)
      assert.deepEqual(held.arrivals, trip.arrivals.map((v, i) => v + (i > change.i ? change.delay : 0)))
      assert.deepEqual(held.departures, trip.departures.map((v, i) => v + (i >= change.i ? change.delay : 0)))
    }
    for (const [i, id] of held.stops.entries()) {
      if ((id === a && held.stops[i + 1] === b) || (id === b && held.stops[i + 1] === a))
        assert(held.departures[i] < at || held.departures[i] >= at + duration)
    }
  }
})

test('rider identities, previous stops and onboard vehicles survive the incident in every routing mode', () => {
  const normal = dayJourneys(network)
  const { at } = incident
  let previous = -1, people = 0, onboard = 0, repaired = 0, diverted = 0
  for (const g of plan.journeys()) {
    assert(g.index > previous)
    previous = g.index
    const old = normal[g.index]
    for (const key of ['from', 'to', 'hour', 'ready', 'count']) assert.equal(g[key], old[key])
    assert.deepEqual(g.normal, old.legs)
    people += g.count
    if (g.normal.some((leg, i) => g.before[i]?.tripId !== leg.tripId)) repaired += g.count
    assert(end(g, 'rerouted') <= end(g, 'before'))
    assert(end(g, 'after') <= end(g, 'rerouted'))
    if (g.after.some((l) => l.line === 'shuttle')) {
      assert(end(g, 'after') < end(g, 'rerouted'))
      diverted += g.count
    }
    for (const phase of phases) {
      const prev = g.normal.filter((l) => l.depart < at)
      const current = g[phase].filter((l) => l.depart < at)
      assert.equal(prev.length, current.length)
      for (const [i, leg] of prev.entries()) {
        assert.equal(current[i].tripId, leg.tripId)
        assert.equal(current[i].depart, leg.depart)
        if (leg.arrive < at) assert.deepEqual(current[i], leg)
        else {
          onboard++
          assert(current[i].arrive >= at)
          const stops = leg.times.filter((m) => m < at).length
          assert.deepEqual(current[i].times.slice(0, stops), leg.times.slice(0, stops))
          assert.deepEqual(current[i].stops.slice(0, stops), leg.stops.slice(0, stops))
        }
      }
    }
  }
  assert(onboard && repaired && diverted)
  assert.equal(people, 3909)
  for (const phase of phases) assert.equal(plan[phase].total, people)
  assert(plan.before.avgDuration > plan.rerouted.avgDuration)
  assert(plan.rerouted.avgDuration > plan.after.avgDuration)
})

test('the bridge uses the fastest feasible headway given fleet, response, service window and turnaround', () => {
  for (const [fleet, duration, headway] of [[0, 60, null], [2, 60, 40], [4, 60, 20], [6, 60, 14],
    [4, 26, 11], [24, 60, 5], [4, 5, null]]) {
    const p = disrupt(network, { ...incident, a: 'WOAK', b: 'EMBR', fleet, duration })
    const runs = p.after.trips.filter((t) => t.shuttle)
    assert.equal(p.bridge.headway, headway)
    assert.equal(p.bridge.minutes, 37)
    assert.equal(p.bridge.vehicles, new Set(runs.map((r) => r.vehicle)).size)
    assert(p.bridge.vehicles <= fleet)
    assert(verifyTrips(network, p.after.trips))
    if (!headway) {
      assert.equal(runs.length, 0)
      assert.deepEqual(p.after, p.rerouted)
      continue
    }
    for (const station of ['WOAK', 'EMBR']) {
      const departures = runs.filter((t) => t.stops[0] === station).map((t) => t.departures[0])
      assert.equal(departures.length, Math.ceil((duration - 5) / headway))
      departures.forEach((depart, i) => assert.equal(depart, incident.at + 5 + i * headway))
    }
  }
})

test('late riders retain their last reachable stop and can regain a missed connection', () => {
  const p = disrupt(network, { ...incident, a: '16TH', b: '24TH', at: 1470, duration: 90 })
  assert(p.before.stranded > p.after.stranded)
  assert(p.after.stranded > 0)
  assert(p.checks.every((c) => c.ok))
  for (const g of p.journeys()) {
    for (const phase of phases) {
      assert(g[phase].length)
      assert.equal(g[phase].at(-1).to === g.to, g[phase + 'Served'])
    }
  }
})

test('accepts real rail links and idle periods while rejecting bus segments, repeated stops and invalid inputs', () => {
  for (const [a, b] of [['COLS', 'OAKL'], ['SFIA', 'SBRN'], ['MLBR', 'SBRN']]) {
    assert(isRailLink(network, a, b))
    const p = disrupt(network, { ...incident, a, b, at: 1590, fleet: 0 })
    assert.equal(p.delayed.length, 0)
    assert.equal(p.after.total, 0)
    assert.deepEqual([...p.journeys()], [])
    assert(p.checks.every((c) => c.ok))
  }
  for (const invalid of [
    { a: '24TH', b: 'DALY' }, { a: 'SFIA', b: 'SFIA' }, { a: 'missing' },
    { at: 1000.5 }, { duration: 0 }, { fleet: 3 }, { fleet: 26 }, { transfer: -1 },
  ]) assert.throws(() => disrupt(network, { ...incident, ...invalid }), RangeError)
})
