import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import { simulate } from '../src/engine.js'
import { makeNetwork } from '../src/map-geo.js'
import { createCrowd } from '../src/crowd.js'
import { personForPass } from '../src/crowd-pass.js'

test('anonymous pass rejects malformed and out-of-range IDs without interpreting them as featured riders', () => {
  const plan = simulate(network)
  for (const id of [
    0,
    66138,
    -1,
    9.5,
    true,
    undefined,
    NaN,
    Infinity,
    {},
    [2],
    null,
    '',
    '02',
    ' 1',
    'rider-',
    'rider-0',
    'rider-66138',
    'rider--1',
    'RIDER-1',
    '5e3',
    '0x41',
    'MONT-MLBR',
  ]) {
    assert.equal(personForPass(network, plan, id), null)
  }
  assert.equal(personForPass(network, null, 1), null)
  assert.equal(personForPass(network, plan, 1).id, 'rider-1')
  assert.equal(personForPass(network, plan, 'rider-66137').id, 'rider-66137')
  assert.equal(personForPass(network, plan, 66138), null)
})

test('QR lookup agrees with the map across every rider, including the late cohort and changed transfers and seeds', () => {
  const crowd = createCrowd(network, makeNetwork(network))
  const od = []
  for (const scenario of [
    { type: 'delay' },
    { type: 'closure', station: 'POWL' },
    { type: 'fleet', cut: 30, transfer: 7, seed: 338 },
    { type: 'elevator', station: 'DALY', transfer: 2, seed: 0 },
    { type: 'delay', transfer: 2, delay: 14, seed: 98765 },
  ]) {
    const plan = simulate(network, scenario)
    crowd.setPlan(plan, plan.scenario, 'after')
    let affected = 0,
      before = 0,
      after = 0
    for (let i = 1; i <= 66137; i++) {
      const person = personForPass(network, plan, i)
      const key = person.from + ':' + person.to
      od[i] ??= key
      assert.equal(od[i], key)
      if (person.affected) affected++
      if (!person.beforeServed) before++
      if (!person.afterServed) after++
      const live = crowd.getPerson(person.id)
      assert.equal(person.ready, live.ready)
      assert.equal(person.affected, live.affected)
      if (i % 131 === 0 || i === 61385) {
        assert.deepEqual(person, live)
        assert.deepEqual(personForPass(network, plan, 'rider-' + i), live)
        assert.deepEqual(personForPass(network, plan, String(i)), live)
      }
    }
    assert.equal(affected, plan.before.total)
    assert.equal(before, plan.before.stranded)
    assert.equal(after, plan.after.stranded)
    if (scenario.type === 'delay') {
      const rider = personForPass(network, plan, 61385)
      assert.equal(rider.from, 'MONT')
      assert.equal(rider.to, 'MLBR')
      assert.equal(rider.beforeServed, false)
      assert.equal(rider.afterServed, true)
      assert.deepEqual(rider.after, plan.riders[0].after)
      assert.equal(rider.after.at(-1).arrive, scenario.delay === 14 ? 1567 : 1563)
    }
  }
})

test('an independently reconstructed scenario preserves the selected person’s exact itinerary', () => {
  const scenario = { type: 'closure', station: 'POWL', transfer: 3, seed: 99 }
  const first = simulate(network, scenario)
  const rider = personForPass(network, first, 'rider-25590')
  assert.equal(rider.from, 'POWL')
  assert.equal(rider.to, '16TH')
  assert.equal(rider.beforeServed, false)
  assert(rider.after.some((leg) => leg.line === 'shuttle'))
  const otherDevice = structuredClone(network)
  const replay = simulate(otherDevice, scenario)
  assert.deepEqual(personForPass(otherDevice, replay, 25590), rider)
})
