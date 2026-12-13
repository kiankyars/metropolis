// Run with node scripts/smoke.mjs after npx playwright install chromium.
// BASE_URL selects the deployment. CHROMIUM_PATH selects a local browser binary.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright'
import QRCode from 'qrcode'

const base = new URL(process.env.BASE_URL || 'https://metropolis-bay.vercel.app')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const errors = []
const click = (page, area, action) => page.locator(`#${area} [data-do="${action}"]`).click()
const text = async (page, selector, expected) => {
  const element = page.locator(selector)
  await element.waitFor({ state: 'visible' })
  assert.match(await element.textContent(), expected, selector + ' should match ' + expected)
}

async function run(mobile, test) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    args: mobile ? ['--disable-webgl'] : []
  })
  try {
    const context = await browser.newContext({
      viewport: mobile ? { width: 320, height: 700 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', acceptDownloads: true
    })
    context.setDefaultTimeout(15000)
    context.setDefaultNavigationTimeout(40000)
    context.on('page', tab => {
      tab.on('pageerror', e => errors.push(e.message))
      tab.on('response', r => {
        if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`)
      })
    })
    return await test(await context.newPage())
  } finally {
    await browser.close()
  }
}

async function checkMap(page, mobile) {
  await text(page, '#impact h1', /29 riders stranded/)
  await text(page, '#dock [data-do="review"]', /Find recovery plan/)
  assert.equal(await page.locator('.metro-stop').count(), 50)
  const mode = await page.locator('.metro-base').evaluate(canvas => {
    const sample = document.createElement('canvas')
    sample.width = sample.height = 32
    const ctx = sample.getContext('2d')
    ctx.drawImage(canvas, 0, 0, 32, 32)
    const colors = new Set(new Uint32Array(ctx.getImageData(0, 0, 32, 32).data.buffer))
    if (colors.size < 10) throw Error('Empty map canvas')
    return canvas.getContext('webgl2') ? 'WebGL' : '2D'
  })
  if (mobile) assert.equal(mode, '2D')
  console.log(`${mobile ? 'Mobile' : 'Desktop'} · ${mode} map rendered with 50 stations`)
}

async function review(page, before, after) {
  await click(page, 'dock', 'review')
  await text(page, '#dock h2', /Recovery plan/)
  assert.deepEqual(await page.locator('.comparison strong').allTextContents(), [before, after])
  assert(await page.locator('#dock [data-do="apply"]').isEnabled())
  if (after !== '0') await text(page, '#dock .warn', /still have no route/)
}

async function download(page, action, suffix) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, 'dialog', action)])
  assert(file.suggestedFilename().endsWith(suffix), file.suggestedFilename())
  assert.equal(await file.failure(), null)
  return readFile(await file.path())
}

async function checkExports(page) {
  await click(page, 'dock', 'export')
  const pack = unzipSync(await download(page, 'zip', '-dispatch.zip'))
  assert.match(strFromU8(pack['dispatch.html']), /29 → 0 stranded/)
  assert.match(strFromU8(pack['driver-timetable.csv']), /"2098132".*"01:32 \+1"/)
  assert.match(strFromU8(pack['rider-itineraries.csv']), /"2096771".*"02:03 \+1"/)
  assert.match(strFromU8(pack['assumptions.txt']), /Historical exercise/)
  await click(page, 'right', 'export')
  const feed = await download(page, 'gtfs', '.gtfs.zip')
  assert(feed.equals(pack['replay.gtfs.zip']), 'Standalone feed differs from dispatch pack')
  const times = unzipSync(feed)['stop_times.txt']
  const rows = strFromU8(times).trim().split(/\r?\n/).slice(1)
  assert.equal(rows.length, 9674)
  assert(rows.includes('2098132,25:32:00,25:32:00,M60-B,1,0,1'))
  assert(rows.includes('2096771,26:03:00,26:03:00,W40-3,5,1,0'))

  await click(page, 'dock', 'log')
  await text(page, '#dock h2', /Verified replay/)
  await text(page, '#dock .trace', /7,442 alternatives.*9,674 stop times/)
  await click(page, 'dock', 'proof')
  assert.deepEqual(await page.locator('#dialog h3').allTextContents(), ['Vercel Board · metropolis/dispatch', 'Factory Droid', 'Vercel Sandbox'])
  await text(page, '.task-intake', /Train 2096728 is 12 minutes late/)
  await text(page, '.history', /factory-droid claimed task 1.*vercel-sandbox claimed task 2.*Dispatcher review requested/s)
  const receipt = JSON.parse(await download(page, 'receipt', '-verification.json'))
  assert.deepEqual(receipt, JSON.parse(strFromU8(pack['verification.json'])))
  const { sha256, ...body } = receipt
  assert.equal(digest(JSON.stringify(body)), sha256)
  assert.equal(digest(times), receipt.stopTimesSha256)
  assert.equal(receipt.totalRows, rows.length)
  assert.equal(receipt.changedRows, 8)
  assert.equal(receipt.tested, 7442)
  assert.deepEqual(receipt.board.tasks.map(t => t.state), ['completed', 'completed', 'blocked'])
  assert.deepEqual(receipt.report.holds.map(h => [h.tripId, h.minutes]), [['2098132', 6], ['2096771', 1]])
  await click(page, 'nav', 'map')
  console.log('Dispatch pack · standalone GTFS and receipt match · 9,674 stop times · 8 changed')
}

async function checkPass(page) {
  await text(page, '#pass .mp-name', /Maya’s journey/)
  assert.deepEqual(await page.locator('.mp-codes b').allTextContents(), ['MONT', 'MLBR'])
  await text(page, '.mp-result', /Reconnected/)
  await text(page, '.mp-summary', /52 min · 2 transfers/)
  await text(page, '.mp-date', /Mon, Nov 16, 2026 · Pacific time/)
  assert.deepEqual(await page.locator('.mp-time').allTextContents(), ['1:11 AM', '1:32 AM', '1:48 AM', '2:03 AM'])
  assert.deepEqual(await page.locator('.mp-change').allTextContents(), ['Arr. 1:31 AM · 1 min transfer', 'Arr. 1:47 AM · 1 min transfer'])
  await page.locator('.mp-previous summary').click()
  await text(page, '.mp-why', /bus was scheduled for 1:26 AM/)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Pass overflows viewport')
}

async function checkRider(page) {
  await click(page, 'impact', 'riders')
  assert.match(await page.locator('#rider option:checked').textContent(), /Maya.*Millbrae/)
  await text(page, '.lastLeg', /2:03 AM.*Millbrae.*Destination reached/s)
  await click(page, 'mode', 'before')
  await text(page, '.lastLeg', /Missed the last bus/)
  await click(page, 'mode', 'after')
  await click(page, 'dock', 'leg-1')
  await text(page, '.leg.current', /2098132/)
  await click(page, 'dock', 'pass')
  const url = await page.locator('#passLink').getAttribute('href')
  assert.equal(new URL(url).origin, base.origin)
  assert.equal(await page.locator('.codeBox').getAttribute('href'), url)
  assert.deepEqual(Object.fromEntries(new URL(url).searchParams), { case: 'delay', delay: '12', transfer: '1', pass: '0' })
  // Sample every module of the rendered PNG, including the three-module quiet zone in its scale.
  const { size, data } = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
  const modules = await page.locator('.codeBox img').evaluate(async (img, n) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    const side = canvas.width = canvas.height = img.naturalWidth
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const rgba = ctx.getImageData(0, 0, side, side).data
    const center = i => Math.floor((i + 3.5) * side / (n + 6))
    return Array.from({ length: n * n }, (_, i) =>
      Number(rgba[4 * (center(Math.floor(i / n)) * side + center(i % n))] < 128))
  }, size)
  assert.deepEqual(modules, [...data], 'QR image differs from the pass URL')
  const [pass] = await Promise.all([page.waitForEvent('popup'), page.locator('.codeBox').click()])
  await checkPass(pass)
  await pass.close()
  await click(page, 'dialog', 'close')
  await click(page, 'nav', 'map')
  console.log('Maya · before and after journeys · QR image and linked itinerary match')
  return url
}

async function desktop(page) {
  await page.goto(base.href)
  await checkMap(page, false)
  await review(page, '29', '0')
  await text(page, '.actions', /express bus · 6 min.*Millbrae train · 1 min/s)
  await click(page, 'dock', 'checks')
  assert.equal(await page.locator('#dialog .row.pass').count(), 5)
  await text(page, '#trialResult', /0 stranded/)
  await page.locator('#try-1').press('ArrowLeft')
  await text(page, '#trialResult', /17 stranded/)
  await page.locator('#try-0').press('ArrowLeft')
  await text(page, '#trialResult', /29 stranded/)
  await click(page, 'dialog', 'optimum')
  await text(page, '#trialResult', /^0 stranded/)
  await click(page, 'dialog', 'local')
  await text(page, '#trialResult', /17 stranded/)
  await click(page, 'dialog', 'express')
  await text(page, '#trialResult', /^0 stranded/)
  await click(page, 'dialog', 'close')
  await click(page, 'dock', 'apply')
  await text(page, '#dock h2', /Plan applied/)
  await text(page, '#impact h1', /29 riders reconnected/)
  await checkExports(page)
  const url = await checkRider(page)
  for (const [kind, before, after] of [['fleet', '1,149', '0'], ['closure', '18,716', '66'], ['elevator', '17,678', '48']]) {
    await click(page, 'dock', 'edit')
    await click(page, 'dock', 'choose')
    await click(page, 'dialog', 'type-' + kind)
    await review(page, before, after)
    await click(page, 'dock', 'log')
    await text(page, '#dock h2', /Local simulation/)
    await click(page, 'nav', 'map')
    console.log(`${kind} · ${before} → ${after} stranded`)
  }
  await click(page, 'dock', 'edit')
  await page.locator('#station').selectOption('DALY')
  await review(page, '8,425', '43')
  await text(page, '.actions', /Shuttle to Colma/)
  await click(page, 'dock', 'log')
  await click(page, 'dock', 'preset-14')
  await review(page, '29', '0')
  await text(page, '.actions', /express bus · 9 min.*Millbrae train · 5 min/s)
  await click(page, 'dock', 'log')
  await text(page, '#dock h2', /Verified replay/)
  console.log('Daly City elevator reroute · second verified delay preset')
  return url
}

console.log('Anonymous smoke test', base.href)
const passURL = await run(false, desktop)
await run(true, async page => {
  await page.goto(passURL)
  await checkPass(page)
  await page.locator('#pass .openPass').click()
  await checkMap(page, true)
  await review(page, '29', '0')
  await click(page, 'dock', 'apply')
  await click(page, 'nav', 'riders')
  await text(page, '.lastLeg', /Destination reached/)
  await click(page, 'dock', 'pass')
  assert.equal(await page.locator('#passLink').getAttribute('href'), passURL)
  console.log('Fresh 320 px mobile pass · return to simulation · recovery and sharing')
})
assert.deepEqual(errors, [])
console.log('Smoke checks passed')
