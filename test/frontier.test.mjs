import test from 'node:test'
import assert from 'node:assert/strict'
import network from '../public/data/transit.json' with { type: 'json' }
import standard from '../public/data/evidence.json' with { type: 'json' }
import slow from '../public/data/evidence-slow-walk.json' with { type: 'json' }
import { connections, tryHolds } from '../scripts/sponsor/verify.mjs'
import { simulate } from '../src/engine.js'
import { searchHolds } from '../src/frontier.js'
import { verifyReceipt } from '../src/receipts.js'
import { replayHolds } from '../src/trial.js'

for (const [receipt, totals] of [
  [standard, [1815, 1035]],
  [slow, [1586, 861]],
]) {
  test(`each of 7,442 schedules matches the rider replay and independent verifier at ${receipt.scenario.delay} min late`, async () => {
    const { scenario, report } = receipt
    assert(await verifyReceipt(receipt, network, scenario))
    const plan = simulate(network, scenario, report.holds)
    const options = searchHolds(plan)
    const candidates = connections(network, scenario)
    assert.deepEqual(
      options.map((g) => [g.tripId, g.name]),
      [
        ['2098132', 'Express'],
        ['2098133', 'Local'],
      ],
    )
    assert.equal(
      options.reduce((n, g) => n + g.cells.length, 0),
      receipt.tested,
    )
    assert.deepEqual(
      options.map((g) => g.feasible),
      totals,
    )
    for (const [i, { tripId, cells, feasible, best }] of options.entries()) {
      assert(cells instanceof Uint8Array)
      assert.equal(cells.length, 61 * 61)
      assert.equal(feasible, cells.filter((v) => !v).length)
      assert.deepEqual(new Set(cells), new Set([0, 17, 29]))
      const choice = plan.alternatives[i]
      assert.deepEqual(best, { bus: choice.busHold, train: choice.trainHold })
      for (let train = 0; train <= 60; train++) {
        for (let bus = 0; bus <= 60; bus++) {
          const stranded = cells[train * 61 + bus]
          assert.equal(stranded, replayHolds(plan, bus, train, i).after.stranded)
          assert.equal(!stranded, tryHolds(candidates, tripId, bus, train).feasible)
          if (!stranded) assert(bus + train >= best.bus + best.train)
        }
      }
    }
    const [winner] = options
    assert.equal(winner.tripId, report.holds[0].tripId)
    assert.deepEqual(winner.best, { bus: report.holds[0].minutes, train: report.holds[1].minutes })
    assert(winner.best.bus + winner.best.train < options[1].best.bus + options[1].best.train)
  })
}

test('recomputes both minima from unheld trips, including no hold and no feasible schedule', () => {
  const plan = simulate(network)
  const trial = replayHolds(plan, 30, 4, 1)
  assert.deepEqual(searchHolds(trial), searchHolds(plan))
  const early = searchHolds(simulate(network, { delay: 1 }))
  assert.deepEqual(early[0].best, { bus: 0, train: 0 })
  assert.deepEqual(early[1].best, { bus: 0, train: 10 })
  const late = searchHolds(simulate(network, { delay: 80 }))
  for (const grid of late) {
    assert.equal(grid.best, null)
    assert.equal(grid.feasible, 0)
    assert(grid.cells.every((n) => n === 29))
  }
  assert.throws(() => searchHolds({ scenario: { type: 'closure' } }), RangeError)
})
