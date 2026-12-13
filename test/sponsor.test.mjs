import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { simulate } from '../src/engine.js'
import { exportFeed } from '../src/export.js'
import { audit } from '../scripts/sponsor/audit.mjs'
import { bestRepair, connections, hash, scenario, tryHolds, verify } from '../scripts/sponsor/verify.mjs'

const bytes = readFileSync(new URL('../public/data/transit.json', import.meta.url))
const verifier = readFileSync(new URL('../scripts/sponsor/verify.mjs', import.meta.url))
const auditor = readFileSync(new URL('../scripts/sponsor/audit.mjs', import.meta.url))
const network = JSON.parse(bytes)
const data = connections(network, scenario)
const proposed = (bus, train, id = '2098132') => ({ holds: [
  { tripId: id, at: '24TH', minutes: bus }, { tripId: '2096771', at: 'DALY', minutes: train }
] })

test('last connection verifier uses both GTFS bridge departures and all hold combinations', () => {
  assert.equal(data.inbound.actual, 1531)
  assert.deepEqual(data.buses.map(t => t.id).sort(), ['2098132', '2098133'])
  const { best, tested } = bestRepair(data)
  assert.equal(tested, 2 * 61 * 61)
  assert.deepEqual(best, { busId: '2098132', busHold: 6, trainHold: 1, first: 1, second: 1, feasible: true, arrival: 1563 })
  assert.equal(tryHolds(data, '2098133', 6, 15).feasible, false)
  assert.equal(tryHolds(data, '2098133', 6, 16).feasible, true)
})

test('verification rejects broken transfers, wasteful holds and nonexistent trips', () => {
  for (const proposal of [proposed(5, 1), proposed(6, 0), proposed(7, 2), proposed(6, 16, '2098133')]) {
    assert(verify(network, scenario, proposal).checks.some(check => !check.ok))
  }
  assert.throws(() => verify(network, scenario, proposed(6, 1, '0012345')))
  assert.throws(() => verify(network, scenario, proposed(6.1, 1)))
  const changed = { ...scenario, transfer: 3 }
  assert(verify(network, changed, proposed(6, 1)).checks.some(c => !c.ok))
  assert(verify(network, changed, proposed(8, 5)).checks.every(c => c.ok))
})

async function exported(report, event = scenario) {
  const plan = simulate(network, event, report.holds)
  return unzipSync(await exportFeed(network, event, plan))['stop_times.txt']
}

test('the audit checks each exported GTFS row and catches a one-minute discrepancy', async () => {
  const report = proposed(6, 1)
  const rows = await exported(report)
  const result = audit(network, scenario, report, rows)
  assert.equal(result.totalRows, 9674)
  assert.equal(result.changedRows, 8)
  const damaged = new TextDecoder().decode(rows).replace('2098132,25:32:00,25:32:00', '2098132,25:32:00,25:33:00')
  assert.throws(() => audit(network, scenario, report, new TextEncoder().encode(damaged)), /Wrong departure/)
})

test('standalone sandbox entry points run offline and fail closed on an invalid repair', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'metropolis-verify-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, 'verify.mjs'), verifier)
  writeFileSync(join(cwd, 'transit.json'), bytes)
  writeFileSync(join(cwd, 'audit.mjs'), auditor)
  const rows = await exported(proposed(6, 1))
  writeFileSync(join(cwd, 'stop_times.txt'), rows)
  for (const [report, code] of [[proposed(6, 1), 0], [proposed(6, 0), 1]]) {
    writeFileSync(join(cwd, 'proposal.json'), JSON.stringify({ report, scenario }))
    const run = spawnSync(process.execPath, ['verify.mjs'], { cwd, encoding: 'utf8', env: {} })
    assert.equal(run.status, code, run.stderr)
    assert.deepEqual(JSON.parse(run.stdout), verify(network, scenario, report))
    const feed = spawnSync(process.execPath, ['audit.mjs'], { cwd, encoding: 'utf8', env: {} })
    assert.equal(feed.status, code, feed.stderr)
    if (code === 0) assert.deepEqual(JSON.parse(feed.stdout), audit(network, scenario, report, rows))
  }
})

const path = new URL('../public/data/evidence.json', import.meta.url)
for (const filename of readdirSync(new URL('.', path)).filter(name => /^evidence(-[a-z0-9-]+)?\.json$/.test(name))) {
  test(`the independent solver reproduces ${filename}`, async () => {
    const { sha256, ...body } = JSON.parse(readFileSync(new URL(filename, path)))
    assert.equal(hash(JSON.stringify(body)), sha256)
    assert.equal(body.networkSha256, hash(bytes))
    assert.equal(body.verifierSha256, hash(verifier))
    if (filename === 'evidence.json') assert.deepEqual(body.scenario, scenario)
    assert.equal(body.auditorSha256, hash(auditor))
    const result = audit(network, body.scenario, body.report, await exported(body.report, body.scenario))
    for (const [key, value] of Object.entries(result)) assert.deepEqual(body[key], value)
    assert(body.checks.every(c => c.ok))
    assert(body.factory.sessionId && body.sandbox.id && body.sandbox.commandId)
    const candidates = connections(network, body.scenario)
    for (const t of body.factory.trials) assert.deepEqual(tryHolds(candidates, t.busId, t.busHold, t.trainHold), t)
    assert.deepEqual(body.board.tasks.map(t => t.state), ['completed', 'completed', 'blocked'])
  })
}

test('the browser dispatch engine accepts the optimum and rejects an overlong hold', () => {
  const { holds } = existsSync(path) ? JSON.parse(readFileSync(path)).report : proposed(6, 1)
  const plan = simulate(network, scenario, holds)
  assert.equal(plan.before.stranded, 29)
  assert.equal(plan.after.stranded, 0)
  assert(plan.checks.every(c => c.ok))
  assert.equal(plan.riders[0].after.at(-1).arrive, verify(network, scenario, { holds }).arrival)
  assert.throws(() => simulate(network, scenario, proposed(7, 2).holds))
})

test('each published scenario keeps only its own checked GTFS receipt', async () => {
  const { verifyReceipt } = await import('../src/receipts.js')
  const { exportPack } = await import('../src/pack.js')
  const baseline = JSON.parse(readFileSync(path))
  const slow = JSON.parse(readFileSync(new URL('evidence-slow-walk.json', path)))
  assert.deepEqual(slow.scenario, { ...scenario, delay: 14, transfer: 2 })
  assert.deepEqual(slow.report.holds, proposed(9, 5).holds)
  assert.notEqual(slow.board.taskId, baseline.board.taskId)
  assert.notEqual(slow.factory.sessionId, baseline.factory.sessionId)
  assert.notEqual(slow.sandbox.id, baseline.sandbox.id)
  for (const [selected, other] of [[baseline, slow], [slow, baseline]]) {
    const event = selected.scenario
    assert(await verifyReceipt(selected, network, event))
    assert(!await verifyReceipt(other, network, event))
    assert(!await verifyReceipt(selected, { ...network, trips: [] }, event))
    const plan = simulate(network, event, selected.report.holds)
    const pack = unzipSync(await exportPack(network, event, plan, selected))
    assert.deepEqual(JSON.parse(new TextDecoder().decode(pack['verification.json'])), selected)
    assert.equal(hash(unzipSync(pack['replay.gtfs.zip'])['stop_times.txt']), selected.stopTimesSha256)
    assert.equal(plan.riders[0].after.at(-1).arrive, selected.arrival)
    assert.equal(plan.after.stranded, 0)
    const wrong = unzipSync(await exportPack(network, event, plan, other))
    assert(!wrong['verification.json'])
  }
})

test('a recomputed digest cannot authorize a different proposal or change the approval state', async () => {
  const { verifyReceipt } = await import('../src/receipts.js')
  const receipt = JSON.parse(readFileSync(path))
  const { sha256, ...body } = receipt
  body.report.headline = 'Unverified replacement'
  assert(!await verifyReceipt({ ...body, sha256 }, network, scenario))
  assert(!await verifyReceipt({ ...body, sha256: hash(JSON.stringify(body)) }, network, scenario))
  body.board.tasks.at(-1).state = 'completed'
  assert(!await verifyReceipt({ ...body, sha256: hash(JSON.stringify(body)) }, network, scenario))
  assert(!await verifyReceipt(null, network, scenario))
})

test('the sanitized Board trace is pinned to both receipts and preserves handoffs and recovery', async () => {
  const { verifiedTraces } = await import('../src/receipts.js')
  const trace = JSON.parse(readFileSync(new URL('trace.json', path)))
  const receipts = [path, new URL('evidence-slow-walk.json', path)].map(url => JSON.parse(readFileSync(url)))
  const runs = await verifiedTraces(trace, receipts)
  assert.equal(runs.length, 2)
  assert.deepEqual(await verifiedTraces(trace, receipts.slice(1)), [runs[1]])
  assert.deepEqual(await verifiedTraces(trace, []), [])
  for (const [i, { tasks, receiptSha256 }] of runs.entries()) {
    const receipt = receipts[i]
    assert.equal(receiptSha256, receipt.sha256)
    assert.deepEqual(tasks.map(t => t.id), receipt.board.tasks.map(t => t.id))
    const [plan, replay, review] = tasks
    assert.deepEqual(JSON.parse(plan.result), receipt.report.holds)
    assert.equal(plan.reply, receipt.report.brief)
    assert.equal(replay.reply, receipt.checks.map(c => c.detail).join('\n'))
    assert.equal(review.reason, receipt.board.reason)
    assert.equal(review.events.at(-1).kind, 'awaiting_approval')
    for (const [k, task] of tasks.entries()) {
      assert.deepEqual(task.needs, k ? [tasks[k - 1].id] : [])
      assert.equal(task.createdAt, task.events[0].at)
      if (k) assert.equal(task.events.find(e => e.type === 'task.ready').at, tasks[k - 1].events.at(-1).at)
      if (k < 2) {
        const claim = task.events.filter(e => e.type === 'task.claimed').at(-1)
        assert.equal(claim.actor, k === 0 ? 'factory-droid' : 'vercel-sandbox')
        assert.equal(claim.epoch, task.events.at(-1).epoch)
      }
    }
    assert.equal(plan.events.filter(e => e.type === 'task.claimed').length, i === 0 ? 2 : 1)
  }
  assert.doesNotMatch(JSON.stringify(trace), /@|team_|user_|bearer|access_token|vercel:/i)
  trace.runs[0].tasks[2].state = 'completed'
  assert.deepEqual(await verifiedTraces(trace, receipts), [])
})
