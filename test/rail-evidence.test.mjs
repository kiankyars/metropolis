import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import trace from '../public/data/rail-trace.json' with { type: 'json' }
import receipt from '../public/data/rail-check.json' with { type: 'json' }
import { verifyRailRecord } from '../src/rail-evidence.js'

test('the browser distinguishes verified Board events from a local or edited record', async () => {
  const { record, events } = await verifyRailRecord(network, receipt, trace)
  assert.equal(record.tested, 96)
  assert.deepEqual(events, trace)
  assert.equal(await verifyRailRecord({ ...network, stations: [] }, receipt, trace), null)
  assert.equal(await verifyRailRecord(network, { ...receipt, tested: 97 }, trace), null)
  const altered = structuredClone(trace)
  altered.tasks[2].state = 'completed'
  assert.equal((await verifyRailRecord(network, receipt, altered)).events, null)
})
