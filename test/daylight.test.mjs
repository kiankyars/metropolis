import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solarLight } from '../src/sky-daylight.js'

test('San Francisco lighting covers noon, November dusk and the last train', () => {
  assert.equal(solarLight(450).daylight, 1)
  assert.equal(solarLight(720).day, 1)
  assert.ok(solarLight(1027).twilight > 0.9)
  assert.equal(solarLight(1150).daylight, 0)
  assert.equal(solarLight(1531).daylight, 0)
  for (let t = 450; t <= 1590; t++) {
    const { day, twilight, daylight, sun } = solarLight(t)
    assert.ok(day >= 0 && twilight >= 0 && daylight <= 1)
    assert.ok(Math.abs(sun.length() - 1) < 1e-10)
    assert.ok(sun.distanceTo(solarLight(t + 1440).sun) < 1e-10)
  }
})
