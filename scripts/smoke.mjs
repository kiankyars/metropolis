// Run with node scripts/smoke.mjs after npx playwright install chromium.
// BASE_URL selects the deployment. CHROMIUM_PATH selects a local browser binary.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright'
import QRCode from 'qrcode'

const base = new URL(process.env.BASE_URL || 'https://metropolis-night-shift.vercel.app')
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
      isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? 'reduce' : 'no-preference', acceptDownloads: true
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

async function checkCity(page, mobile) {
  await text(page, '#impact h1', /riders in motion/)
  await text(page, '.cityCaption', /66,137 simulated journeys · 50 stations/)
  await text(page, '#dock [data-do="simulate"]', /Run simulation/)
  await page.waitForFunction(() => document.querySelector('#activeNow')?.textContent.includes(','))
  const [active, riding, walking, waiting] = await page.evaluate(() =>
    ['activeNow', 'onboard', 'street', 'platform'].map(id => Number(document.getElementById(id).textContent.replaceAll(',', '')))
  )
  assert(active > 1000 && riding && walking && waiting, 'Missing rush-hour activity')
  assert.equal(active, riding + walking + waiting)
  const seek = page.locator('#seek')
  const start = Number(await seek.inputValue())
  assert(start >= 1027 && start < 1080, 'Expected the 5:07 PM rush-hour start')
  if (mobile) {
    assert.equal(start, 1027, 'Reduced motion should start paused')
    await click(page, 'time', 'play')
  }
  const traffic = () => page.locator('.metro-motion').evaluate(canvas => {
    const sample = document.createElement('canvas')
    sample.width = 192
    sample.height = 108
    sample.getContext('2d').drawImage(canvas, 0, 0, 192, 108)
    return sample.toDataURL()
  })
  const frame = await traffic()
  await page.waitForFunction(t => Number(document.querySelector('#seek').value) > t + 0.5, start)
  await click(page, 'time', 'pause')
  const paused = await seek.inputValue()
  assert.notEqual(await traffic(), frame, 'Traffic layer did not animate')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await seek.inputValue(), paused, 'Time advanced while paused')

  const camera = /Market Street/
  await text(page, '#mode .shot', camera)
  await page.locator('.metro-stop[data-station="MONT"]').click()
  await text(page, '#stationMoment', /Upcoming departures/)
  await click(page, 'dock', 'unpick')
  await click(page, 'mode', 'nextCam')
  await text(page, '#mode .shot', /Bay Bridge/)
  await click(page, 'mode', 'cameras')
  assert.equal(await page.locator('#dialog [data-do^="cam-"]').count(), 7)
  await click(page, 'dialog', 'cam-5')
  await text(page, '#mode .shot', /Oakland/)
  await click(page, 'mode', 'prevCam')
  await text(page, '#mode .shot', /Transbay Tube/)
  await click(page, 'mapTools', 'fit')
  await text(page, '#mode .shot', /Bay Area/)
  await click(page, 'mapTools', 'home')
  await text(page, '#mode .shot', camera)
  console.log(`${mobile ? 'Mobile' : 'Desktop'} · ${active} active riders · animation, pause, station and cameras`)
}

async function checkNightShift(page, slow = false) {
  await click(page, 'dock', 'choose')
  await click(page, 'dialog', 'shift')
  await text(page, '#impact h1', /Maya’s last train home/)
  assert.equal(await page.locator('.storyLine button').count(), 8)
  await click(page, 'time', 'chapter-3')
  await text(page, '#impact h1', /29 riders miss the bus/)
  await click(page, 'time', 'chapter-5')
  await text(page, '#impact h1', slow ? /Hold the train for 5 minutes/ : /Hold the train for 1 minute/)
  await click(page, 'time', 'chapter-7')
  await text(page, '#impact h1', /29 → 0 stranded/)
  await text(page, '#clock', slow ? /2:07\s*AM/ : /2:03\s*AM/)
  await text(page, '#dock [data-do="finish"]', /Review plan/)
  await click(page, 'dock', 'finish')
  await text(page, '#dock h2', /Recovery plan/)
  assert.deepEqual(await page.locator('.comparison strong').allTextContents(), ['29', '0'])
  console.log('Night shift · chapter jumps, final arrival and dispatch review')
}

async function checkAutomaticRuns(page) {
  await click(page, 'dock', 'simulate')
  const first = await page.locator('#dock .linkName').textContent()
  const end = await page.locator('#seek').getAttribute('max')
  await page.locator('#seek').press('End')
  await page.waitForFunction(last => Number(document.querySelector('#seek').min) >= last-4, Number(end))
  await click(page, 'right', 'sequence')
  await click(page, 'nav', 'runList')
  assert.equal(await page.locator('#dialog [data-do^="revisit-"]').count(), 2)
  await click(page, 'dialog', 'revisit-1')
  assert.equal(await page.locator('#dock .linkName').textContent(), first)
  await click(page, 'nav', 'runProof')
  await text(page, '.savedRail h2', /96 tests across 48 rail links/)
  assert.equal(await page.locator('.taskEvent').count(), 10)
  await page.locator('.savedRail [data-do^="verifiedRun-"]').first().click()
  await click(page, 'nav', 'runProof')
  await text(page, '.savedRail > p', /This case was tested/)
  await click(page, 'dialog', 'close')
  await click(page, 'nav', 'endRun')
  await text(page, '#impact h1', /riders in motion/)
  await click(page, 'dock', 'selectTrack')
  await click(page, 'dock', 'browse')
  assert.equal(await page.locator('#railEdge option').count(), 48)
  await click(page, 'dialog', 'close')
  await click(page, 'dock', 'unpick')
  console.log('Auto · second incident, run log, saved Board checks, exact replay and 48 selectable tracks')
}

async function checkIncident(page, mobile) {
  await click(page, 'dock', 'simulate')
  await text(page, '#dock .linkName', /.+↔.+/)
  await text(page, '#dock .eventInfo', /\d+ min closure/)
  await text(page, '#holdCount', /\d+trains? (waiting|delayed)/)
  await click(page, 'dock', 'impactReport')
  await text(page, '.incidentReport > small:first-child', /[1-9][\d,]* riders affected/)
  assert.equal(await page.locator('.incidentReport tr.chosen').count(), 1)
  await click(page, 'dialog', 'close')

  // A fixed late run lets us compare the three strategies and follow a rider past midnight.
  await click(page, 'dock', 'tune')
  await page.locator('#railEdge').selectOption('MONT-POWL')
  await page.locator('#onset').fill('1431')
  await page.locator('#duration').fill('45')
  await page.locator('#fleet').fill('2')
  await text(page, '#exposure', /230 scheduled rider crossings · 8 trains/)
  await click(page, 'dialog', 'runBlock')
  await text(page, '#stock', /^2$/)
  for (const phase of ['before', 'rerouted', 'after']) {
    await click(page, 'dock', 'strategy-' + phase)
    assert.equal(await page.locator('#dock .strategy [aria-pressed="true"]').getAttribute('data-do'), 'strategy-' + phase)
    assert(await page.locator(`#dock .lossPlot polyline.current.${phase}`).count())
  }
  await click(page, 'dock', 'impactReport')
  await text(page, '.incidentReport', /2 buses · every 8 min · 15 riders/)
  await click(page, 'dialog', 'close')
  await click(page, 'dock', 'buses-more')
  await text(page, '#stock', /^4$/)
  await click(page, 'dock', 'impactReport')
  await text(page, '.incidentReport', /10 trains held · 346 riders affected/)
  await text(page, '.incidentReport', /4 buses · every 5 min · 15 riders/)
  const totals = await page.locator('.incidentReport tbody tr').evaluateAll(rows =>
    rows.map(row => Array.from(row.cells, cell => cell.textContent).slice(1)))
  assert.deepEqual(totals, [['276', '68', '122 hr'], ['258', '47', '106 hr'], ['258', '47', '102 hr']])

  await click(page, 'dialog', 'manifest')
  await page.locator('#destination').selectOption('POWL')
  assert.equal(await page.locator('#passengerList button').count(), 16)
  await text(page, '#passengerList [data-do="trip-19235"]', /Rider 19235\s+· Shuttle/)
  await click(page, 'dialog', 'trip-19235')
  const url = new URL(await page.locator('#passLink').getAttribute('href'))
  const config = { case: 'block', a: 'MONT', b: 'POWL', at: '1431', duration: '45', fleet: '4', transfer: '1' }
  assert.equal(url.origin, base.origin)
  assert.deepEqual(Object.fromEntries(url.searchParams), { ...config, pass: 'rider-19235' })
  await checkQR(page, url.href)
  const [pass] = await Promise.all([page.waitForEvent('popup'), page.locator('.codeBox').click()])
  await text(pass, '.mp-name', /Rider 19235’s journey Track closure/)
  await text(pass, '.mp-result', /36 min earlier/)
  await text(pass, '.mp-end', /12:01 AM\+1.*Powell Street/s)
  await text(pass, '.mp-previous summary', /12:37 AM/)
  assert(await pass.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const replay = new URL(await pass.locator('#pass .openPass').getAttribute('href'))
  assert.deepEqual(Object.fromEntries(replay.searchParams), config)
  await pass.close()

  await page.goto(replay.href)
  await text(page, '#dock .eventInfo', /45 min closure/)
  await text(page, '#stock', /^4$/)
  await click(page, 'dock', 'impactReport')
  await text(page, '.incidentReport', /10 trains held · 346 riders affected/)
  const pack = unzipSync(await download(page, 'incidentZip', '.zip'))
  assert.match(strFromU8(pack['incident.html']), /1,313 passenger minutes saved/)
  const riders = strFromU8(pack['rider-itineraries.csv']).trimEnd().split('\r\n').slice(1)
  assert.equal(riders.length, 346)
  const rider = riders.find(row => row.startsWith('"rider-19235",'))
  assert(rider.includes(url.href))
  assert(rider.includes('"00:37 +1","00:01 +1","36"'))
  assert.match(strFromU8(pack['driver-timetable.csv']), /"M-MONT-POWL-0-1436".*"00:01 \+1"/)
  const calls = strFromU8(unzipSync(pack['replay.gtfs.zip'])['stop_times.txt'])
  assert(calls.includes('M-MONT-POWL-0-1436,24:01:00,24:01:00,M-POWL,2,1,0'))
  console.log(`${mobile ? 'Mobile' : 'Desktop'} · random incident, 3 responses, bus fleet, midnight pass, replay and ZIP`)
}

async function checkPersonalPass(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(base.href)
  await page.waitForFunction(() => document.querySelector('#activeNow')?.textContent.includes(','))
  await click(page, 'impact', 'pick')
  await text(page, '#dock h2', /^Rider \d+$/)
  const name = await page.locator('#dock h2').textContent()
  const route = await page.locator('#dock .panelBody > p').first().textContent()
  const [origin] = route.split(' → ')
  await click(page, 'dock', 'disrupt')
  assert((await page.locator('#dock .personal .eyebrow').textContent()).startsWith(origin + ' closed'))
  await text(page, '#dock .switch .selected', /Without shuttles/)
  await text(page, '#dock', /No complete route/)
  await page.locator('#dock .foot [data-do="detour"]').click()
  await text(page, '#dock .switch .selected', /With shuttles/)
  const repaired = await page.locator('#dock .metroItin').textContent()
  const shuttle = repaired.match(/M-([A-Z0-9]+)-[A-Z0-9]+-\d+-\d+/)
  assert(shuttle, 'Expected a proposed shuttle from the closed origin')
  const [tripId, station] = shuttle
  await click(page, 'dock', 'disrupted')
  await text(page, '#dock', /No complete route/)
  assert.equal(await page.locator('#dock [data-do="personalPass"]').count(), 0)
  await page.locator('#dock .switch [data-do="detour"]').click()
  assert.equal(await page.locator('#dock .metroItin').textContent(), repaired)
  assert.equal(await page.locator('#dock h2').textContent(), name)
  await click(page, 'dock', 'personalPass')
  const url = new URL(await page.locator('#passLink').getAttribute('href'))
  assert.equal(url.origin, base.origin)
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    case: 'closure', station, transfer: '1', pass: 'rider-' + name.split(' ')[1]
  })
  assert.equal(await page.locator('.ticketRoute').textContent(), route)
  await checkQR(page, url.href)
  const [pass] = await Promise.all([page.waitForEvent('popup'), page.locator('#passLink').click()])
  await text(pass, '#pass .mp-result', /Reconnected/)
  assert.equal(await pass.locator('.mp-name').textContent(), name + '’s journey Station closure')
  assert.equal(await pass.locator('.mp-codes b').first().textContent(), station)
  const stationName = await page.locator(`.metro-stop[data-station="${station}"]`).getAttribute('aria-label')
  assert.equal(await pass.locator('.mp-names div').first().textContent(), stationName)
  assert.equal(await pass.locator('.mp-ref').first().textContent(), 'Shuttle ' + tripId)
  await pass.locator('.mp-previous summary').click()
  await text(pass, '.mp-previous', /Stranded.*no complete route/s)
  assert(await pass.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Rider pass overflows viewport')
  await pass.close()
  console.log(`${name} · ${station} closure, shuttle comparison and anonymous ticket match`)
}

async function checkSweep(page) {
  await page.goto(base.href)
  await click(page, 'dock', 'choose')
  await click(page, 'dialog', 'stress')
  await page.waitForFunction(() => document.querySelector('#sweepTotal')?.textContent === '50 / 50', undefined, {timeout:60000})
  assert.equal(await page.locator('.rankRow').count(), 50)
  await text(page, '.rankRow:first-child', /24th St . Mission18,716/)
  await click(page, 'dock', 'rank-after')
  await text(page, '.rankRow:first-child', /SFO Airport78/)
  const [csv] = await Promise.all([page.waitForEvent('download'),click(page, 'dock','stressCsv')])
  const rows=(await readFile(await csv.path(),'utf8')).trim().split(/\r?\n/)
  assert.equal(rows.length,51)
  assert(rows.some(row=>row.startsWith('"24TH",')&&row.includes('"18716","66","18650"')))
  assert(rows.some(row=>row.startsWith('"SFIA",')&&row.includes('"5688","78","5610"')))
  await click(page,'dock','inspect-SFIA')
  await text(page,'#dock h2',/Recovery plan/)
  assert.deepEqual(await page.locator('.comparison strong').allTextContents(), ['5,688','78'])
  console.log('50 independent closures · both rankings · CSV totals and SFO plan match')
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
  assert.deepEqual(Object.fromEntries(new URL(url).searchParams), { case: 'delay', delay: '12', transfer: '1', pass: '0' })
  await checkQR(page, url)
  const [pass] = await Promise.all([page.waitForEvent('popup'), page.locator('.codeBox').click()])
  await checkPass(pass)
  await pass.close()
  await click(page, 'dialog', 'close')
  await click(page, 'nav', 'map')
  console.log('Maya · before and after journeys · QR image and linked itinerary match')
  return url
}

async function checkQR(page, url) {
  assert.equal(await page.locator('.codeBox').getAttribute('href'), url)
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
}

async function checkOpening(page) {
  await page.goto(new URL('?show=1',base).href)
  await text(page, '#showClock', /12:00 PM/)
  await page.waitForSelector('[data-solar="day"]')
  await page.keyboard.press('Space')
  await page.waitForSelector('[data-solar="dusk"]')
  await page.waitForSelector('[data-solar="night"]')
  await text(page,'#impact h1',/29 stranded/)
  await text(page,'#clock',/1:31AM/)
  await click(page,'dock','suggest-bus')
  await page.waitForFunction(()=>document.querySelector('#transport [data-do="play"]') && document.querySelector('#clock').textContent==='1:47AM')
  await click(page,'dock','suggest-train')
  await page.waitForFunction(()=>document.querySelector('#transport [data-do="play"]') && document.querySelector('#clock').textContent==='2:03AM')
  await text(page,'#clock',/2:03AM/)
  await page.locator('.destination button').first().click()
  await text(page,'.ticketRoute',/Daly City/)
  await click(page,'dialog','close')
  await click(page,'nav','city')
  console.log('Bay Bridge · daylight to dusk to night · both transfers · individual Daly City pass')
}

async function checkConnection(page, slow = false) {
  if(slow) await page.goto(new URL('?demo=slow', base).href)
  else {
    await click(page, 'dock', 'choose')
    await click(page, 'dialog', 'connection')
  }
  await text(page, '#impact h1', /29 stranded/)
  assert.equal(await page.locator('.destination i').count(),29)
  await text(page, '#dock [data-do="suggest-bus"]', slow ? /9 min/ : /6 min/)
  assert(await page.locator('#right [data-do="export"]').isDisabled())
  await click(page,'dock','suggest-bus')
  await text(page, '#impact h1', /17 stranded/)
  assert.equal(await page.locator('.destination i.made').count(),12)
  await click(page,'dock','suggest-train')
  await text(page, '#impact h1', /0 stranded/)
  assert.equal(await page.locator('.destination i.made').count(),29)
  await text(page, '.finalStop', slow?/2:07 AM/:/2:03 AM/)
  await click(page,'dock','hold-train-less')
  await text(page, '#impact h1', /17 stranded/)
  await click(page,'dock','hold-train-more')
  await text(page, '#impact h1', /0 stranded/)
  assert(await page.locator('#right [data-do="export"]').isEnabled())
  await click(page,'dock','proof')
  await text(page,'.holdCharts figure:first-child figcaption',slow?/14 min/:/7 min/)
  await text(page,'.holdCharts figure:last-child figcaption',slow?/29 min/:/22 min/)
  await page.locator('.matrix canvas').first().press('ArrowDown')
  await text(page,'.holdCharts figure:first-child output',/17 stranded/)
  await click(page,'dialog','close')
  await click(page,'dock','issue')
  assert.equal(await page.locator('#passChoice option').count(),29)
  await page.locator('#passChoice').selectOption('8')
  await page.waitForFunction(()=>new URL(document.querySelector('#passLink').href).searchParams.get('pass').startsWith('rider-'))
  await checkQR(page,await page.locator('#passLink').getAttribute('href'))
  await page.locator('#passChoice').selectOption('0')
  await page.waitForFunction(()=>new URL(document.querySelector('#passLink').href).searchParams.get('pass')==='0')
  await checkQR(page,await page.locator('#passLink').getAttribute('href'))
  const [sheets]=await Promise.all([page.waitForEvent('popup'),page.locator('.printLink').click()])
  await text(sheets,'h1',/29 rider passes/)
  assert.equal(await sheets.locator('article svg').count(),29)
  await sheets.close()
  const files=unzipSync(await download(page,'zip','-dispatch.zip'))
  assert.equal(strFromU8(files['rider-passes.html']).split('<article').length-1,29)
  await click(page,'dock','hold-reset')
  await text(page, '#impact h1', /29 stranded/)
  await click(page,'nav','city')
  console.log('Millbrae · interactive holds, all 29 passes, schedule search and dispatch ZIP',slow?'slow':'standard')
}

async function desktop(page) {
  await page.goto(base.href)
  await checkCity(page, false)
  await checkConnection(page)
  await checkAutomaticRuns(page)
  await checkIncident(page, false)
  await checkOpening(page)
  await click(page, 'dock', 'choose')
  await click(page, 'dialog', 'type-delay')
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
  await click(page, 'nav', 'city')
  await checkNightShift(page, true)
  await checkPersonalPass(page)
  await checkSweep(page)
  return url
}

console.log('Anonymous smoke test', base.href)
const passURL = await run(false, desktop)
await run(true, async page => {
  await page.goto(base.href)
  await checkCity(page, true)
  await checkConnection(page)
  await checkIncident(page, true)
  await checkConnection(page,true)
  await page.goto(base.href)
  await page.waitForFunction(() => document.querySelector('#activeNow')?.textContent.includes(','))
  await checkNightShift(page)
  await checkPersonalPass(page)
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
