import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { board } from '@vercel/board'
import { hash } from './verify.mjs'

const root = new URL('../../', import.meta.url)
const { orgId } = JSON.parse(readFileSync(new URL('.vercel/project.json', root)))
assert(orgId && !process.env.BOARD_URL, 'Expected a linked Vercel project and a hosted Board')
const team = board({ team: orgId })

for (const filename of ['evidence.json', 'evidence-slow-walk.json']) {
  const { sha256, ...receipt } = JSON.parse(readFileSync(new URL('public/data/' + filename, root)))
  assert.equal(hash(JSON.stringify(receipt)), sha256)
  const ids = receipt.board.tasks.map(t => t.id)
  assert.equal(new Set(ids).size, 3)
  const messages = await Promise.all(ids.map(async id => (await team.thread(id)).message))
  for (const [i, message] of messages.entries()) {
    assert.equal(message.channel, 'metropolis/dispatch')
    assert.equal(message.task.state, ['completed', 'completed', 'blocked'][i])
    assert.deepEqual(message.task.needs, i ? [ids[i - 1]] : [])
  }
  const [plan, check, approval] = messages
  assert.deepEqual(JSON.parse(plan.task.result), receipt.report.holds)
  assert.equal(check.task.result, `Verified ${receipt.tested} combinations`)
  assert.equal(approval.task.blocked.kind, 'awaiting_approval')
  assert.equal(approval.task.blocked.reason, receipt.board.reason)
  console.log(filename, '· proposal and replay complete · dispatcher approval outstanding')
}
