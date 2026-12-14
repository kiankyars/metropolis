import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import network from '../public/data/transit.json' with { type: 'json' }
import { personForPass } from '../src/crowd-pass.js'
import { disrupt } from '../src/disruption.js'
import { exportFeed } from '../src/export.js'
import { exportIncident } from '../src/incident-pack.js'
import { linkFor, readLink } from '../src/links.js'

const origin = 'https://example.org'
const block = { type: 'block', a: 'MONT', b: 'POWL', at: 1027, duration: 45, transfer: 1, seed: 42 }
const read = (url) => readLink(new URL(url).search, network)
const rows = (file) =>
  strFromU8(file)
    .trimEnd()
    .split('\r\n')
    .slice(1)
    .map((s) => s.slice(1, -1).split('","'))
const clock = (m) => new Date(m * 60000).toISOString().slice(11, 16) + (m >= 1440 ? ' +1' : '')
const pretty = (n) => n.toLocaleString('en-US')

test('individual pass links preserve the timetable and distinguish no shuttles from the default fleet', () => {
  const pass = 'rider-25590'
  for (const scenario of [
    { type: 'normal', transfer: 1, seed: 42 },
    block,
    { ...block, fleet: 0 },
    { ...block, a: 'POWL', b: 'MONT', at: 450, duration: 90, fleet: 24 },
    { ...block, at: 1590, duration: 5, fleet: 2 },
  ]) {
    assert.deepEqual(read(linkFor(origin, scenario, pass)), { scenario, pass })
    assert.deepEqual(read(linkFor(origin, scenario)), { scenario, pass: null })
  }
  assert.equal(read(linkFor(origin, block, 'rider-66138')).pass, null)
  for (const edit of [
    { a: 'MISSING' },
    { b: 'MONT' },
    { b: '16TH' },
    { a: '24TH', b: 'DALY' },
    { a: 'SFIA', b: 'SFIA' },
    { duration: 4 },
    { duration: 91 },
    { at: 449 },
    { at: 1591 },
    { at: 500.5 },
    { fleet: 3 },
    { fleet: 26 },
  ]) {
    const result = read(linkFor(origin, { ...block, ...edit }, pass))
    assert.notEqual(result.scenario.type, 'block')
    assert.equal(result.pass, null)
  }
})

test('incident exports preserve every changed stop, delayed departure, shuttle and personal itinerary', async () => {
  for (const scenario of [
    { ...block, fleet: 6 },
    { ...block, a: 'EMBR', b: 'WOAK', duration: 90, fleet: 2 },
    { ...block, at: 1505, fleet: 0 },
    { ...block, at: 1590, duration: 5 },
  ]) {
    const plan = disrupt(network, scenario)
    const files = unzipSync(await exportIncident(network, plan, origin))
    assert.deepEqual(files['replay.gtfs.zip'], await exportFeed(network, scenario, plan))
    const report = strFromU8(files['incident.html'])
    assert(report.includes(pretty(plan.delayed.length) + ' delayed service'))
    assert(report.includes(linkFor(origin, scenario).replaceAll('&', '&amp;')))
    const timetable = rows(files['driver-timetable.csv'])
    const original = new Map(network.trips.map((t) => [t.id, t]))
    const changed = new Map(timetable.map((r) => [r[2] + '/' + r[4], r]))
    for (const t of plan.after.trips) {
      const old = original.get(t.id)
      for (const [i, arrival] of t.arrivals.entries()) {
        const departure = t.departures[i]
        if (old && old.arrivals[i] === arrival && old.departures[i] === departure) continue
        const key = t.id + '/' + (i + 1)
        const row = changed.get(key)
        assert.equal(row[3], t.vehicle ?? '')
        assert.deepEqual(row.slice(9, 11), [clock(arrival), clock(departure)])
        changed.delete(key)
      }
    }
    assert.equal(changed.size, 0)
    assert.equal(timetable.filter((r) => r[0] === 'Hold departure').length, plan.delayed.length)

    const riders = rows(files['rider-itineraries.csv'])
    assert.equal(riders.length, plan.after.total)
    assert.equal(new Set(riders.map((r) => r[0])).size, riders.length)
    let saved = 0,
      beforeLost = 0,
      afterLost = 0
    const minute = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)) + (s.endsWith('+1') ? 1440 : 0)
    for (const row of riders) {
      const [id, , , , due, before, after, gain, url] = row
      const rider = personForPass(network, plan, id)
      assert(rider.affected)
      assert.equal(url, linkFor(origin, scenario, id))
      assert.equal(before, rider.beforeServed ? clock(rider.before.at(-1).arrive) : 'No route')
      assert.equal(after, rider.afterServed ? clock(rider.after.at(-1).arrive) : 'No route')
      for (const leg of rider.after) assert(row[11].includes(leg.tripId))
      if (rider.beforeServed) beforeLost += Math.max(0, minute(before) - minute(due))
      if (rider.afterServed) afterLost += Math.max(0, minute(after) - minute(due))
      if (rider.beforeServed && rider.afterServed) {
        assert.equal(Number(gain), minute(before) - minute(after))
        saved += Number(gain)
      } else assert.equal(gain, '')
    }
    assert(
      report.includes(`Passenger minutes lost</th><td>${pretty(beforeLost)}</td><td>${pretty(afterLost)}</td>`),
    )
    assert(
      report.includes(
        `Unfinished trips</th><td>${pretty(plan.before.stranded)}</td><td>${pretty(plan.after.stranded)}</td>`,
      ),
    )
    assert(report.includes(pretty(saved) + ' passenger minutes saved'))
    if (scenario.fleet === 0) {
      assert(plan.before.stranded > 0)
      assert(report.includes('No buses assigned'))
      assert(!report.includes('null min'))
    }
    assert.equal(report.includes('<svg'), riders.length > 0)
    if (riders.length) {
      const link = report.match(/href="([^"]+&amp;pass=rider-\d+)"/)[1].replaceAll('&amp;', '&')
      const { pass, scenario: replay } = read(link)
      assert.deepEqual(replay, scenario)
      assert.deepEqual(
        personForPass(network, disrupt(network, replay), pass),
        personForPass(network, plan, pass),
      )
    }
  }
})

test('unreplayable or stale incident data cannot be exported as a matching schedule', async () => {
  const plan = disrupt(network, block)
  await assert.rejects(
    exportIncident(network, { ...plan, scenario: { ...block, seed: 1 } }, origin),
    /replayed/,
  )
  await assert.rejects(exportFeed(network, { ...block, fleet: 0 }, plan), /Recalculate/)
  await assert.rejects(exportFeed(network, { ...block, at: block.at + 1 }, plan), /Recalculate/)
})
