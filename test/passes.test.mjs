import test from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import QRCode from 'qrcode'
import network from '../public/data/transit.json' with { type: 'json' }
import { personForPass } from '../src/crowd-pass.js'
import { simulate } from '../src/engine.js'
import { readLink } from '../src/links.js'
import { exportPack } from '../src/pack.js'
import { renderPasses } from '../src/passes.js'
import { replayHolds } from '../src/trial.js'

function checkCode(card, url) {
  const { modules } = QRCode.create(url)
  const side = modules.size + 8
  assert(card.includes(`viewBox="0 0 ${side} ${side}"`))
  const actual = new Uint8Array(modules.size ** 2)
  for (const [, x, y, length] of card.matchAll(/M(\d+) (\d+)\.5h(\d+)/g)) {
    const offset = (Number(y) - 4) * modules.size + Number(x) - 4
    actual.fill(1, offset, offset + Number(length))
  }
  assert.deepEqual(actual, modules.data)
}

test('each printed QR targets the exact rider and journey on the receiving device', () => {
  for (const scenario of [
    { type: 'delay', delay: 12, transfer: 1 },
    { type: 'delay', delay: 14, transfer: 2 },
  ]) {
    const plan = simulate(network, scenario)
    const origin = 'https://example.org'
    const page = renderPasses(network, plan, origin)
    const cards = [...page.matchAll(/<article data-rider="(rider-\d+)">([\s\S]+?)<\/article>/g)]
    assert.equal(cards.length, 29)
    assert.equal(new Set(cards.map((x) => x[1])).size, 29)
    assert.equal(cards[0][1], 'rider-61385')
    assert.match(cards[0][2], /Maya · Rider 61385/)
    assert.match(cards[0][2], scenario.delay === 12 ? /2:03 AM/ : /2:07 AM/)
    assert.match(page, /11:47 PM/)
    assert.match(page, /<sup>\+1<\/sup>/)
    const receiver = simulate(network, scenario)
    for (const [, id, card] of cards) {
      const url = new URL(card.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&'))
      assert.equal(url.origin, origin)
      checkCode(card, url.href)
      const params = readLink(url.search, network)
      assert.deepEqual(params.scenario, scenario)
      assert.equal(params.pass, id === 'rider-61385' ? 0 : id)
      const actual = params.pass === 0 ? receiver.riders[0] : personForPass(network, receiver, params.pass)
      const expected = personForPass(network, plan, id)
      assert(expected.affected)
      assert.deepEqual(actual.before, expected.before)
      assert.deepEqual(actual.after, expected.after)
      for (const leg of actual.after) assert(card.includes(leg.tripId))
    }
  }
})

test('a delay dispatch pack links to its self-contained four-up Letter sheets', async () => {
  const plan = simulate(network)
  const files = unzipSync(await exportPack(network, plan.scenario, plan))
  assert.match(strFromU8(files['dispatch.html']), /href="rider-passes.html"/)
  const page = strFromU8(files['rider-passes.html'])
  assert.match(page, /https:\/\/metropolis-night-shift\.vercel\.app\//)
  assert.match(page, /@page\{size:letter/)
  assert.match(page, /window\.print\(\)/)
  const sheets = [...page.matchAll(/<section>([\s\S]*?)<\/section>/g)]
  assert.deepEqual(
    sheets.map(([, sheet]) => sheet.match(/<article /g).length),
    [4, 4, 4, 4, 4, 4, 4, 1],
  )
  assert.equal(page.match(/Simulation only · No fare value/g).length, 29)
  assert.doesNotMatch(page, /<img|<script|<link /)
})

test('no QR sheets are supplied for unverified trials or unrelated disruptions', async () => {
  assert.equal(renderPasses(network, replayHolds(simulate(network), 6, 0)), null)
  assert.equal(renderPasses(network, simulate(network, { delay: 31 })), null)
  const fleet = simulate(network, { type: 'fleet' })
  const files = unzipSync(await exportPack(network, fleet.scenario, fleet))
  assert(!files['rider-passes.html'])
  assert.doesNotMatch(strFromU8(files['dispatch.html']), /rider-passes/)
})
