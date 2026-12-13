import test from 'node:test'
import { strict as assert } from 'node:assert'
import { strFromU8, unzipSync } from 'fflate'
import network from '../public/data/transit.json' with { type: 'json' }
import { route, simulate, verifyTrips } from '../src/engine.js'
import { exportFeed } from '../src/export.js'

const delay = { type: 'delay', delay: 12, transfer: 1, station: '24TH' }
const expected = [
  { tripId: '2098132', at: '24TH', minutes: 6 },
  { tripId: '2096771', at: 'DALY', minutes: 1 }
]
const getTrip = (trips, id) => trips.find(t => t.id === id)

test('Sunday archive includes full bus bridge and BART, with no rail on the closed segment', () => {
  assert.equal(network.date, '20261115')
  assert.equal(network.stations.length, 50)
  assert.equal(network.trips.length, 1236)
  assert.equal(network.trips.filter(t => t.mode === 'bus').length, 407)
  assert.equal(network.trips.filter(t => t.mode === 'train' && t.stops.includes('GLEN')).length, 0)
  assert.equal(network.demand.reduce((n, r) => n + r[3], 0), 66137)
  assert(verifyTrips(network, network.trips))
})

test('last connection fails before holds, then catches both legs with exactly the specified buffer', () => {
  const plan = simulate(network, delay, expected)
  assert.deepEqual(plan.holds, expected)
  assert.equal(plan.before.total, 29)
  assert.equal(plan.before.stranded, 29)
  assert.equal(plan.after.served, 29)
  const [rider] = plan.riders
  assert.equal(rider.before.at(-1).to, '24TH')
  assert.deepEqual(rider.after.map(l => [l.tripId,l.from,l.to,l.depart,l.arrive]), [
    ['2096728','MONT','24TH',1511,1531],
    ['2098132','24TH','DALY',1532,1547],
    ['2096771','DALY','MLBR',1548,1563]
  ])
  assert.deepEqual(route(plan.before.trips, 'MONT', 'MLBR', 1511), [])
  assert.deepEqual(route(plan.after.trips, 'MONT', 'MLBR', 1511), rider.after)
  assert.deepEqual(route(plan.after.trips, 'MONT', 'MLBR', 1511, 2), [])
  assert.equal(getTrip(network.trips, '2096728').arrivals.at(-1), 1519)
  assert(plan.checks.every(c => c.ok))
})

test('model rejects invalid agent output and recomputes different walking-time requirements', () => {
  assert.throws(() => simulate(network, delay, [expected[0], { ...expected[1], minutes: 0 }]))
  assert.throws(() => simulate(network, { ...delay, delay: -1 }))
  assert.throws(() => simulate(network, { ...delay, transfer: 1.5 }))
  assert.throws(() => simulate(network, { ...delay, station: 'bogus' }))
  const enough = simulate(network, { ...delay, delay: 6 })
  assert.equal(enough.before.stranded, 0)
  assert.deepEqual(enough.holds.map(h => h.minutes), [0,0])
  const narrow = simulate(network, { ...delay, delay: 7 })
  assert.deepEqual(narrow.holds.map(h => h.minutes), [1,0])
  const slower = simulate(network, { ...delay, transfer: 4 })
  assert.deepEqual(slower.holds.map(h => h.minutes), [9,7])
  assert.equal(slower.after.stranded, 0)
  assert.deepEqual(slower.alternatives.map(a => a.total), [16,31])
})

test('fleet repair removes the same 81 trips by count while preserving last buses', () => {
  const plan = simulate(network, { type: 'fleet', cut: 20 })
  assert.equal(plan.before.busCount, 326)
  assert.equal(plan.after.busCount, 326)
  assert.equal(plan.before.total, plan.after.total)
  assert(plan.before.stranded > plan.after.stranded)
  assert(plan.after.trips.includes(getTrip(network.trips, '2098132')))
  assert(plan.after.trips.includes(getTrip(network.trips, '2098133')))
  assert(plan.checks.every(c => c.ok))
  const untouched = simulate(network, { type: 'fleet', cut: 0 })
  assert.equal(untouched.after.stranded, 0)
  assert.equal(untouched.before.stranded, 0)
  assert.equal(untouched.before.avgWait, untouched.after.avgWait)
})

test('closed stops permit through trips, require a shuttle to board and preserve unresolved cases', () => {
  const plan = simulate(network, { type: 'closure', station: 'MONT' })
  assert.deepEqual(route(plan.before.trips, 'MONT', 'POWL', 930), [])
  assert(route(plan.before.trips, 'EMBR', 'POWL', 930).some(l => l.stops.includes('MONT')))
  assert.equal(route(plan.after.trips, 'MONT', 'POWL', 930)[0].line, 'shuttle')
  assert(plan.before.stranded > plan.after.stranded)
  assert(plan.checks.every(c => c.ok))
  const access = simulate(network, { type: 'elevator', station: 'MCAR' })
  assert(access.before.stranded > access.after.stranded)
  assert(access.checks.every(c => c.ok))
})

test('one-day export round-trips every trip and stop time with GTFS 24+ hour times', async () => {
  for (const type of ['delay', 'closure', 'fleet', 'elevator']) {
    const plan = simulate(network, { type })
    const zip = unzipSync(await exportFeed(network, { type }, plan))
    const rows = name => strFromU8(zip[name + '.txt']).trimEnd().split('\r\n').slice(1)
    assert.deepEqual(rows('calendar_dates'), ['replay,20261115,1'])
    assert.equal(rows('transfers').length, 54)
    assert(rows('transfers').includes('H10,A30-1,2,240'))
    const ids = new Set(rows('trips').map(row => row.split(',')[2]))
    const stops = new Set(rows('stops').map(row => row.split(',')[0]))
    assert.equal(ids.size, plan.after.trips.length)
    const calls = rows('stop_times')
    const time = n => [Math.floor(n / 60), n % 60, 0].map(v => String(v).padStart(2, '0')).join(':')
    let index = 0
    for (const t of plan.after.trips) {
      assert(ids.has(t.id))
      for (const [i,s] of t.stops.entries()) {
        assert(stops.has(t.platforms[i]))
        const cells = calls[index++].split(',')
        assert.deepEqual(cells.slice(0,5), [t.id, time(t.arrivals[i]), time(t.departures[i]), t.platforms[i], String(i+1)])
        if (t.blocked === s) assert.deepEqual(cells.slice(5), ['1', '1'])
      }
    }
    assert.equal(index, calls.length)
    if (type === 'delay') {
      assert(calls.includes('2098132,25:32:00,25:32:00,M60-B,1,0,1'))
      assert(calls.includes('2096771,26:03:00,26:03:00,W40-3,5,1,0'))
    }
    await assert.rejects(() => exportFeed(network, { type, transfer: 50 }, plan))
  }
})

test('operations pack reconciles all demand groups and embeds the same standalone GTFS archive', async () => {
  const { exportPack } = await import('../src/pack.js')
  for (const scenario of [delay, { type: 'closure', station: '24TH' }, { type: 'fleet', cut: 20 }, { type: 'elevator', station: 'MCAR' }]) {
    const plan = simulate(network, scenario)
    const files = unzipSync(await exportPack(network, scenario, plan))
    assert.deepEqual(files['replay.gtfs.zip'], await exportFeed(network, scenario, plan))
    assert.match(strFromU8(files['assumptions.txt']), /66,137/)
    assert.match(strFromU8(files['dispatch.html']), /SIMULATION ONLY/)
    const calls = strFromU8(files['driver-timetable.csv']).trimEnd().split('\r\n').slice(1)
    if (scenario.type === 'delay') {
      assert.equal(calls.length, 8)
      assert(calls.some(line => line.includes('"2098132"') && line.includes('"01:32 +1"')))
      assert(calls.some(line => line.includes('"2096771"') && line.includes('"02:03 +1"')))
    }
    const demand = { before: new Map(), after: new Map() }
    for (const line of strFromU8(files['rider-itineraries.csv']).trimEnd().split('\r\n').slice(1)) {
      const cells = line.slice(1,-1).split('","')
      const [id, count, , , , phase, result] = cells
      assert.equal(cells.length, 15)
      demand[phase].set(id, result === 'Reached destination' ? Number(count) : -Number(count))
    }
    for (const phase of ['before','after']) {
      const counts = [...demand[phase].values()]
      assert.equal(counts.reduce((n,c) => n + Math.abs(c), 0), plan[phase].total)
      assert.equal(counts.reduce((n,c) => n + Math.max(0,c), 0), plan[phase].served)
    }
  }
})

// A separate forward connection scan checks the backward profile search.
function forwardIndex(trips) {
  const arcs = trips.flatMap(trip => trip.stops.slice(1).map((to, j) => ({
    trip, from: trip.stops[j], to, depart: trip.departures[j], arrive: trip.arrivals[j+1],
    entry: trip.platforms[j], exit: trip.platforms[j+1]
  }))).sort((a,b) => a.depart-b.depart)
  return (from, to, ready, transfer) => {
    const best = new Map([[from, ready - transfer]])
    const boarded = new Set()
    const coliseum = new Map()
    for (const a of arcs) {
      if (a.depart < ready) continue
      if (a.trip.blocked !== a.from) {
        if (a.from === 'COLS' && from !== 'COLS') {
          for (const [platform, arrival] of coliseum) {
            const opposite = (platform === 'H10' && a.entry.startsWith('A30')) || (a.entry === 'H10' && platform.startsWith('A30'))
            if (arrival + Math.max(transfer, opposite ? 4 : 0) <= a.depart) boarded.add(a.trip)
          }
        } else if (best.get(a.from) + transfer <= a.depart) boarded.add(a.trip)
      }
      if (boarded.has(a.trip) && a.to === 'COLS' && a.trip.blocked !== 'COLS') {
        coliseum.set(a.exit, Math.min(a.arrive, coliseum.get(a.exit) ?? Infinity))
      }
      if (boarded.has(a.trip) && a.trip.blocked !== a.to &&
          a.arrive < (best.get(a.to) ?? Infinity)) best.set(a.to, a.arrive)
    }
    return best.get(to)
  }
}

test('backward profiles agree with independent forward scans across Bay Area station pairs', () => {
  const scenarios = [delay, { type: 'closure', station: '24TH' }, { type: 'fleet', cut: 33 }]
  for (const s of scenarios) {
    const trips = simulate(network, s).after.trips
    const earliest = forwardIndex(trips)
    for (let i = 0; i < network.stations.length; i++) {
      const from = network.stations[i].id, to = network.stations[(i * 9 + 17) % network.stations.length].id
      const ready = 475 + i * 23, transfer = 1 + i % 5
      const solved = route(trips, from, to, ready, transfer).at(-1)?.arrive
      assert.equal(solved, earliest(from, to, ready, transfer), [s.type,from,to,ready,transfer].join(' '))
    }
  }
})

test('receipt matches both the scenario and the SHA-256 of the exact exported stop times', async t => {
  const { existsSync, readFileSync } = await import('node:fs')
  const { exportPack } = await import('../src/pack.js')
  const path = new URL('../public/data/evidence.json', import.meta.url)
  if (!existsSync(path)) return t.skip('Optional hosted verification receipt is absent')
  const evidence = JSON.parse(readFileSync(path))
  const plan = simulate(network, delay)
  const valid = unzipSync(await exportPack(network, delay, plan, evidence))
  assert.deepEqual(JSON.parse(strFromU8(valid['verification.json'])), evidence)
  const altered = { ...evidence, totalRows: 1 }
  const invalid = unzipSync(await exportPack(network, delay, plan, altered))
  assert(!invalid['verification.json'])
  const { createHash } = await import('node:crypto')
  const { sha256, ...forged } = altered
  const replacement = createHash('sha256').update(JSON.stringify(forged)).digest('hex')
  assert.notEqual(sha256, replacement)
  const pinned = unzipSync(await exportPack(network, delay, plan, { ...forged, sha256: replacement }))
  assert(!pinned['verification.json'])
  const newScenario = { ...delay, delay: 15 }
  const changed = unzipSync(await exportPack(network, newScenario, simulate(network, newScenario), evidence))
  assert(!changed['verification.json'])
})

test('elevator outages preserve street buses and can isolate the airport connector', () => {
  const access = simulate(network, { type: 'elevator', station: '24TH' })
  assert.equal(access.before.busCount, 407)
  assert(access.links.some(s => s.id === '16TH'))
  assert(!access.links.some(s => s.id === 'GLEN'))
  const street = simulate(network, { type: 'elevator', station: 'GLEN' })
  assert.equal(street.before.stranded, 0)
  assert.equal(street.links.length, 0)
  const connector = simulate(network, { type: 'elevator', station: 'OAKL' })
  assert(connector.after.served > 0)
  assert(connector.checks.every(c => c.ok))
})

test('Coliseum airport transfers require four minutes even if a faster train appears feasible', () => {
  const trip = (id, stops, platforms, times) => ({ id, stops, platforms, arrivals: times, departures: times })
  for (const [from, to, start, end] of [['OAKL', 'LAKE', 'H10', 'A30-1'], ['LAKE', 'OAKL', 'A30-2', 'H10']]) {
    const trips = [
      trip('A', [from,'COLS'], ['S',start], [500,510]),
      trip('B', ['COLS',to], [end,'T'], [513,518]),
      trip('C', ['COLS',to], [end,'T'], [514,520]),
    ]
    assert.equal(route(trips, from, to, 500, 1)[1].tripId, 'C')
    assert.equal(route(trips, from, to, 500, 4)[1].tripId, 'C')
    assert.deepEqual(route(trips, from, to, 500, 5), [])
    assert.equal(route(trips, 'COLS', to, 510, 1)[0].tripId, 'B')
  }
})

test('published scenario totals match the model and curb service remains available at both bridge ends', () => {
  const cases = [
    ['delay', '24TH', 29, 29, 0, 1236],
    ['fleet', '24TH', 15318, 1149, 0, 1155],
    ['closure', '24TH', 18731, 18716, 66, 1494],
    ['elevator', '24TH', 18731, 17678, 48, 1466],
    ['elevator', 'DALY', 11291, 8425, 43, 1466],
    ['elevator', 'MCAR', 9226, 3094, 4, 1696]
  ]
  for (const [type, station, total, stranded, remaining, trips] of cases) {
    const plan = simulate(network, { type, station })
    assert.deepEqual([plan.before.total, plan.before.stranded, plan.after.stranded, plan.after.trips.length],
      [total, stranded, remaining, trips])
    if (type === 'elevator') {
      assert.equal(plan.before.busCount, 407)
      assert.equal(plan.after.trips.filter(t => t.line === 'bridge' && !t.blocked).length, 407)
    }
  }
})
