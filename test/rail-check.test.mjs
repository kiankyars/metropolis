import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import network from '../public/data/transit.json' with { type: 'json' }
import receipt from '../public/data/rail-check.json' with { type: 'json' }
import { dayJourneys } from '../src/engine.js'
import { disrupt } from '../src/disruption.js'
import { auditRail, inspectCase, validatePolicy } from '../scripts/sponsor/rail-audit.mjs'

const hash = (value) => createHash('sha256').update(value).digest('hex')
const digest = '04151baa8410452dfb885d7704b129d22ae30bbc57a13610aecd47a915acef3f'
const { policy } = receipt

test('the reviewed rail record matches all four input files and records an open approval', () => {
  const { sha256, ...record } = receipt
  assert.equal(sha256, digest)
  assert.equal(hash(JSON.stringify(record)), digest)
  for (const [key, path] of Object.entries({
    engine: 'src/engine.js', disruption: 'src/disruption.js', network: 'public/data/transit.json',
    verifier: 'scripts/sponsor/rail-audit.mjs',
  })) {
    assert.equal(hash(readFileSync(new URL('../' + path, import.meta.url))), record[key + 'Sha256'])
  }
  assert.equal(record.board.channel, 'metropolis/dispatch')
  assert.deepEqual(record.board.tasks.map((t) => t.state), ['completed', 'completed', 'blocked'])
  assert.equal(new Set(record.board.tasks.map((t) => t.id)).size, 3)
  assert(record.factory.sessionId && record.sandbox.id && record.sandbox.commandId)
  assert.equal(record.sandbox.exitCode, 0)
})

test('all 96 rail incidents reproduce the offline sandbox result with the recorded policy', () => {
  const { links, tested, results, checks } = receipt
  assert.equal(links, 48)
  assert.equal(tested, 96)
  assert.equal(results.length, tested)
  const rush = results.filter((r) => r.at === 1027 && r.duration === 45 && r.fleet === 8)
  assert.equal(new Set(rush.map((r) => r.a + '/' + r.b)).size, links)
  for (const { at, duration, fleet } of policy.stress) {
    assert.equal(results.filter((r) => r.at === at && r.duration === duration && r.fleet === fleet).length, 12)
  }
  assert(checks.every((check) => check.ok))
  assert.deepEqual(auditRail(network, policy), { links, tested, checks, results })
})

test('policy handoff rejects executable content, extra fields, weaker constraints and missing coverage', () => {
  for (const change of [
    { releaseGap: 1 }, { limitFleet: false }, { unchangedUpstream: false }, { maxArrivalRegression: 1 },
    { code: 'unexpected' }, { response: '5' }, { stress: policy.stress.slice(1) },
    { stress: policy.stress.map((p) => ({ ...p, fleet: 24 })) },
    { stress: policy.stress.map((p) => ({ ...p, relative: true })) },
  ]) assert.throws(() => validatePolicy({ ...policy, ...change }))
})

test('independent checks detect changed calls, a reused bus, a lost boarding and a slower routing', () => {
  const day = dayJourneys(network)
  const scenario = { type: 'block', a: '16TH', b: '24TH', at: 1027, duration: 45, fleet: 8 }
  const plan = disrupt(network, scenario)
  const check = (p) => inspectCase(network, day, p, policy)
  const early = structuredClone(plan.before)
  early.trips.find((t) => t.id === plan.delayed[0].tripId).arrivals[0]++
  assert.throws(() => check({ ...plan, before: early }))
  const after = structuredClone(plan.after)
  const shuttles = after.trips.filter((t) => t.shuttle)
  shuttles[1].vehicle = shuttles[0].vehicle
  assert.throws(() => check({ ...plan, after }), /turnaround/)
  const groups = [...plan.journeys()]
  const changed = (target, patch) => ({ ...plan, *journeys() {
    for (const g of groups) yield g === target ? { ...g, ...patch } : g
  } })
  const aboard = groups.find((g) => g.normal[0].depart < scenario.at)
  assert.throws(() => check(changed(aboard, { after: [] })), /prior boarding/)
  const saved = groups.find((g) => g.before.at(-1).arrive > g.rerouted.at(-1).arrive)
  assert.throws(() => check(changed(saved, { after: saved.before })), /worse/)
})
