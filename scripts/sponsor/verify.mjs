import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

export const scenario = { type: 'delay', station: '24TH', delay: 12, transfer: 1, cut: 20, seed: 42 }
export const hash = value => createHash('sha256').update(value).digest('hex')
export const clock = m => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`
const inboundId = '2096728'
const trainId = '2096771'

// Independently derive eligible connections from stop order, without importing the browser solver.
export function connections(network, event) {
  const { trips } = network
  assert.equal(String(network.date), '20261115')
  assert.equal(event.station, '24TH')
  assert.equal(event.type, 'delay')
  assert(Number.isInteger(event.delay) && event.delay >= 1 && event.delay <= 60)
  assert(Number.isInteger(event.transfer) && event.transfer >= 1 && event.transfer <= 15)
  const inbound = trips.find(t => t.id === inboundId)
  assert.equal(inbound.stops.at(-1), '24TH')
  const finalTrains = trips.filter(t => t.mode === 'train' && t.stops[0] === 'DALY' && t.stops.at(-1) === 'MLBR')
  const final = finalTrains.sort((a, b) => b.departures[0] - a.departures[0])[0]
  assert.equal(final.id, trainId)
  const buses = trips.filter(t => t.mode === 'bus' && t.stops[0] === '24TH' && t.stops.at(-1) === 'DALY')
  const last = Math.max(...buses.map(t => t.departures[0]))
  assert(Number.isFinite(last))
  return {
    inbound: { id: inbound.id, scheduled: inbound.arrivals.at(-1), actual: inbound.arrivals.at(-1) + event.delay },
    buses: buses.filter(t => t.departures[0] === last).map(t => ({
      id: t.id, stops: t.stops, depart: t.departures[0], arrive: t.arrivals.at(-1)
    })),
    final: { id: final.id, depart: final.departures[0], arrive: final.arrivals.at(-1) },
    transfer: event.transfer
  }
}

export function tryHolds(data, busId, busHold, trainHold) {
  const bus = data.buses.find(t => t.id === busId)
  assert(bus, 'Not a final bridge departure')
  assert([busHold, trainHold].every(n => Number.isInteger(n) && n >= 0 && n <= 60))
  const first = bus.depart + busHold - data.inbound.actual
  const second = data.final.depart + trainHold - (bus.arrive + busHold)
  return {
    busId, busHold, trainHold, first, second,
    feasible: first >= data.transfer && second >= data.transfer,
    arrival: data.final.arrive + trainHold
  }
}

export function bestRepair(data) {
  let best, tested = 0
  for (const bus of data.buses) {
    for (let b = 0; b <= 60; b++) {
      for (let t = 0; t <= 60; t++) {
        const r = tryHolds(data, bus.id, b, t)
        tested++
        if (!r.feasible) continue
        if (!best || b + t < best.busHold + best.trainHold ||
            (b + t === best.busHold + best.trainHold && r.arrival < best.arrival)) best = r
      }
    }
  }
  assert(best, 'No plan within the hold limits')
  return { best, tested }
}

export function verify(network, event, report) {
  const data = connections(network, event)
  assert.equal(report.holds.length, 2)
  const bus = report.holds.find(h => h.at === '24TH')
  const train = report.holds.find(h => h.at === 'DALY')
  assert.equal(train?.tripId, data.final.id)
  const r = tryHolds(data, bus.tripId, bus.minutes, train.minutes)
  const { best, tested } = bestRepair(data)
  const latest = Math.max(...data.buses.map(t => t.depart))
  const checks = [
    { label: 'Missed connection', ok: latest < data.inbound.actual + data.transfer,
      detail: `Arrival ${clock(data.inbound.actual)} AM · last buses ${clock(latest)} AM` },
    { label: '24th St Mission', ok: r.first >= data.transfer,
      detail: `${r.first} min to board bus ${bus.tripId}` },
    { label: 'Daly City', ok: r.second >= data.transfer,
      detail: `${r.second} min to board train ${train.tripId}` },
    { label: 'Minimum total hold', ok: r.feasible && r.arrival === best.arrival && bus.minutes + train.minutes === best.busHold + best.trainHold,
      detail: `${tested.toLocaleString('en-US')} options tested across ${data.buses.length} final buses` }
  ]
  return { checks, tested, arrival: r.arrival, source: network.sources.gtfsSha256 }
}

if (import.meta.main) {
  const network = JSON.parse(readFileSync('transit.json'))
  const { scenario: event, report } = JSON.parse(readFileSync('proposal.json'))
  const result = verify(network, event, report)
  console.log(JSON.stringify(result))
  if (result.checks.some(c => !c.ok)) process.exitCode = 1
}
