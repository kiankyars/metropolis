import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { board } from '@vercel/board'
import { verifyReceipt } from '../../src/receipts.js'
import { hash } from './verify.mjs'

const root = new URL('../../', import.meta.url)
const read = path => JSON.parse(readFileSync(new URL(path, root)))
const network = read('public/data/transit.json')
const { orgId } = read('.vercel/project.json')
assert(orgId && !process.env.BOARD_URL, 'Use the linked Vercel project and hosted Board')
const team = board({ team: orgId })
const channel = 'metropolis/dispatch'
const steps = ['plan', 'verify', 'review']
const profiles = ['factory-droid', 'vercel-sandbox']
const data = ['evidence.json', 'evidence-slow-walk.json'].map(name => read('public/data/' + name))

function expectedTexts({ delay, transfer }) {
  const minimum = transfer === 1 ? 'one minute' : transfer + ' minutes'
  return [
    `Recover the last Millbrae connection. Train 2096728 is ${delay} minutes late at 24th St Mission. Allow ${minimum} per transfer. Minimize total holds.`,
    'Compare the proposed repair against both final buses and all whole-minute holds up to one hour.',
    'Review dispatch feasibility before operational use. Simulation only.'
  ]
}

function eventView(e, id, step, reply, result) {
  assert.equal(e.message.channel, channel)
  const at = new Date(e.createdAt).toISOString()
  const view = { type: e.type, at }
  if (e.type === 'message.posted') {
    if (e.message.id === id) return null
    assert.equal(e.message.re, id)
    assert.equal(e.payload.text, reply)
  } else {
    assert.equal(e.message.id, id)
    assert.equal(e.payload.id, id)
  }
  if (e.type === 'task.ready') return view
  assert.equal(e.actor.verified, true)
  assert(e.payload.by.actor === e.actor.id)
  if (e.payload.by.profile != null) {
    assert(profiles[step] && e.payload.by.profile === profiles[step])
    view.actor = profiles[step]
  }
  if (['task.claimed', 'task.completed'].includes(e.type)) {
    assert(view.actor && Number.isSafeInteger(e.payload.epoch))
    view.epoch = e.payload.epoch
  }
  if (e.type === 'task.completed') assert.equal(e.payload.result, result)
  if (e.type === 'task.blocked') {
    const kind = step === 2 ? 'awaiting_approval' : 'needs_input'
    assert.equal(e.payload.kind, kind)
    view.kind = kind
  }
  return view
}

async function taskTrace(record, step) {
  const { id, state } = record.board.tasks[step]
  const { message, replies } = await team.thread(id)
  assert.equal(message.id, id)
  assert.equal(message.channel, channel)
  assert(!message.editedAt && !message.deleted)
  const text = expectedTexts(record.scenario)[step]
  assert(message.text === text)
  const labels = { service: '20261115', step: steps[step], 'board.task': state }
  for (const [key, value] of Object.entries(labels)) assert(message.labels[key] === value)
  const needs = step ? [record.board.tasks[step - 1].id] : []
  assert.deepEqual(message.task.needs, needs)
  assert.equal(message.task.state, state)
  const result = [JSON.stringify(record.report.holds), `Verified ${record.tested} combinations`][step]
  const reply = [record.report.brief, record.checks.map(c => c.detail).join('\n')][step]
  const reason = step === 2 ? record.board.reason : undefined
  if (step === 2) {
    assert.equal(message.task.blocked.kind, 'awaiting_approval')
    assert(message.task.blocked.reason === reason)
  } else {
    assert(message.task.result === result)
    assert(replies.some(r => r.by.profile === profiles[step] && r.text === reply && !r.editedAt))
  }
  const page = await team.poll({ channel, re: id, last: 100, all: true })
  const events = page.events.map(e => eventView(e, id, step, reply, result)).filter(Boolean)
  const expected = step === 2
    ? ['task.created', 'task.ready', 'task.blocked']
    : ['task.created', ...(step ? ['task.ready'] : []), 'task.claimed', 'message.posted', 'task.completed']
  if (step === 0 && record.scenario.delay === 12) expected.splice(1, 0, 'task.claimed', 'task.blocked', 'task.unblocked')
  assert.deepEqual(events.map(e => e.type), expected)
  return { id, text, labels, needs, state, createdAt: new Date(message.createdAt).toISOString(), events, reply, result, reason }
}

async function main() {
  const runs = []
  for (const receipt of data) {
    assert(await verifyReceipt(receipt, network, receipt.scenario))
    const tasks = await Promise.all(steps.map((_, step) => taskTrace(receipt, step)))
    for (const [i, task] of tasks.entries()) {
      if (i) assert.equal(task.events.find(e => e.type === 'task.ready').at, tasks[i - 1].events.at(-1).at)
    }
    runs.push({ receiptSha256: receipt.sha256, tasks })
  }
  const trace = { runs }
  writeFileSync(new URL('public/data/trace.json', root), JSON.stringify(trace, null, 2) + '\n')
  console.log('Two hosted Board workflows verified. Trace SHA-256', hash(JSON.stringify(trace)))
}

main().catch(err => {
  console.error('Board trace validation failed.', err.name, err.stack?.split('\n').find(s => s.includes('trace.mjs:'))?.match(/trace.mjs:\d+:\d+/)?.[0] ?? '')
  process.exitCode = 1
})
