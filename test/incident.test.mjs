import assert from 'node:assert/strict'
import test from 'node:test'
import network from '../public/data/transit.json' with { type: 'json' }
import { createRiderIndex } from '../src/crowd.js'
import { disrupt } from '../src/disruption.js'
import { dayJourneys } from '../src/engine.js'
import { drawIncident, incidentStats, railLinks } from '../src/incident.js'

const block = { type: 'block', a: 'EMBR', b: 'WOAK', at: 1027, duration: 45, fleet: 6 }
const sum = (values) => values.reduce((total, value) => total + value, 0)

test('scheduled loads count both directions and every intermediate rail crossing, skipping airport dwell and buses', () => {
  const counts = new Map()
  for (const group of dayJourneys(network)) {
    for (const leg of group.legs) {
      if (leg.mode !== 'train') continue
      for (let i = 1; i < leg.stops.length; i++) {
        if (leg.stops[i - 1] === leg.stops[i]) continue
        const key = [leg.stops[i - 1], leg.stops[i]].sort().join('-')
        counts.set(key, (counts.get(key) ?? 0) + group.count)
      }
    }
  }
  const links = railLinks(network, 0, 1800)
  assert.equal(links.length, 48)
  for (const { a, b, key, passengers } of links) {
    assert(a < b)
    assert.equal(key, a + '-' + b)
    assert.equal(passengers, counts.get(key) ?? 0, key)
    counts.delete(key)
  }
  assert.equal(counts.size, 0)

  const load = (at, duration) => {
    const link = railLinks(network, at, duration).find((s) => s.key === 'EMBR-WOAK')
    return [link.trains, link.passengers, link.next]
  }
  assert.deepEqual(load(1026, 1), [0, 0, 1027])
  assert.deepEqual(load(1027, 1), [1, 71, 1027])
  assert.deepEqual(load(1027, 45), [15, 2285, 1027])
  assert.deepEqual(load(1028, 44), [14, 2214, 1029])
  assert.deepEqual(load(1520, 45), [0, 0, Infinity])
})

test('the random draw weights links by scheduled riders and prefers a train in the next ten minutes', () => {
  // Probe both ends of every weighted interval without statistical tolerances.
  for (const [at, duration] of [
    [450, 25],
    [1027, 45],
    [1470, 60],
    [420, 45],
  ]) {
    const occupied = railLinks(network, at, duration).filter((s) => s.passengers)
    const pool = at === 420 ? occupied : occupied.filter((s) => s.next < at + 10)
    if (at === 420) assert(occupied.every((s) => s.next >= at + 10))
    assert(pool.length > 1)
    const total = sum(pool.map((s) => s.passengers))
    let start = 0
    for (const { a, b, passengers } of pool) {
      for (const ticket of [start + 0.01, start + passengers - 0.01]) {
        const rolls = [(duration - 25) / 40, ticket / total]
        assert.deepEqual(
          drawIncident(network, at + 0.95, () => rolls.shift()),
          {
            type: 'block',
            a,
            b,
            at,
            duration,
            transfer: 1,
            seed: 42,
          },
        )
      }
      start += passengers
    }
  }
  assert.equal(
    drawIncident(network, 1590, () => 0),
    null,
  )
})

const crossing = disrupt(network, block)
const airport = disrupt(network, { ...block, a: 'COLS', b: 'OAKL', at: 570, duration: 25, fleet: 0 })
const midnight = disrupt(network, { ...block, a: '12TH', b: 'LAKE', at: 1440, duration: 90 })
const idle = disrupt(network, { ...block, at: 1590 })

test('the queue grows on scheduled departures, releases at reopening and clears before the last arrival', () => {
  const stats = incidentStats(network, crossing)
  assert.deepEqual([stats.clear, stats.recovery, stats.end], [1072, 1092, 1164])
  assert(stats.current(stats.recovery).before > 0)
  assert.equal(stats.current(stats.clear - 0.01).departed, 0)
  assert.equal(stats.current(stats.clear).departed, 2)
  assert.equal(stats.current(stats.recovery).departed, crossing.delayed.length)
  for (const d of crossing.delayed) {
    const queued = (minute) => stats.current(minute).queued.some((t) => t.tripId === d.tripId)
    assert(!queued(d.depart - 0.01))
    assert(queued(d.depart))
    assert(queued(d.release - 0.01))
    assert(!queued(d.release))
  }
  const empty = incidentStats(network, idle)
  assert.equal(empty.clear, empty.recovery)
  assert.equal(empty.end, empty.clear)
  assert.deepEqual(empty.riders, [])
  assert.deepEqual(empty.affected, [])
})

test('overdue riders at each minute integrate to actual passenger minutes lost, excluding unfinished journeys', () => {
  for (const plan of [crossing, airport, midnight, idle]) {
    const stats = incidentStats(network, plan)
    const { at } = plan.scenario
    for (const phase of ['before', 'rerouted', 'after']) {
      const overdue = new Int32Array(stats.end - at + 1)
      let late = 0
      for (const group of plan.journeys()) {
        const due = group.normal.at(-1).arrive
        const last = group[phase].at(-1)
        if (last.to !== group.to || last.arrive <= due) continue
        assert(last.arrive <= stats.end)
        late += group.count
        for (let minute = due; minute < last.arrive; minute++) overdue[minute - at] += group.count
      }
      assert.deepEqual(stats[phase], { late, lost: sum(overdue), stranded: plan[phase].stranded })
      assert.equal(sum(stats.curves[phase]), stats[phase].lost)
      assert.equal(stats.current(at - 0.1)[phase], 0)
      assert.equal(stats.current(stats.end + 60)[phase], 0)
      for (const [offset, n] of overdue.entries()) assert.equal(stats.current(at + offset + 0.5)[phase], n)
    }
  }
})

test('savings compare completed trips for each pair of responses and count restored connections separately', () => {
  const stats = incidentStats(network, midnight)
  assert.deepEqual([stats.before.stranded, stats.rerouted.stranded, stats.after.stranded], [20, 12, 8])
  assert.deepEqual([stats.people, stats.restored, stats.busPeople, stats.onboard], [84, 12, 10, 10])
  // Riders who regain a trip with rerouting can still gain time on the shuttle.
  // Their bus savings have no matching wait time, so these totals need separate comparisons.
  assert.deepEqual([stats.saved, stats.rerouteSaved, stats.busSaved], [1478, 1331, 151])
  const noBus = incidentStats(network, airport)
  assert.equal(noBus.saved, noBus.rerouteSaved)
  assert.deepEqual([noBus.busSaved, noBus.busPeople, noBus.onboard], [0, 0, 0])
  assert.deepEqual(noBus.rerouted, noBus.after)
})

test('every changed rider resolves to the right crowd member, including alternate demand seeds and transfer times', () => {
  for (const plan of [crossing, midnight, disrupt(network, { ...block, seed: 23, transfer: 2 })]) {
    const { transfer, seed } = plan.scenario
    const index = createRiderIndex(network, transfer, seed)
    index.bind(plan)
    const stats = incidentStats(network, plan)
    const seen = new Set()
    const changed = index.groups.filter(({ change: g, legs }) => {
      if (!g || !g.beforeServed || !g.afterServed) return Boolean(g)
      const due = legs.at(-1).arrive
      return g.before.at(-1).arrive !== due || g.after.at(-1).arrive !== due
    })
    assert.equal(stats.riders.length, sum(changed.map((g) => g.count)))
    for (const row of stats.riders) {
      const id = Number(row.id.slice(6))
      const rider = index.person(id)
      assert(rider?.affected, row.id)
      assert(!seen.has(id))
      seen.add(id)
      assert.deepEqual(row, {
        id: rider.id,
        from: rider.from,
        to: rider.to,
        due: index.groupOf(id).legs.at(-1).arrive,
        first: rider.beforeServed ? rider.before.at(-1).arrive : null,
        revised: rider.afterServed ? rider.after.at(-1).arrive : null,
        usesBus: rider.after.some((leg) => leg.line === 'shuttle'),
      })
    }
    assert.equal(stats.riders.filter((r) => r.usesBus).length, stats.onboard)
    for (const phase of ['before', 'after']) {
      assert.equal(sum(stats.affected.map((s) => s[phase])), stats[phase].late + stats[phase].stranded)
    }
  }
})
