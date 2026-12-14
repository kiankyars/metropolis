import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import trace from '../public/data/rail-trace.json' with { type: 'json' }
import receipt from '../public/data/rail-check.json' with { type: 'json' }

const hash = (object) => createHash('sha256').update(JSON.stringify(object)).digest('hex')

test('the redacted Board timeline matches the reviewed proposal, Sandbox output and pending approval', () => {
  assert.equal(hash(trace), '3a5990589d9c06846c153fa8a4145d07d28b525df084230f2aebab8a5f3da9c2')
  const { sha256, ...record } = receipt
  assert.equal(hash(record), trace.receiptSha256)
  assert.equal(sha256, trace.receiptSha256)
  assert.equal(trace.channel, receipt.board.channel)
  assert.deepEqual(trace.tasks.map(({ id, label, state }) => ({ id, label, state })), receipt.board.tasks)
  const [proposal, replay, review] = trace.tasks
  const { policy, factory, sandbox, links, tested, checks, results } = receipt
  assert.deepEqual(proposal.result, { policy, factory })
  const digest = hash({ links, tested, checks, results })
  assert.deepEqual(replay.result, { sandbox, outcome: `Verified ${tested} incidents on ${links} links · SHA-256 ${digest}` })
  assert.equal(review.reason, receipt.board.reason)
  assert.equal(review.events.at(-1).kind, 'awaiting_approval')
  assert.equal(review.result, undefined)
})

test('each downstream task becomes ready at the preceding completion and is claimed only after handoff', () => {
  const workers = ['factory-droid', 'vercel-sandbox']
  for (const [i, task] of trace.tasks.entries()) {
    assert.deepEqual(task.needs, i ? [trace.tasks[i - 1].id] : [])
    assert.deepEqual(task.events.map((e) => e.type), [
      'task.created', ...(i ? ['task.ready'] : []), ...(i === 2 ? ['task.blocked'] : ['task.claimed', 'task.completed']),
    ])
    assert.equal(task.createdAt, task.events[0].at)
    if (i) assert.equal(task.events[1].at, trace.tasks[i - 1].events.at(-1).at)
    let last = Date.parse(task.createdAt)
    for (const event of task.events) {
      const time = Date.parse(event.at)
      assert(time >= last && time <= Date.parse(receipt.generatedAt))
      last = time
      if (event.type === 'task.claimed' || event.type === 'task.completed') {
        assert.equal(event.actor, workers[i])
        assert.equal(event.epoch, 1)
      } else assert.equal(event.actor, undefined)
    }
  }
})
