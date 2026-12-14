import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import { dayJourneys, simulate } from '../src/engine.js'
import { makeNetwork } from '../src/map-geo.js'
import { createCrowd } from '../src/crowd.js'

const geometry = makeNetwork(network)
const project = ([x, z]) => [(x + 10) * 100, (z + 35) * 100]
function frame(crowd, time, projection = project) {
  const dots = []
  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    stroke() {},
    moveTo(x, y) {
      dots.push([x, y])
    },
    lineTo(x, y) {
      assert(Number.isFinite(x + y))
    },
  }
  crowd.draw(ctx, time, projection, { w: 7400, h: 8400 }, { span: 8 }, 0)
  const { total, active, riding, walking, waiting, stranded } = crowd.getStats()
  assert.equal(total, 66137)
  assert.equal(active, riding + walking + waiting + stranded)
  return dots
}

function checkStationCounts(crowd, time) {
  const station = network.stations.map((s) => crowd.stationStats(s.id, time))
  const { walking, waiting, stranded } = crowd.getStats()
  const sum = (key) => station.reduce((n, s) => n + s[key], 0)
  assert.equal(sum('approaching') + sum('leaving'), walking)
  assert.equal(sum('waiting'), waiting)
  assert.equal(sum('stranded'), stranded)
}

test('each observed origin, destination and hour is represented at its original weight', () => {
  const day = dayJourneys(network)
  const expected = new Map()
  for (const [o, d, hour, count] of network.demand) {
    const key = [network.stations[o].id, network.stations[d].id, hour].join()
    expected.set(key, (expected.get(key) ?? 0) + count)
  }
  const trips = new Map(network.trips.map((t) => [t.id, t]))
  let people = 0
  for (const g of day) {
    people += g.count
    const key = [g.from, g.to, g.hour].join()
    expected.set(key, expected.get(key) - g.count)
    let time = g.ready,
      stop = g.from
    for (const l of g.legs) {
      const trip = trips.get(l.tripId)
      assert.equal(l.from, stop)
      assert(l.depart >= time)
      assert.equal(trip.stops[trip.departures.indexOf(l.depart)], stop)
      assert.equal(trip.stops[trip.arrivals.indexOf(l.arrive)], l.to)
      time = l.arrive + 1
      stop = l.to
    }
    assert.equal(stop, g.to)
  }
  assert.equal(people, 66137)
  assert.deepEqual(new Set(expected.values()), new Set([0]))
})

test('a rush-hour frame is deterministic, individually selectable and independent of camera clipping', () => {
  const c = createCrowd(network, geometry)
  const p = simulate(network)
  c.setPlan(p, p.scenario, 'before')
  const dots = frame(c, 1028)
  const totals = c.getStats()
  assert(totals.active > 5000)
  assert(totals.riding > 2500 && totals.walking > 1800 && totals.waiting > 300)
  assert.equal(totals.stranded, 0)
  checkStationCounts(c, 1028)
  assert.equal(c.pick(-300, -300), null)
  const riders = new Set()
  for (let i = 0; i < dots.length; i += 61) {
    const r = c.pick(...dots[i])
    assert.match(r.name, /^Rider \d+$/)
    assert.match(r.id, /^rider-\d+$/)
    assert(r.beforeServed && r.afterServed && !r.affected)
    assert.deepEqual(r.before, r.after)
    assert.equal(r.before[0].from, r.from)
    assert.equal(r.after.at(-1).to, r.to)
    const [x, y] = project(c.position(r.id, 1028))
    assert(Math.hypot(x - dots[i][0], y - dots[i][1]) < 22)
    riders.add(r.id)
  }
  assert(riders.size > 100)
  let active = 0
  for (let id = 1; id <= totals.total; id++) {
    const p = c.position(id, 1028)
    if (p) {
      assert(p.every(Number.isFinite))
      active++
    }
  }
  assert.equal(active, totals.active)
  assert.equal(c.position('rider-66138', 1028), null)
  assert.equal(frame(c, 1028, () => [NaN, NaN]).length, 0)
  assert.deepEqual(c.getStats(), totals)
  assert.equal(c.pick(...dots[0]), null)
  frame(c, 1550)
  assert.deepEqual(frame(c, 1028), dots)
  assert.equal(c.sample(1532).stranded, 29)
  assert.equal(c.pick(...dots[0]), null)
  assert.deepEqual(c.sample(1028), totals)
})

test('the same 29 late riders are stranded, then board the held bus and transfer or finish at Daly City', () => {
  const c = createCrowd(network, geometry)
  const p = simulate(network)
  c.setPlan(p, p.scenario, 'before')
  const dots = frame(c, 1531)
  assert.equal(c.getStats().stranded, 29)
  assert.equal(c.stationStats('24TH').stranded, 29)
  assert.equal(c.stationStats('24TH').boarding, 0)
  const affected = new Map()
  for (const xy of dots) {
    const r = c.pick(...xy)
    if (r.affected) affected.set(r.id, r)
  }
  assert.equal(affected.size, 29)
  for (const r of affected.values()) {
    assert(!r.beforeServed && r.afterServed)
    assert.equal(r.before.at(-1).to, '24TH')
    assert.equal(r.after.at(-1).to, r.to)
    assert.equal(r.after[1].tripId, '2098132')
    assert.equal(r.after[1].depart, 1532)
    assert.equal(r.after[1].arrive, 1547)
  }
  c.setPlan(p, p.scenario, 'after')
  frame(c, 1531)
  const atMission = c.stationStats('24TH')
  assert.equal(c.getStats().stranded, 0)
  assert.equal(atMission.waiting, 29)
  assert.equal(atMission.boarding, 29)
  assert.equal(atMission.alighting, 29)
  assert.equal(atMission.departures[0].time, 1532)
  assert.equal(atMission.departures[0].count, 29)
  const busDots = frame(c, 1540.5)
  const aboard = new Set(busDots.map((xy) => c.pick(...xy).id))
  for (const id of affected.keys()) assert(aboard.has(id))
  const atDaly = c.stationStats('DALY', 1547)
  assert.equal(atDaly.alighting, 29)
  assert.equal(atDaly.leaving, 12)
  assert.equal(atDaly.waiting, 17)
  assert.equal(atDaly.departures[0].count, 17)
  assert.equal(atDaly.departures[0].time, 1548)
  for (const id of affected.keys()) assert.equal(c.position(id, 1576), null)
})

test('closing the selected rider’s station preserves identity and replaces their itinerary', () => {
  const c = createCrowd(network, geometry)
  c.setPlan(simulate(network))
  const dots = frame(c, 1028)
  let r
  for (const xy of dots) {
    r = c.pick(...xy)
    if (r.from === 'MONT') break
  }
  assert.equal(r.from, 'MONT')
  assert.deepEqual(c.getPerson(r.id), r)
  assert.equal(c.getPerson('rider-0'), null)
  assert.equal(c.getPerson('rider-66138'), null)
  assert.equal(c.getPerson('MONT-MLBR'), null)
  assert.equal(c.getPerson(66137).id, 'rider-66137')
  const closure = simulate(network, { type: 'closure', station: r.from })
  c.setPlan(closure)
  const changed = c.getPerson(r.id)
  for (const key of ['id', 'name', 'from', 'to', 'ready']) assert.equal(changed[key], r[key])
  assert(changed.affected)
  assert.equal(changed.beforeServed, false)
  assert.equal(changed.afterServed, true)
  assert.equal(changed.after[0].line, 'shuttle')
  c.setPlan(closure, closure.scenario, 'after')
  assert.deepEqual(c.getPerson(r.id), changed)
})

test('other incidents replace affected groups and preserve all station and rider totals in both phases', () => {
  const c = createCrowd(network, geometry)
  for (const scenario of [
    { type: 'fleet', cut: 25, seed: 9876 },
    { type: 'closure', station: '24TH' },
    { type: 'elevator', station: 'DALY', transfer: 3 },
    { type: 'elevator', station: 'GLEN' },
  ]) {
    const p = simulate(network, scenario)
    for (const phase of ['before', 'after']) {
      c.setPlan(p, p.scenario, phase)
      for (const time of [1027.31, 1475.55]) {
        frame(c, time)
        checkStationCounts(c, time)
      }
      if (scenario.type === 'closure') {
        const atStop = c.stationStats(scenario.station, 1028)
        if (phase === 'before') assert.deepEqual(atStop.departures, [])
        else assert(atStop.departures.length && atStop.departures.every((t) => t.line === 'shuttle'))
      }
      if (scenario.type === 'elevator') {
        const atStop = c.stationStats(scenario.station, 1028)
        assert(atStop.arrivals.length && atStop.arrivals.every((t) => t.mode === 'bus'))
      }
    }
  }
})

test('the airport dwell appears once per train, and boarding windows are half open', () => {
  const c = createCrowd(network, geometry)
  c.setPlan()
  const s = c.stationStats('SFIA', 524)
  const call = (a) => a.filter((e) => e.tripId === '2096764').map((e) => e.time)
  assert.deepEqual(call(s.arrivals), [525])
  assert.deepEqual(call(s.departures), [527])
  const p = simulate(network)
  c.setPlan(p, p.scenario, 'after')
  // The local 1:26 AM bus has two other riders outside the express cohort.
  assert.equal(c.stationStats('24TH', 1522).boarding, 2)
  assert.equal(c.stationStats('24TH', 1522.01).boarding, 31)
  assert.equal(c.stationStats('24TH', 1532).boarding, 29)
  assert.equal(c.stationStats('24TH', 1532.01).boarding, 0)
})

test('the city timeline counts the same individual trips as the moving layer', () => {
  const crowd = createCrowd(network, geometry)
  for (const config of [{ type: 'delay' }, { type: 'closure', station: 'MCAR' }]) {
    const plan = simulate(network, config)
    for (const phase of ['before', 'after']) {
      crowd.setPlan(plan, plan.scenario, phase)
      const counts = crowd.activity(450, 1590)
      for (const m of [450, 555, 720, 1027, 1400, 1531, 1547, 1563, 1590]) {
        crowd.sample(m)
        assert.equal(counts[m - 450], crowd.getStats().active)
      }
    }
  }
})
