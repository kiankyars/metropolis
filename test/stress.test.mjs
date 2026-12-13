import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import network from '../public/data/transit.json' with { type: 'json' }
import { simulate } from '../src/engine.js'
import { stationTrials, stressCSV } from '../src/stress.js'

// Exercise the actual module in an isolated worker. Adapt only the browser
// message and close APIs so this suite needs neither a DOM nor a Vite server.
const adapter = new URL(
  'data:text/javascript,' +
    encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  globalThis.self = {
    postMessage: value => parentPort.postMessage(value),
    close: () => parentPort.close()
  }
  await import(workerData)
  parentPort.on('message', data => self.onmessage({ data }))
`),
)

async function run(t, input) {
  const worker = new Worker(adapter, { workerData: new URL('../src/stress-worker.js', import.meta.url).href })
  t.after(() => worker.terminate())
  const messages = []
  worker.on('message', (m) => messages.push(m))
  worker.postMessage(input)
  const [exit] = await once(worker, 'exit')
  assert.equal(exit, 0)
  return messages
}

test(
  'one worker streams 50 independent closure results and closes with no aggregate row',
  { timeout: 120000 },
  async (t) => {
    const messages = await run(t, { network, type: 'closure', transfer: 1 })
    assert.deepEqual(messages.pop(), { kind: 'done' })
    assert.equal(messages.length, 50)
    assert(messages.every((m) => m.kind === 'result'))
    const results = messages.map((m) => m.result)
    const ids = results.map((r) => r.id)
    assert.deepEqual(ids.slice(0, 8), ['MONT', 'EMBR', 'CIVC', 'POWL', '16TH', '24TH', 'DALY', 'SFIA'])
    assert.deepEqual(new Set(ids), new Set(network.stations.map((s) => s.id)))
    assert.deepEqual(results[5], {
      id: '24TH',
      before: 18716,
      after: 66,
      restored: 18650,
      total: 18731,
      buses: 5,
      links: ['16TH', 'GLEN'],
      ok: true,
    })
    for (const r of results) {
      assert(r.ok)
      assert(r.total >= r.before && r.before >= r.after && r.after >= 0)
      assert.equal(r.restored, r.before - r.after)
      assert(r.buses >= r.links.length && r.links.length > 0)
      assert(r.links.every((id) => id !== r.id && ids.includes(id)))
    }
    const lines = stressCSV(network, results).trimEnd().split('\r\n')
    assert.equal(lines.length, 51)
    assert.match(lines[0], /Independent simulation/)
    assert.match(
      lines[1],
      /^"MONT","Montgomery Street","Station closure","20261115","1","5390","5390","7","5383","4","EMBR \| POWL"/,
    )
    assert(lines.slice(1).every((line, i) => line.startsWith('"' + ids[i] + '",')))
  },
)

test('a changed transfer requirement uses new engine results and unique shuttle blocks', () => {
  const options = { transfer: 5, type: 'elevator' }
  const [result] = stationTrials({ network, ...options })
  const plan = simulate(network, { station: result.id, ...options })
  assert.equal(result.id, 'MONT')
  assert.equal(result.total, plan.before.total)
  assert.equal(result.before, plan.before.stranded)
  assert.equal(result.after, plan.after.stranded)
  const shuttles = plan.after.trips.filter((t) => t.shuttle)
  assert.equal(result.buses, new Set(shuttles.map((t) => t.vehicle)).size)
  assert(result.buses < shuttles.length)
  assert.deepEqual(
    result.links,
    plan.links.map((link) => link.id),
  )
  const csv = stressCSV(network, [result], options)
  assert.match(csv, /"Elevator outage","20261115","5"/)
})

test(
  'bad input ends the worker with a single error, without a misleading completion message',
  { timeout: 10000 },
  async (t) => {
    const messages = await run(t, { network, type: 'delay' })
    assert.equal(messages.length, 1)
    assert.equal(messages[0].kind, 'error')
    assert.match(messages[0].message, /station closure/)
    assert.throws(() => stationTrials().next(), /transit network/)
    assert.throws(() => stationTrials({ network, transfer: -1 }).next(), /integer/)
  },
)
