import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { Sandbox } from '@vercel/sandbox'
import { bestRepair, connections, hash, scenario as baseline } from './verify.mjs'
import { dispatch, dispatchCli } from './droid.mjs'
import { audit } from './audit.mjs'
import { unzipSync } from 'fflate'
import { simulate } from '../../src/engine.js'
import { exportFeed } from '../../src/export.js'

const dataDir = new URL('../../public/data/', import.meta.url)
const channel = 'metropolis/dispatch'
const networkBytes = readFileSync(new URL('transit.json', dataDir))
const network = JSON.parse(networkBytes)
const verifier = readFileSync(new URL('verify.mjs', import.meta.url))

const auditor = readFileSync(new URL('audit.mjs', import.meta.url))

async function checkInSandbox(scenario, report, stopTimes, credentials) {
  const vm = await Sandbox.create({ ...credentials, timeout: 120_000, persistent: false, networkPolicy: 'deny-all' })
  try {
    const id = vm.currentSession().sessionId
    console.log('Vercel Sandbox', id)
    await vm.writeFiles([
      { path: 'verify.mjs', content: verifier },
      { path: 'audit.mjs', content: auditor },
      { path: 'stop_times.txt', content: Buffer.from(stopTimes) },
      { path: 'transit.json', content: networkBytes },
      { path: 'proposal.json', content: Buffer.from(JSON.stringify({ scenario, report })) }
    ])
    const cmd = await vm.runCommand('node', ['audit.mjs'])
    if (cmd.exitCode !== 0) throw new Error(`Sandbox verification failed: ${(await cmd.stderr()).slice(0, 400)}`)
    return { result: JSON.parse(await cmd.stdout()), sandbox: { id, commandId: cmd.cmdId, exitCode: cmd.exitCode } }
  } finally {
    await vm.stop()
  }
}

function solveOffline(scenario) {
  const { best } = bestRepair(connections(network, scenario))
  return { report: { holds: [
    { tripId: best.busId, at: '24TH', minutes: best.busHold },
    { tripId: '2096771', at: 'DALY', minutes: best.trainHold }
  ] } }
}

async function work(team, id, handler) {
  const claim = await team.tasks.claim(id, { lease: 300 })
  try {
    const { value, summary } = await handler()
    await claim.complete(summary)
    return value
  } catch (err) {
    await claim.block('Run stopped. Inspect the operator console before retrying.', { kind: 'needs_input' }).catch(() => {})
    throw err
  }
}

export function request({ delay, transfer, name }) {
  const scenario = { ...baseline, delay: Number(delay ?? baseline.delay), transfer: Number(transfer ?? baseline.transfer) }
  const data = connections(network, scenario)
  assert(data.inbound.actual + scenario.transfer > data.buses[0].depart, 'The original connection still works. Increase the delay or transfer time.')
  bestRepair(data)
  const custom = scenario.delay !== baseline.delay || scenario.transfer !== baseline.transfer
  const suffix = name ?? (custom ? `delay-${scenario.delay}-transfer-${scenario.transfer}` : undefined)
  if (suffix !== undefined) assert(/^[a-z0-9][a-z0-9-]{0,47}$/.test(suffix), 'Use a short, lowercase alphanumeric name with optional hyphens')
  return { scenario, filename: suffix ? `evidence-${suffix}.json` : 'evidence.json' }
}

export async function run(options) {
  const { local: offline, plain, developerBoard, cli, resumePlan } = options
  const { scenario, filename } = request(options)
  const transfer = scenario.transfer === 1 ? 'one minute' : `${scenario.transfer} minutes`
  let credentials
  if (!offline && developerBoard) {
    const { projectId, orgId: teamId } = JSON.parse(readFileSync(new URL('../../.vercel/project.json', import.meta.url)))
    const token = process.env.VERCEL_OIDC_TOKEN
    assert(projectId && teamId && token, 'Link Vercel and load the project OIDC token first')
    credentials = { projectId, teamId, token }
    // Keep project credentials scoped to the sandbox. Board reads the local developer login.
    delete process.env.VERCEL_OIDC_TOKEN
  }
  const team = offline ? board({ backend: local({ memory: true }) }) : board({ team: credentials?.teamId })
  if (!offline) assert(!process.env.BOARD_URL, 'Live evidence requires Vercel-hosted Board')
  const tasks = [
    { key: 'plan', text: `Recover the last Millbrae connection. Train 2096728 is ${scenario.delay} minutes late at 24th St Mission. Allow ${transfer} per transfer. Minimize total holds.` },
    { key: 'verify', text: 'Compare the proposed repair against both final buses and all whole-minute holds up to one hour.', needs: [{ key: 'plan' }] },
    { key: 'review', text: 'Review dispatch feasibility before operational use. Simulation only.', needs: [{ key: 'verify' }] }
  ]
  let rows
  if (resumePlan) {
    const ids = resumePlan.split(',')
    assert.equal(ids.length, 3)
    rows = await Promise.all(ids.map(async id => (await team.thread(id)).message))
    for (const [i, row] of rows.entries()) {
      assert.equal(row.channel, channel)
      assert.equal(row.text, tasks[i].text)
      assert.deepEqual(row.task.needs, i ? [ids[i - 1]] : [])
      assert.equal(row.task.state, i ? 'waiting' : 'blocked')
    }
    assert.equal(rows[0].task.blocked.kind, 'needs_input')
    await team.tasks.unblock(ids[0])
  } else {
    rows = await team.tasks.createMany(channel, tasks.map(t => ({ ...t, noSync: true, labels: { step: t.key, service: String(network.date) } })))
  }
  const [plan, check, review] = rows
  assert.equal(check.task.state, 'waiting')
  console.log(offline ? 'Vercel Board SDK (in memory)' : 'Vercel Board', channel, rows.map(t => t.id))
  const planner = team.as(offline ? 'solver' : 'factory-droid')
  const { report, factory } = await work(planner, plan.id, async () => {
    const value = offline ? solveOffline(scenario) : cli ? await dispatchCli(network, scenario) : await dispatch(network, scenario, { plain })
    console.log('Proposed repair', value.report)
    const patch = JSON.stringify(value.report.holds)
    await planner.reply(plan.id, value.report.brief ?? patch)
    return { value, summary: patch }
  })

  const checker = team.as(offline ? 'local-check' : 'vercel-sandbox')
  const { result, sandbox } = await work(checker, check.id, async () => {
    const task = (await checker.thread(plan.id)).message.task
    const holds = JSON.parse(task.result)
    assert.deepEqual(holds, report.holds)
    const schedule = simulate(network, scenario, holds)
    const feed = await exportFeed(network, scenario, schedule)
    const stopTimes = unzipSync(feed)['stop_times.txt']
    const expected = audit(network, scenario, { holds }, stopTimes)
    assert(expected.checks.every(c => c.ok), 'Local verification failed')
    const value = offline ? { result: expected } : await checkInSandbox(scenario, { holds }, stopTimes, credentials)
    assert.deepEqual(value.result, expected, 'The independent replay and local verification disagree')
    const summary = expected.checks.map(c => c.detail).join('\n')
    console.log(summary)
    await checker.reply(check.id, summary)
    return { value, summary: `Verified ${expected.tested} combinations` }
  })
  const reason = 'Confirm vehicle availability, operator limits and platform transfer times. No live service changes.'
  await team.tasks.block(review.id, reason, { kind: 'awaiting_approval' })
  const states = await Promise.all(rows.map(async ({ id }, i) => {
    const { message } = await team.thread(id)
    return { id, label: ['Dispatch proposal', 'Independent replay', 'Dispatcher review'][i], state: message.task.state }
  }))
  assert.deepEqual(states.map(t => t.state), ['completed', 'completed', 'blocked'])
  const evidence = {
    generatedAt: new Date().toISOString(), scenario, report,
    board: { channel, taskId: plan.id, tasks: states, reason }, factory, sandbox,
    ...result, networkSha256: hash(networkBytes), verifierSha256: hash(verifier), auditorSha256: hash(auditor)
  }
  if (!offline) {
    assert(factory.sessionId && sandbox.id && sandbox.commandId)
    evidence.sha256 = hash(JSON.stringify(evidence))
    const tmp = new URL(filename + '.tmp', dataDir)
    writeFileSync(tmp, JSON.stringify(evidence, null, 2) + '\n')
    renameSync(tmp, new URL(filename, dataDir))
    console.log(`Verified and saved public/data/${filename}`, evidence.sha256)
  } else {
    console.log('Offline test passed. No Factory, cloud Board, Sandbox or evidence write.')
  }
  return evidence
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    local: { type: 'boolean' }, plain: { type: 'boolean' }, 'developer-board': { type: 'boolean' },
    cli: { type: 'boolean' }, 'resume-plan': { type: 'string' }, delay: { type: 'string' },
    transfer: { type: 'string' }, name: { type: 'string' }
  } })
  run({ ...values, resumePlan: values['resume-plan'], developerBoard: values['developer-board'] }).catch(err => {
    console.error(err.name, err.message)
    process.exitCode = 1
  })
}
