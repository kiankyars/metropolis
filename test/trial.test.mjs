import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import { simulate, verifyTrips } from '../src/engine.js'
import { createCrowd } from '../src/crowd.js'
import { makeNetwork } from '../src/map-geo.js'
import { replayHolds } from '../src/trial.js'

const plan = simulate(network)

test('replaying either checked proposal reproduces the full timetable and every modeled itinerary', () => {
  for (const [scenario, bus, train] of [
    [{}, 6, 1],
    [{ delay: 14, transfer: 2 }, 9, 5],
  ]) {
    const checked = simulate(network, scenario)
    const trial = replayHolds(checked, bus, train)
    assert.deepEqual(trial.after, checked.after)
    assert.deepEqual(trial.holds, checked.holds)
    assert.deepEqual(trial.riders, checked.riders)
    assert.deepEqual([...trial.journeys()], [...checked.journeys()])
    assert(trial.checks.some((check) => !check.ok))
    assert(checked.checks.every((check) => check.ok))
  }
})

test('both transfer thresholds depend on the incident and the bus selected', () => {
  const slow = simulate(network, { delay: 14, transfer: 2 })
  for (const [source, bus, train, choice, mission, daly] of [
    [plan, 5, 1, 0, 29, 0],
    [plan, 6, 0, 0, 0, 17],
    [plan, 6, 1, 0, 0, 0],
    [plan, 6, 1, 1, 0, 17],
    [plan, 6, 16, 1, 0, 0],
    [slow, 6, 1, 0, 29, 0],
    [slow, 8, 5, 0, 29, 0],
    [slow, 9, 4, 0, 0, 17],
    [slow, 9, 5, 0, 0, 0],
  ]) {
    const trial = replayHolds(source, bus, train, choice)
    const { after, times, riders } = trial
    assert(verifyTrips(network, after.trips))
    assert.deepEqual([times.missedBus, times.missedTrain, after.stranded], [mission, daly, mission + daly])
    assert.equal(after.served, 29 - mission - daly)
    assert.equal(riders[0].name, 'Maya')
    assert.equal(riders[0].after.at(-1).to, mission ? '24TH' : daly ? 'DALY' : 'MLBR')
    assert.equal(after.load[trial.holds[0].tripId] ?? 0, 29 - mission)
    assert.equal(after.load[trial.holds[1].tripId] ?? 0, mission || daly ? 0 : 17)
    const groups = [...trial.journeys()]
    assert.equal(
      groups.reduce((n, g) => n + (g.afterServed ? g.count : 0), 0),
      after.served,
    )
    for (const group of groups) {
      assert.equal(group.afterServed, group.after.at(-1).to === group.to)
      for (const leg of group.after) {
        const vehicle = after.trips.find((t) => t.id === leg.tripId)
        const start = vehicle.stops.indexOf(leg.from)
        assert.equal(leg.depart, vehicle.departures[start])
        assert.deepEqual(leg.times, vehicle.arrivals.slice(start, start + leg.stops.length))
      }
    }
  }
})

test('the same 29 people move between Mission, the held buses and the train at the chosen times', () => {
  const geometry = makeNetwork(network)
  const crowd = createCrowd(network, geometry)
  crowd.setPlan(plan)
  const ids = []
  const { total } = crowd.getStats()
  for (let i = 1; i <= total; i++) {
    if (crowd.getPerson(i).affected) ids.push(i)
  }
  assert.equal(ids.length, 29)
  const positions = (minute) => ids.map((id) => crowd.position(id, minute))
  const mission = positions(1540)
  const missed = replayHolds(plan, 5, 1)
  crowd.setPlan(missed, plan.scenario, 'after')
  assert.deepEqual(positions(1540), mission)
  assert.equal(crowd.stationStats('24TH', 1540).stranded, 29)
  const partial = replayHolds(missed, 6, 0)
  crowd.setPlan(partial, plan.scenario, 'after')
  const aboard = positions(1540)
  assert(aboard.every((point, i) => Math.hypot(point[0] - mission[i][0], point[1] - mission[i][1]) > 1))
  assert.equal(crowd.sample(1547).stranded, 17)
  assert.equal(crowd.stationStats('DALY', 1547).leaving, 12)
  assert.equal(crowd.stationStats('DALY', 1547).stranded, 17)
  const saved = replayHolds(partial, 6, 1)
  crowd.setPlan(saved, plan.scenario, 'after')
  assert.deepEqual(positions(1540), aboard)
  assert.equal(crowd.sample(1547).stranded, 0)
  assert.equal(crowd.stationStats('DALY', 1547).waiting, 17)
  assert.equal(crowd.stationStats('DALY', 1547).boarding, 17)
  const local = replayHolds(saved, 6, 16, 1)
  crowd.setPlan(local, plan.scenario, 'after')
  assert.equal(crowd.stationStats('DALY', 1562).waiting, 17)
  assert.equal(crowd.stationStats('DALY', 1562).departures[0].time, 1563)
  assert(
    positions(1545).every(
      ([x, z]) => Math.hypot(x - geometry.stops.GLEN[0], z - geometry.stops.GLEN[1]) < 0.5,
    ),
  )
  for (const id of ids) {
    const { before, after } = crowd.getPerson(id)
    assert.equal(before.length, 1)
    assert.equal(after[1].tripId, '2098133')
    assert.deepEqual(after[1].times, [1532, 1544, 1552, 1562])
  }
  assert.deepEqual(
    plan.holds.map((h) => h.minutes),
    [6, 1],
  )
  assert.deepEqual(plan.after, simulate(network).after)
})

test('a trial can break an originally complete journey without rewriting the original', () => {
  const early = simulate(network, { delay: 1 })
  const trial = replayHolds(early, 6, 0)
  assert.equal(trial.before.stranded, 0)
  assert.equal(trial.after.stranded, 17)
  assert.deepEqual(trial.riders[0].before, early.riders[0].before)
  assert.equal(trial.riders[0].afterServed, false)
  for (const args of [
    [-1, 0],
    [0, 61],
    [0, 1.5],
    [1, 1, 2],
    [1, 1, '0'],
  ])
    assert.throws(() => replayHolds(plan, ...args), RangeError)
  assert.throws(() => replayHolds({ scenario: { type: 'fleet' } }, 6, 1), RangeError)
})
