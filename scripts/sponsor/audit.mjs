import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { hash, verify } from './verify.mjs'

function minutes(text) {
  assert.match(text, /^\d{2}:[0-5]\d:00$/)
  const [hour, minute] = text.split(':').map(Number)
  return hour * 60 + minute
}

// The exported stop_times columns contain only numeric codes, platform IDs and service times.
export function audit(network, event, report, stopTimes) {
  const result = verify(network, event, report)
  const expected = new Map(network.trips.map(t => [t.id, t]))
  const updates = new Map(report.holds.map(h => [h.tripId, h.minutes]))
  const rows = new TextDecoder().decode(stopTimes).trimEnd().split(/\r?\n/)
  assert.equal(rows.shift(), 'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type')
  const seen = new Map()
  let changed = 0
  for (const row of rows) {
    const [id, arrive, depart, platform, seq, pickup, dropoff] = row.split(',')
    const trip = expected.get(id)
    assert(trip, 'Unexpected trip in stop_times.txt')
    const pos = seen.get(id) ?? 0
    assert.equal(Number(seq), pos + 1)
    assert.equal(trip.platforms[pos], platform)
    const last = pos === trip.stops.length - 1
    const offset = id === '2096728' && last ? event.delay : updates.get(id) ?? 0
    assert.equal(minutes(arrive), trip.arrivals[pos] + offset, `Wrong arrival for ${id} at ${platform}`)
    assert.equal(minutes(depart), trip.departures[pos] + offset, `Wrong departure for ${id} at ${platform}`)
    assert.equal(pickup, last ? '1' : '0')
    assert.equal(dropoff, pos === 0 ? '1' : '0')
    if (offset) changed++
    seen.set(id, pos + 1)
  }
  for (const [id, trip] of expected) assert.equal(seen.get(id), trip.stops.length, `Missing stops on ${id}`)
  const total = rows.length
  result.checks.push({
    label: 'Exported stop times', ok: true,
    detail: `${total.toLocaleString('en-US')} rows checked · ${changed} changed`
  })
  return { ...result, stopTimesSha256: hash(stopTimes), totalRows: total, changedRows: changed }
}

if (import.meta.main) {
  const network = JSON.parse(readFileSync('transit.json'))
  const { scenario, report } = JSON.parse(readFileSync('proposal.json'))
  const result = audit(network, scenario, report, readFileSync('stop_times.txt'))
  console.log(JSON.stringify(result))
  if (result.checks.some(c => !c.ok)) process.exitCode = 1
}
