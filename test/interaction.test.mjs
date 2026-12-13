import { test } from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import { simulate } from '../src/engine.js'
import { tryDepartureTimes } from '../src/trial.js'
import { linkFor, readLink } from '../src/links.js'

test('a bus hold alone leaves 17 journeys unfinished and the extra train minute matters', () => {
  const plan = simulate(network)
  for (const [bus, train, atMission, atDaly] of [
    [0, 0, 29, 0],
    [5, 1, 29, 0],
    [6, 0, 0, 17],
    [6, 1, 0, 0],
    [7, 1, 0, 17],
    [7, 2, 0, 0],
  ]) {
    const v = tryDepartureTimes(plan, bus, train)
    assert.deepEqual([v.missedBus, v.missedTrain, v.served], [atMission, atDaly, 29 - atMission - atDaly])
  }
  assert.equal(tryDepartureTimes(plan, 6, 1, 1).served, 12)
  assert.equal(tryDepartureTimes(plan, 6, 16, 1).served, 29)
  assert.equal(tryDepartureTimes(plan, 6, 1).arrives, 1563)
  assert.throws(() => tryDepartureTimes(plan, -1, 1))
  assert.deepEqual(
    plan.holds.map((h) => h.minutes),
    [6, 1],
  )
})
test('the timing experiment agrees with every delay and transfer available in the UI', () => {
  for (let delay = 1; delay <= 30; delay++)
    for (let transfer = 1; transfer <= 10; transfer++) {
      const plan = simulate(network, { delay, transfer })
      for (const [i, p] of plan.alternatives.entries()) {
        assert.equal(tryDepartureTimes(plan, p.busHold, p.trainHold, i).served, plan.after.served)
        if (p.busHold) assert.ok(tryDepartureTimes(plan, p.busHold - 1, p.trainHold, i).missedBus > 0)
        if (p.trainHold) assert.ok(tryDepartureTimes(plan, p.busHold, p.trainHold - 1, i).missedTrain > 0)
      }
    }
})
test('rider links reproduce the same scenario and only accept valid settings', () => {
  const examples = [
    { type: 'delay', delay: 14, transfer: 2 },
    { type: 'elevator', station: 'DALY', transfer: 5 },
    { type: 'closure', station: 'PITT', transfer: 4 },
    { type: 'fleet', cut: 45, transfer: 2 },
  ]
  for (const s of examples) {
    const a = simulate(network, s)
    const { scenario, pass } = readLink(
      new URL(linkFor('https://example.org', a.scenario, 2)).search,
      network,
    )
    assert.deepEqual(scenario, s)
    assert.deepEqual(simulate(network, scenario).riders[pass], a.riders[2])
  }
  assert.deepEqual(readLink('?case=slow&pass=8188181', network), { scenario: examples[0], pass: null })
  assert.deepEqual(readLink('?case=prototype&pass=-1&delay=NaN&transfer=0', network), {
    scenario: { type: 'delay', delay: 12, transfer: 1 },
    pass: null,
  })
})
