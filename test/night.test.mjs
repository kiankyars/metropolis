import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import standard from '../public/data/evidence.json' with { type: 'json' }
import slow from '../public/data/evidence-slow-walk.json' with { type: 'json' }
import { simulate } from '../src/engine.js'
import { nightShift } from '../src/night.js'
import { cameras, travel, viewpoint } from '../src/cameras.js'
import { linkFor, readLink } from '../src/links.js'

test('night shift follows each verified service plan all the way to Millbrae', () => {
  for (const record of [standard, slow]) {
    const p = simulate(network, record.scenario, record.report.holds)
    const scene = nightShift(p, record, String)
    const [first, bus, train] = p.riders[0].after
    assert.deepEqual(
      scene.map((row) => row[0]),
      [0, 5, 10, 16, 21, 27, 34, 42],
    )
    assert.equal(scene[3][2], first.arrive)
    assert.equal(scene[4][1], first.arrive)
    assert.match(scene[4][6], new RegExp(String(bus.depart)))
    assert.match(scene[4][6], /17 still miss/)
    assert.equal(scene[5][2], train.depart)
    assert.equal(scene[6][2], train.arrive)
    assert.equal(scene[7][1], record.arrival)
    assert.match(scene[7][5], /29 → 0 stranded/)
    assert.doesNotMatch(JSON.stringify(nightShift(p, null, String)), /Factory|Sandbox|7,442/)
  }
})
test('a QR link identifies a single crowd member separately from the eight featured travelers', () => {
  const plan = simulate(network, { type: 'closure', station: 'POWL' })
  const url = linkFor('https://example.org', plan.scenario, 'rider-25590')
  const { pass, scenario } = readLink(new URL(url).search, network)
  assert.equal(pass, 'rider-25590')
  assert.deepEqual(scenario, { type: 'closure', station: 'POWL', transfer: 1 })
  for (const key of ['rider-0', 'rider-66138', 'rider-025590', 'rider-1.1', 'rider--34', 'rider-1extra']) {
    assert.equal(readLink('?pass=' + key, network).pass, null)
  }
})
test('the interactive camera travels through the shortest arc without losing its target', () => {
  for (const w of [390, 1440]) {
    for (let i = 0; i < cameras.length; i++) {
      const from = viewpoint(i, { w }),
        to = viewpoint((i + 1) % cameras.length, { w })
      const path = travel(from, to, 2)
      const end = path(2.01)
      for (const k of ['x', 'z', 'pitch', 'span']) assert(Math.abs(end[k] - to[k]) < 0.0001)
      assert(Math.abs(end.angle - from.angle) <= Math.PI)
      assert(Math.abs(Math.cos(end.angle) - Math.cos(to.angle)) < 0.0001)
      for (let t = 0; t <= 2; t += 0.1) assert(path(t).span > 0)
    }
  }
})
