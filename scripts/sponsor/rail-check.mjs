import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { board } from '@vercel/board'
import { Sandbox } from '@vercel/sandbox'
import { hash } from './verify.mjs'
import { auditRail, validatePolicy } from './rail-audit.mjs'

const root = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root))
const target = fileURLToPath(new URL('public/data/rail-check.json', root))
const files = {
  network: 'public/data/transit.json', engine: 'src/engine.js', disruption: 'src/disruption.js',
  verifier: 'scripts/sponsor/rail-audit.mjs',
}
const sources = Object.entries(files).map(([key, path]) => ({ key, path, content: read(path) }))
const hashes = Object.fromEntries(sources.map(({ key, content }) => [key + 'Sha256', hash(content)]))
const network = JSON.parse(sources[0].content)
const channel = 'metropolis/dispatch'
const reviewReason = 'Dispatcher review remains open for crew availability, capacity and transfer feasibility. Simulation only.'
const tasks = [
  { key: 'policy', text: 'Design acceptance checks for the Metropolis rail blockage simulation and four stress scenarios for all links.' },
  { key: 'audit', text: 'Replay every rail link during peak service and with the proposed stress cases. Independently check all outcomes.', needs: [{ key: 'policy' }] },
  { key: 'review', text: 'Review modeled assumptions and limitations before operational use. Simulation only.', needs: [{ key: 'audit' }] },
]
const labels = ['Acceptance rules', 'Rail replay', 'Dispatcher review']
const summary = (result) => 'Verified ' + result.tested + ' incidents on ' + result.links + ' links · SHA-256 ' + hash(JSON.stringify(result))

async function policyFromDroid() {
  const model = process.env.DROID_MODEL || 'claude-opus-5-5'
  const prompt = `Propose machine-readable acceptance criteria and adversarial test inputs for a historical rail simulation.
No tools, prose, code or markdown. Return only one strict JSON object.
Every incident blocks one railway section in both directions. Queue releases are two minutes apart in each direction.
All earlier calls and all pre-incident boardings must remain unchanged. The first replacement buses leave five
minutes after onset. Shuttle turnaround requires at least three minutes. Minimum departure headway is five minutes.
Fleet limits are binding. No rider may arrive later after rerouting or introducing shuttles compared with the preceding option.
Translate these requirements into these exact keys, with integer minutes or true/false as appropriate:
releaseGap, unchangedUpstream, response, turnaround, minHeadway, limitFleet, preserveBoardings, maxArrivalRegression.
Also include stress, an array of four objects each with the exact integer keys at, duration, fleet.
Choose difficult and diverse cases for this network. The at values are minutes since service midnight.
In order, choose one time from each window [480,600], [720,840], [1200,1320], [1430,1500].
Use the fleet limits 0, 2, 4, 24 exactly once each in an order of your choosing. Choose each duration between
10 and 90 minutes using at least three different durations. Late transfers and long gaps are particularly important.
Each test will be assigned to twelve distinct links, in addition to a 5:07 PM test on every link.`
  const cwd = mkdtempSync(join(tmpdir(), 'metropolis-rail-'))
  try {
    const { HOME, PATH, USER } = process.env
    const { stdout } = await promisify(execFile)('droid', [
      'exec', '--require-folder-trust', '--disable-builtin-skills', '--only-tools', 'ExitSpecMode',
      '--output-format', 'json', '--model', model, prompt,
    ], { cwd, env: { HOME, PATH, USER }, timeout: 120000 })
    const meta = JSON.parse(stdout)
    const raw = meta.result ?? meta.output ?? meta.text ?? meta.response
    const sessionId = meta.session_id ?? meta.sessionId
    const durationMs = meta.duration_ms ?? meta.durationMs
    assert(typeof sessionId === 'string' && sessionId.length > 8, 'Missing Factory session')
    const policy = validatePolicy(typeof raw === 'string' ? JSON.parse(raw) : raw)
    return { policy, factory: { sessionId, method: 'droid exec', model, durationMs } }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

async function checkInSandbox(policy, credentials) {
  const vm = await Sandbox.create({ ...credentials, timeout: 120000, persistent: false, networkPolicy: 'deny-all' })
  try {
    const id = vm.currentSession().sessionId
    console.log('Vercel Sandbox', id)
    await vm.writeFiles([
      ...sources.map(({ path, content }) => ({ path, content })),
      { path: 'policy.json', content: Buffer.from(JSON.stringify(policy)) },
      { path: 'package.json', content: Buffer.from('{"type":"module"}') },
    ])
    const cmd = await vm.runCommand('node', [files.verifier])
    if (cmd.exitCode !== 0) throw new Error('Offline replay failed. ' + (await cmd.stderr()).slice(0, 250))
    const result = JSON.parse(await cmd.stdout())
    return { result, sandbox: { id, commandId: cmd.cmdId, exitCode: cmd.exitCode } }
  } finally {
    await vm.stop()
  }
}

async function claim(team, id, run) {
  const work = await team.tasks.claim(id, { lease: 300 })
  try {
    const result = await run()
    await work.complete(JSON.stringify(result))
    return result
  } catch (error) {
    await work.block('Operator input needed to resume the simulation audit.', { kind: 'needs_input' }).catch(() => {})
    throw error
  }
}

async function readBoard(team, ids) {
  assert.equal(new Set(ids).size, tasks.length)
  return Promise.all(ids.map(async (id, i) => {
    const { message } = await team.thread(id)
    assert.equal(message.channel, channel)
    assert.equal(message.text, tasks[i].text)
    assert.deepEqual(message.task.needs, i ? [ids[i - 1]] : [])
    return message.task
  }))
}

async function attest(team, ids, proposal, replay) {
  const rows = await readBoard(team, ids)
  assert.deepEqual(rows.map((t) => t.state), ['completed', 'completed', 'blocked'])
  assert.deepEqual(JSON.parse(rows[0].result), proposal)
  assert.deepEqual(JSON.parse(rows[1].result), replay)
  assert.equal(rows[2].blocked.kind, 'awaiting_approval')
  assert.equal(rows[2].blocked.reason, reviewReason)
  return { channel, taskId: ids[0], tasks: ids.map((id, i) => ({ id, label: labels[i], state: rows[i].state })), reason: reviewReason }
}

function verifySources() {
  for (const { path, content } of sources) assert(read(path).equals(content), 'Source changed during audit')
}

async function run() {
  const { values } = parseArgs({ options: {
    live: { type: 'boolean' }, readback: { type: 'boolean' }, resume: { type: 'string' }, output: { type: 'string' },
  } })
  assert(values.live !== values.readback, 'Specify --live or --readback')
  const output = values.output ? resolve(values.output) : target
  const { orgId: teamId, projectId } = JSON.parse(read('.vercel/project.json'))
  const token = process.env.VERCEL_OIDC_TOKEN
  delete process.env.VERCEL_OIDC_TOKEN
  assert(teamId && projectId && !process.env.BOARD_URL, 'Expected the linked project and hosted Vercel Board')
  const team = board({ team: teamId })
  if (values.readback) {
    const { sha256, ...receipt } = JSON.parse(readFileSync(output))
    assert.equal(hash(JSON.stringify(receipt)), sha256)
    for (const [key, value] of Object.entries(hashes)) assert.equal(receipt[key], value)
    const { factory, policy, sandbox, links, tested, checks, results } = receipt
    const replay = { sandbox, outcome: summary({ links, tested, checks, results }) }
    const reviewed = await attest(team, receipt.board.tasks.map((t) => t.id), { factory, policy }, replay)
    assert.deepEqual(reviewed, receipt.board)
    console.log('Verified hosted policy, replay digest and pending dispatcher approval')
    return
  }
  assert(token, 'Load the project OIDC token in .env.local')
  assert(!existsSync(output) && existsSync(dirname(output)), 'Use --output with a new file in an existing directory')
  const ids = values.resume ? values.resume.split(',') : (await team.tasks.createMany(channel,
    tasks.map((task) => ({ ...task, noSync: true, labels: { service: String(network.date), step: task.key } }))
  )).map((row) => row.id)
  console.log('Vercel Board', ids.join(','))
  const states = await readBoard(team, ids)
  if (values.resume) {
    const blocked = states.findIndex((t) => t.state === 'blocked' && t.blocked.kind === 'needs_input')
    if (blocked >= 0 && blocked < 2) await team.tasks.unblock(ids[blocked])
  }
  if (states[0].state !== 'completed') {
    const proposal = await claim(team.as('factory-droid'), ids[0], policyFromDroid)
    console.log('Factory policy', proposal.policy)
  }
  const checker = team.as('vercel-sandbox')
  const { factory, policy } = JSON.parse((await checker.thread(ids[0])).message.task.result)
  validatePolicy(policy)
  const expected = auditRail(network, policy)
  assert.equal(expected.links, 48)
  assert.equal(expected.tested, 96)
  verifySources()
  const replay = states[1].state === 'completed' ? JSON.parse(states[1].result)
    : await claim(checker, ids[1], async () => {
      const { result, sandbox } = await checkInSandbox(policy, { token, teamId, projectId })
      assert.deepEqual(result, expected)
      return { sandbox, outcome: summary(result) }
    })
  assert.equal(replay.outcome, summary(expected))
  assert(factory.sessionId && replay.sandbox.id && replay.sandbox.commandId && replay.sandbox.exitCode === 0)
  if (states[2].state !== 'blocked') await team.tasks.block(ids[2], reviewReason, { kind: 'awaiting_approval' })
  const record = await attest(team, ids, { factory, policy }, replay)
  const receipt = { generatedAt: new Date().toISOString(), board: record, factory, sandbox: replay.sandbox, policy, ...expected, ...hashes }
  receipt.sha256 = hash(JSON.stringify(receipt))
  verifySources()
  writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' })
  console.log('Verified', receipt.links, 'links,', receipt.tested, 'incidents.', receipt.sha256)
}

if (import.meta.main) run().catch((err) => {
  console.error(err.name, err.code || '', err.message.split('\n')[0].slice(0, 150))
  process.exitCode = 1
})
