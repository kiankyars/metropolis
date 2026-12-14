import '@fontsource/ibm-plex-mono/latin-400.css'
import './style.css'
import './city.css'
import { startSweep } from './sweep.js'
import './desk.css'
import './live.css'
import { loadRailRecord, railProof } from './rail-evidence.js'
import { controls } from './operations.js'
import { incidentStats, drawIncident, railLinks } from './incident.js'
import { disrupt } from './disruption.js'
import { createRiderIndex } from './crowd.js'
import { showSearch } from './frontier-view.js'
import { passengers, personForPass } from './crowd-pass.js'
import { connectionState, drawConnection } from './connection.js'
import { nightShift } from './night.js'
import { cameras } from './cameras.js'
import {
  createElement,
  Map as MapIcon,
  Users,
  ClipboardList,
  Clock3,
  TrainFront,
  BusFront,
  PersonStanding,
  CircleHelp,
  Plus,
  Minus,
  Check,
  TriangleAlert,
  Play,
  Pause,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  QrCode,
  Copy,
  X,
  RotateCcw,
  Download,
  ShieldCheck,
  MapPin,
  Footprints,
  Ban,
  Settings2,
  Accessibility,
  History,
  Globe,
  Orbit,
  Focus,
  FileArchive,
  Route,
  CircleCheck,
  ListChecks,
  FileDown,
  SquareTerminal,
  Scan,
  Layers,
  Radar,
  CircleUserRound,
  Building2,
  ChevronLeft,
  Video,
  Sunset,
  Clapperboard,
} from 'lucide'
import { linkFor, readLink } from './links.js'
import QRCode from 'qrcode'
import { simulate } from './engine.js'
import { tryDepartureTimes } from './trial.js'
import { loadReceipts, loadTraces } from './receipts.js'
import { exportPack } from './pack.js'
import { exportFeed } from './export.js'

const $ = (id) => document.getElementById(id)
const put = (id, html) => ($(id).innerHTML = html)
const svg = (icon, size = 17) => {
  const el = createElement(icon)
  for (const [k, v] of Object.entries({
    width: size,
    height: size,
    'stroke-width': 1.85,
    'aria-hidden': true,
  }))
    el.setAttribute(k, v)
  return el.outerHTML
}
const btn = (action, content, cls = '', title = '', attrs = '') =>
  `<button type="button" data-do="${action}" class="${cls}" ${title ? `aria-label="${title}" title="${title}"` : ''} ${attrs}>${content}</button>`
const iconBtn = (id, icon, label, cls = '') => btn(id, svg(icon, 18), 'iconBtn ' + cls, label)
const row = (icon, title, detail, cls = '') =>
  `<div class="row ${cls}"><div class="symbol">${svg(icon, 18)}</div><div><strong>${title}</strong><small>${detail}</small></div></div>`
const nice = (n) => n.toLocaleString('en-US')
const pad = (n) => String(Math.floor(n)).padStart(2, '0')
const time = (m, short = false) =>
  `${Math.floor(m / 60) % 12 || 12}:${pad(m % 60)}${short ? '' : Math.floor(m / 60) % 24 < 12 ? ' AM' : ' PM'}`
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
const defaultCase = { type: 'delay', station: '24TH', delay: 12, transfer: 1, cut: 20, seed: 42 }
const cases = {
  delay: ['Last train delay', TrainFront, 'The last bus leaves before the train arrives.'],
  closure: ['Station closure', Ban, 'Trains pass through without stopping.'],
  elevator: ['Elevator outage', Accessibility, 'Route riders to a step-free entrance.'],
  fleet: ['Bus shortage', BusFront, 'Cut trips on the 24th Street bus route.'],
}
let traces = []
let railRecord = null
let scenario = { ...defaultCase },
  network,
  map,
  plan,
  receipts = [],
  evidence,
  page = 'map',
  phase = 'before',
  stage = 0,
  riderIndex = 0
let minute = 1512,
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches,
  speed = 30,
  start,
  end
let last = 0,
  timer,
  wasPlaying,
  busy = false,
  compact = false
const station = (id) => network.stations.find((s) => s.id === id)?.name ?? id
const stop = (id) =>
  ({
    '24TH': '24th St / Mission',
    '16TH': '16th St / Mission',
    MONT: 'Montgomery St',
    SFIA: 'SFO Airport',
    OAKL: 'Oakland Airport',
  })[id] || station(id)
const rider = () => plan.riders[riderIndex]
const delay = () => scenario.type === 'delay'
const isAfter = () => phase === 'after'
const checksPass = () => plan.checks.every((c) => c.ok)
const recovered = () => plan.before.stranded - plan.after.stranded
const primary = (label, action = 'review', icon = ArrowRight, disabled = false) =>
  btn(action, label + svg(icon, 18), 'primary', '', disabled ? 'disabled' : '')
const share = (label = 'Rider pass') =>
  btn('pass', svg(QrCode, 16) + label + svg(ChevronRight, 15), 'listLink')
const pl = () =>
  playing
    ? iconBtn('pause', Pause, 'Pause playback', 'transport')
    : iconBtn('play', Play, 'Play simulation', 'transport')

let sweep = null,
  resumeScan = false
let person = null,
  selectedStop = null,
  closureExperiment = false,
  autoView = true,
  seePeople = true,
  freeCam = false
let showTime = 0,
  chapter = -1,
  lastStats = -1,
  shotElapsed = 0
const exploring = () => page === 'city' || page === 'shift' || page === 'opening'

let elapsed = 0
let openingCase
function openShow(slow = false) {
  endCity()
  openingCase = slow ? { ...defaultCase, delay: 14, transfer: 2 } : defaultCase
  scenario = { ...openingCase }
  run()
  page = 'opening'
  playing = false
  seePeople = true
  map.showPeople(true)
  map.setPlan(plan, scenario, 'before')
  map.showCity(1, true)
  map.drift(true)
  cityHud()
  $('app').classList.add('opening')
  put('mapTools', '')
  put('mode', '')
  put('time', '')
  put('impact', `<div class="showTitle"><img src="/mark.svg" width="27" height="27" alt="">Metropolis</div>`)
  put(
    'dock',
    `<div class="showInfo"><div class="showLocation">San Francisco</div><span id="showClock"></span>
    <div id="showRiders">66,137 simulated journeys · 50 stations</div></div>
    <div class="showControls"><div id="showTransport"></div>${btn('cut', 'Skip to last train' + svg(ChevronRight, 16), 'skipShow')}</div>`,
  )
  elapsed = 0
  openingPlay(false)
  openingTick(0)
}
function openingPlay(roll) {
  playing = roll
  $('app').classList.toggle('rolling', roll)
  put(
    'showTransport',
    btn(
      'roll',
      svg(roll ? Pause : Play, 16) + (roll ? 'Pause' : elapsed ? 'Resume' : 'Play sunset'),
      'rollButton',
    ),
  )
}
function openingTick(dt) {
  elapsed += dt
  if (elapsed >= 12) {
    startConnection(openingCase)
    return
  }
  // Keep the short November twilight visible for the middle of the shot.
  const beats = [
    [0, 720],
    [3.5, 966],
    [6, 1027],
    [9, 1077],
    [12, 1150],
  ]
  const index = beats.findIndex(([t]) => t > elapsed)
  const [t0, m0] = beats[index - 1],
    [t1, m1] = beats[index]
  minute = m0 + ((m1 - m0) * (elapsed - t0)) / (t1 - t0)
  map.setTime(minute)
  $('showClock').innerHTML = `${time(minute, true)} <em>PM</em>`
  $('dock').style.setProperty('--position', (100 * elapsed) / 12 + '%')
  if (live) return
  const stats = map.crowdStats()
  if (elapsed && stats?.active) $('showRiders').textContent = nice(stats.active) + ' riders in motion'
}
function endOpening() {
  if (page !== 'opening') return
  $('app').classList.remove('opening', 'rolling')
  $('dock').style.removeProperty('--position')
}
const canAnimate = !matchMedia('(prefers-reduced-motion: reduce)').matches
function stopSweep() {
  if (!sweep) return
  sweep.end()
  sweep = null
  playing = resumeScan
  map.reset()
  page = 'map'
}
function stressTest() {
  stopSweep()
  endCity()
  resumeScan = playing
  playing = false
  page = 'scan'
  masthead()
  cityHud()
  $('app').classList.add('sweeping')
  sweep = startSweep({
    network,
    map,
    $,
    btn,
    iconBtn,
    svg,
    put,
    nice,
    esc,
    stop,
    transfer: scenario.transfer,
  })
}
function inspectClosure(id) {
  if (!sweep?.has(id)) return
  configure({ type: 'closure', station: id, transfer: scenario.transfer })
  stage = 1
  phase = 'after'
  minute = 1027
  speed = 90
  refresh()
}
let trial = null,
  manifest = []
function leaveTrial() {
  if (!trial) return
  trial = null
  manifest = []
  $('app').classList.remove('connecting')
  map.focusRider(null)
  map.reset()
  stage = 0
  phase = 'before'
  page = 'map'
  minute = 1512
  speed = 30
  playing = canAnimate
}
function startConnection(config = defaultCase) {
  endCity()
  scenario = { ...defaultCase, ...config }
  run()
  page = 'connection'
  manifest = passengers(network, plan)
  phase = 'after'
  seePeople = true
  map.showPeople(true)
  cityHud()
  $('app').classList.add('connecting')
  put('mode', '')
  put('mapTools', '')
  testHolds(0, 0)
}
function testHolds(bus, train) {
  const previous = trial
  trial = connectionState(plan, clamp(bus, 0, 60), clamp(train, 0, 60))
  const { inbound, preview, place, at, from } = trial
  const advance = previous && place > previous.place && canAnimate
  start = inbound.depart
  end = at
  minute = advance ? from : at
  speed = 180
  playing = !!advance
  masthead()
  drawConnection(trial, evidence, { manifest, put, btn, time, stop, svg, iconBtn, primary })
  map.setPlan(preview, scenario, 'after')
  timeline()
  const views = [
    { angle: -0.38, pitch: 1.29, span: 2.65 },
    { angle: -0.54, pitch: 1.27, span: 4.7 },
    { angle: 0.69, pitch: 1.22, span: 6.1 },
  ]
  map.focusRider(preview.riders[0].id, views[place])
}
let live = null,
  ops,
  selecting = false,
  neutral = false
const runLog = []
function clearRun() {
  live = null
  selecting = false
  neutral = false
  map.selectLinks(false)
  $('app').classList.remove('running', 'selecting')
}
function resumeCity(select = false) {
  const at = clamp(minute, 450, 1590)
  const cam = map.currentCamera()
  clearRun()
  if (page !== 'city') cityView()
  neutral = true
  autoView = false
  person = selectedStop = null
  closureExperiment = false
  speed = 90
  minute = at
  if (select) {
    selecting = true
    map.selectLinks(true)
    $('app').classList.add('selecting')
    map.showCity(6)
  } else if (cam >= 0 && !freeCam) map.showCity(cam)
  map.drift(false)
  refresh()
}
function startEvent(config, sequence = false, revise = false) {
  const next = disrupt(network, { ...config, fleet: config.fleet ?? 6 })
  const stats = incidentStats(network, next)
  if (page !== 'city') cityView()
  clearRun()
  live = { plan: next, stats, phase: 'after', sequence }
  person = selectedStop = null
  closureExperiment = autoView = false
  freeCam = true
  map.drift(false)
  if (!revise) {
    seePeople = true
    map.showPeople(true)
    minute = config.at
    speed = 180
    playing = true
    map.focusLink(config.a, config.b)
    runLog.unshift({ scenario: next.scenario, stats: stats.before.late })
    if (runLog.length > 50) runLog.pop()
  } else {
    runLog[0] = { scenario: next.scenario, stats: stats.before.late }
  }
  $('app').classList.add('running')
  refresh()
}
function randomRun(autoplay = false) {
  const choice = minute < 1591 ? drawIncident(network, minute) : null
  if (!choice) {
    if (autoplay) {
      play(false)
      live.sequence = false
      masthead()
      notify('End of rail service. Use New run for the morning timetable.')
    } else {
      const morning = drawIncident(network, 480)
      if (morning) startEvent({ ...morning, fleet: live?.plan.scenario.fleet ?? 6 }, true)
      notify('Rail service ended. Starting at 8 AM.')
    }
    return
  }
  const rate = speed
  startEvent({ ...choice, fleet: live?.plan.scenario.fleet ?? 6 }, true)
  if (autoplay) {
    speed = rate
    timeline()
  }
}
function runHeader() {
  put(
    'nav',
    btn('endRun', svg(Building2) + '<span>City</span>', '', 'City') +
      btn('manifest', svg(Users) + '<span>Riders</span>', '', 'Rider itineraries') +
      btn('runList', svg(ClipboardList) + '<span>Run log</span>', '', 'Run log') +
      btn('runProof', svg(CircleCheck) + '<span>Checks</span>', '', 'Timetable checks'),
  )
  put(
    'right',
    btn(
      'sequence',
      svg(live.sequence ? Pause : Play, 14) + '<span>Auto ' + (live.sequence ? 'on' : 'off') + '</span>',
      live.sequence ? 'sequence activeTour' : 'sequence',
      'Run another incident after recovery',
      `aria-pressed="${live.sequence}"`,
    ) +
      iconBtn('help', CircleHelp, 'How Metropolis works') +
      btn('impactReport', svg(Download, 16) + '<span>Export</span>', 'secondary', 'Review and export'),
  )
}
function showRunChecks() {
  const local = live
    ? `<div class="runChecks"><p>${ops.title(live.plan.scenario)} · ${time(live.plan.scenario.at)} · Local run</p>${checks(live.plan.checks)}
    <p>Buses have estimated travel times and no passenger limit.</p>${btn('impactReport', 'View outcomes', 'textButton')}</div>`
    : ''
  dialog(
    'Timetable checks',
    local + railProof(railRecord, live?.plan.scenario, { checks, esc, btn, time, nice, ops }),
  )
}
async function incidentZip() {
  const current = live.plan
  if (!current.checks.every((c) => c.ok) || busy) return
  busy = true
  try {
    const { exportIncident } = await import('./incident-pack.js')
    const bytes = await exportIncident(network, current, location.origin)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
    const { a, b, at } = current.scenario
    link.download = `Metropolis-${a}-${b}-${at}.zip`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  } catch (e) {
    console.error(e)
    dialog('Download failed', '<p>Please try again.</p>' + btn('impactReport', 'Back to outcomes', 'back'))
  } finally {
    busy = false
  }
}
function cityView(initial = false, cam = 0) {
  clearRun()
  neutral = true
  endOpening()
  leaveTrial()
  stopSweep()
  person = selectedStop = null
  closureExperiment = false
  page = 'city'
  freeCam = false
  autoView = canAnimate
  if (initial || minute > 1470 || delay()) minute = 1027
  speed = 90
  playing = canAnimate
  map.showCity(cam, initial)
  shotElapsed = 0
  refresh()
}
function endCity() {
  clearRun()
  endOpening()
  leaveTrial()
  stopSweep()
  if (!exploring()) return
  if (compact) action('clean')
  map.zone()
  selectedStop = person = null
  page = 'map'
  if (delay()) {
    speed = 30
    minute = 1512
  } else speed = 600
}
function shiftStart(slow = false) {
  clearRun()
  leaveTrial()
  if (compact) action('clean')
  stopSweep()
  person = selectedStop = null
  closureExperiment = false
  scenario = slow ? { ...defaultCase, delay: 14, transfer: 2 } : { ...defaultCase }
  run()
  chapters = nightShift(plan, evidence, time)
  seePeople = true
  map.showPeople(true)
  page = 'shift'
  stage = 0
  phase = 'before'
  showTime = 0
  chapter = -1
  playing = true
  speed = 60
  map.showCity(0)
  map.drift(false)
  refresh()
  shiftTick(0)
}
function changeCam(index, instant = false) {
  person = selectedStop = null
  closureExperiment = false
  freeCam = false
  shotElapsed = 0
  const i = (index + cameras.length) % cameras.length
  map.showCity(i, instant)
  map.drift(autoView && canAnimate)
  cameraBar()
  cityPanel()
}
function cameraBar() {
  if (live) return
  const n = map.currentCamera()
  put(
    'mode',
    `<div class="cameraBar">
   ${iconBtn('prevCam', ChevronLeft, 'Previous camera')}
   ${btn('cameras', svg(Video, 15) + `<span>${freeCam ? 'Free camera' : cameras[n].name}</span>` + svg(ChevronDown, 14), 'shot')}
   ${iconBtn('nextCam', ChevronRight, 'Next camera')}
   ${btn('autoCam', svg(Orbit, 16) + 'Tour', autoView ? 'activeTour' : '', 'Toggle camera tour', `aria-pressed="${autoView}"`)}
   </div>`,
  )
}
function cityPanel() {
  if (live) return
  const pa = person
  const id = selectedStop
  const panel = pa || id
  $('app').classList.toggle('tracking', !!pa)
  $('dock').classList.toggle('details', !!panel)
  if (!panel) {
    put('dock', selecting ? ops.selecting() : ops.entry())
    return
  }
  const title = pa ? esc(pa.name) : esc(stop(id))
  const legs = pa?.[phase]
  const through = closureExperiment && pa
  const incident = through
    ? `<div class="personal">
    <div class="eyebrow">${esc(stop(scenario.station))} closed · Day total</div>
    ${comparison()}
    <div class="switch">${btn('disrupted', 'Without shuttles', isAfter() ? '' : 'selected')}${btn('detour', 'With shuttles', isAfter() ? 'selected' : '')}</div>
    </div>`
    : ''
  const option = through
    ? isAfter()
      ? primary('Inspect dispatch plan', 'map')
      : primary('Reroute with shuttles', 'detour', Route)
    : primary('Close origin station', 'disrupt', Ban)
  const info = pa
    ? `<p>${esc(stop(pa.from))} → ${esc(stop(pa.to))}</p>
   ${incident}<div id="riderMoment"></div><div class="metroItin">
    ${legs.map((l) => row(l.mode === 'bus' ? BusFront : TrainFront, esc(stop(l.from)) + ' → ' + esc(stop(l.to)), time(l.depart) + ' – ' + time(l.arrive) + ' · ' + esc(l.tripId))).join('')}
    </div>
`
    : `<div id="stationMoment"></div>`
  put(
    'dock',
    `<div class="panel"><div class="panelBody">
    <div class="bar"><div class="eyebrow">${pa ? 'Tracking a rider' : 'Station activity'}</div>${iconBtn('unpick', X, 'Return to city')}</div>
    <div class="pickedHead"><h2>${title}</h2>${pa && (!through || isAfter()) ? btn('personalPass', svg(QrCode, 15) + 'Rider pass', 'tinyPass', 'Open rider pass') : ''}</div>${info}</div>
    <div class="foot">${pa ? option : railLinks(network, minute, 45).some((l) => l.a === id || l.b === id) ? primary('Suspend rail service', 'segment-' + id, TrainFront) : primary('Simulate closure', 'station-closure-' + id, Ban)}
    ${id && railLinks(network, minute, 45).some((l) => l.a === id || l.b === id) ? btn('station-closure-' + id, 'Close the station', 'textButton') : ''}
    ${id ? btn('station-elevator-' + id, svg(Accessibility, 15) + 'Simulate elevator outage', 'textButton') : ''}</div></div>`,
  )
  lastStats = -1
  cityStats(performance.now())
}
function cityStats(t) {
  if (t - lastStats < 175 && lastStats !== -1) return
  lastStats = t
  const stats = map.crowdStats()
  if (stats && $('activeNow')) {
    $('strandedKey').hidden = !stats.stranded
    $('currentLabel').textContent = stats.stranded ? 'active riders' : 'riders in motion'
    $('strandedNow').textContent = nice(stats.stranded)
    for (const [k, id] of Object.entries({
      active: 'activeNow',
      riding: 'onboard',
      waiting: 'platform',
      walking: 'street',
    })) {
      if ($(id) && Number.isFinite(stats[k])) $(id).textContent = nice(stats[k])
    }
  }
  if (person && $('riderMoment')) {
    const legs = person[phase]
    const leg = legs.find((l) => l.depart <= minute && l.arrive > minute)
    const message = leg
      ? `On ${leg.line === 'shuttle' ? 'a shuttle' : leg.mode + ' ' + leg.tripId} · ${Math.ceil(leg.arrive - minute)} min to ${stop(leg.to)}`
      : minute < person.ready
        ? 'Walking to the station'
        : !person[phase + 'Served']
          ? 'No complete route'
          : minute >= legs.at(-1)?.arrive
            ? 'Arrived at destination'
            : 'Waiting for departure'
    $('riderMoment').classList.toggle('noRoute', !person[phase + 'Served'])
    $('riderMoment').textContent = message
  }
  if (selectedStop && $('stationMoment')) {
    const stats = map.stationStats(selectedStop, minute)
    if (!stats) return
    put(
      'stationMoment',
      `<div class="comparison"><div>Waiting now<strong>${nice(stats.waiting)}</strong></div><div>Board in 10 min<strong>${nice(stats.boarding)}</strong></div></div>
     <div class="eyebrow load">Upcoming departures</div>
     ${stats.departures.map((l) => row(l.mode === 'bus' ? BusFront : TrainFront, esc(stop(l.to)), time(l.time) + ' · ' + nice(l.count) + ' board here')).join('') || '<p>No more departures today</p>'}`,
    )
  }
}
function cityHud() {
  $('impact').setAttribute('aria-live', page === 'city' ? 'off' : 'polite')
  $('app').classList.toggle('urban', exploring())
  $('app').classList.remove('tracking')
  $('app').classList.toggle('story', page === 'shift')
  $('dock').classList.remove('details', 'log')
  if (!exploring()) return
  put(
    'impact',
    `<div class="eyebrow city">${svg(MapPin, 14)} San Francisco Bay Area</div>
    <h1><span id="activeNow">—</span> <em id="currentLabel">riders in motion</em></h1>
    <div class="crowdKey">
      <span><i></i><b id="onboard">—</b> On board</span><span><i></i><b id="street">—</b> Walking</span><span><i></i><b id="platform">—</b> Waiting</span><span id="strandedKey" hidden><i></i><b id="strandedNow">—</b> Stranded</span>
    </div>
    <div class="cityCaption">66,137 simulated journeys · 50 stations</div>
    ${btn('pick', svg(CircleUserRound, 15) + 'Follow a rider' + svg(ChevronRight, 14), 'follow pickPerson')}`,
  )
  put(
    'mapTools',
    `<div class="group">${iconBtn('plus', Plus, 'Zoom in')}${iconBtn('minus', Minus, 'Zoom out')}</div>
  <div class="group">${iconBtn('home', Focus, 'Reset camera')}${iconBtn('fit', Globe, 'Show all 50 stations')}
  ${iconBtn('people', Users, 'Toggle individual riders', seePeople ? 'activeTour' : '')}${iconBtn('clean', Scan, 'Toggle cinema view (C)')}</div>`,
  )
  put('dock', '')
  put('mode', '')
  if (page === 'city') {
    if (live) {
      live.previous = null
      ops.scene(live)
      return
    }
    cameraBar()
    cityPanel()
  }
  lastStats = -1
}
function pickRider(r) {
  if (live) return showPass(r, r.id, false, live.plan.scenario)
  if (selecting) return
  if (page === 'shift' || page === 'opening' || trial) return
  if (compact) action('clean')
  if (!exploring()) {
    page = 'city'
    framing()
    map.showCity(0, true)
    refresh()
  }
  selectedStop = null
  person = r
  closureExperiment = !neutral && scenario.type === 'closure' && scenario.station === r.from
  autoView = false
  freeCam = true
  speed = 60
  map.followPerson(r)
  cameraBar()
  timeline()
  cityPanel()
}
function reroutePerson(repair) {
  if (!person) return
  const id = person.id
  neutral = false
  if (!closureExperiment) {
    scenario = { ...defaultCase, transfer: scenario.transfer, type: 'closure', station: person.from }
    run()
    page = 'city'
    closureExperiment = true
  }
  phase = repair ? 'after' : 'before'
  stage = repair ? 1 : 0
  map.setPlan(plan, scenario, phase)
  person = map.getPerson(id)
  playing = repair
  minute = clamp(repair ? (person.after[0]?.depart ?? person.ready) - 0.5 : person.ready, 450, 1589.99)
  speed = 90
  refresh()
  map.followPerson(person)
}
function choosePerson() {
  const next = map.pickNearby()
  if (!next) {
    notify(
      seePeople
        ? 'No riders here right now. Try a different time or camera.'
        : 'Turn on riders to follow a journey.',
    )
    return
  }
  pickRider(next)
}
function pickStation(id) {
  if (live || selecting) return ops.options(minute, {}, id)
  if (page === 'scan') {
    inspectClosure(id)
    return
  }
  if (compact) action('clean')
  if (page === 'shift' || page === 'opening' || trial) return
  if (page !== 'city') {
    showStation(id)
    return
  }
  selectedStop = id
  person = null
  closureExperiment = false
  autoView = false
  freeCam = true
  map.focusStation(id)
  cameraBar()
  cityPanel()
}
let chapters = []
function shiftTick(ds) {
  showTime = clamp(showTime + ds, 0, 42)
  let i = chapters.findLastIndex((c) => c[0] <= showTime)
  const [at, a, b, scene, tag, title, caption] = chapters[i]
  const progress = (showTime - at) / ((chapters[i + 1]?.[0] || 43) - at)
  const movement = i === 3 ? Math.min(1, progress * 1.7) : i === 6 ? Math.min(1, progress * 1.18) : progress
  minute = a + (b - a) * movement
  map.setTime(minute)
  if (chapter !== i) {
    const old = chapter
    chapter = i
    phase = scene >= 4 ? 'after' : 'before'
    stage = scene >= 4 ? 1 : 0
    map.setPlan(plan, scenario, phase)
    map.drift(false)
    if (i === 0) {
      map.showCity(0, old === -1)
      map.drift(true)
    } else if (i === 1) {
      map.fly({ x: 1.68, z: -3.99, angle: 2.2, pitch: 1.352, span: 2.84 }, 2.35)
    } else if (i === 2) {
      map.fly({ x: 0.08, z: -1.32, angle: 0.53, pitch: 1.25, span: 3.78 }, 2.25)
    } else if (i === 3 || i === 4) {
      map.fly(
        { x: 0.19, z: 0.1, angle: i === 3 ? 0.2 : -0.56, pitch: 1.29, span: i === 3 ? 2.32 : 1.82 },
        2.15,
      )
    } else if (i === 5) {
      map.fly({ x: -1.7, z: 2.36, angle: 0.96, pitch: 1.02, span: 5.25 }, 2.8)
    } else if (i === 6) {
      map.fly({ x: -2.6, z: 9.7, angle: 1.91, pitch: 1.19, span: 8.64 }, 2.9)
    } else if (i === 7) {
      playing = false
      map.showCity(1)
      map.drift(false)
    }
    if (i > 0 && i < 7) map.storyActor(0, i !== 3)
    put(
      'impact',
      `<div class="eyebrow city">${svg(Clapperboard, 14)} Night shift · ${esc(tag)}</div><h1>${title}</h1><p>${caption}</p>`,
    )
    put(
      'mode',
      i > 0 && i < 7
        ? `<div class="connections">
    ${plan.riders[0].after.map((leg, k) => `<div class="${k > 0 && (i === 2 || i === 3 || (k === 2 && i === 4)) ? 'blocked' : (i >= 4 && k === 1) || (i >= 5 && k === 2) ? 'held' : ''}">${svg(k === 1 ? BusFront : TrainFront, 16)}<span>${k === 0 ? 'Montgomery' : k === 1 ? '24th St' : 'Daly City'}<b>${time(k === 0 ? leg.depart : leg.depart - (i < k + 3 ? plan.holds[k - 1].minutes : 0), true)}${k > 0 && i >= k + 3 ? ' · +' + plan.holds[k - 1].minutes + 'm' : ''}</b></span></div>`).join('')}
    </div>`
        : '',
    )
    put(
      'dock',
      `<div class="shiftButtons">${i === 7 ? btn('pass', svg(QrCode, 16) + 'Maya’s rider pass', 'secondary') : ''}${btn('finish', i === 7 ? 'Review plan' : 'Skip to plan', 'secondary')}${iconBtn('city', X, 'Exit night shift')}</div>`,
    )
    put(
      'time',
      `<div id="transport">${pl()}</div><div class="clock"><strong id="clock"></strong><small>Pacific time</small></div>
    <div class="storyLine">${chapters.map(([when], j) => btn('chapter-' + j, `<i></i>`, j === i ? 'now' : j < i ? 'past' : '', 'Scene ' + (j + 1) + ' · ' + chapters[j][5])).join('')}</div>
    <span id="elapsed"></span>${iconBtn('replay', RotateCcw, 'Replay from start', 'rewind')}`,
    )
  }
  $('clock').innerHTML = `${time(minute, true)}<em>${minute % 1440 < 720 ? 'AM' : 'PM'}</em>`
  document.querySelectorAll('.connections>div').forEach((el, k) => {
    const leg = plan.riders[0].after[k]
    el.classList.toggle('active', minute >= leg.depart && minute < leg.arrive)
  })
  $('elapsed').textContent = '0:' + pad(showTime) + ' / 0:42'
  $('time').style.setProperty('--done', 100 * progress + '%')
}

function notify(message) {
  $('notice').textContent = message
  $('notice').classList.add('show')
  clearTimeout(timer)
  timer = setTimeout(() => $('notice').classList.remove('show'), 3500)
}
function run() {
  evidence = receipts.find(
    (r) =>
      delay() &&
      r.scenario.delay === scenario.delay &&
      r.scenario.transfer === scenario.transfer &&
      scenario.station === '24TH',
  )
  plan = simulate(network, scenario, evidence?.report.holds)
  stage = 0
  riderIndex = 0
  phase = 'before'
  page = 'map'
}
function configure(patch = {}, reframe = true) {
  endCity()
  scenario = { ...defaultCase, ...patch }
  run()
  map.focusRider(null)
  if (reframe) {
    if (['closure', 'elevator'].includes(scenario.type)) map.focusStation(scenario.station)
    else map.reset()
  }
  speed = delay() ? 30 : 600
  minute = delay() ? 1512 : 990
  refresh()
}
function framing() {
  const r = rider()
  if (live) {
    start = Math.max(450, live.plan.scenario.at - 3)
    end = live.stats.end + 2
  } else if (exploring()) {
    start = 450
    end = 1590
  } else if (page === 'riders' && r) {
    start = Math.min(r.ready, r.before[0]?.depart ?? r.ready, r.after[0]?.depart ?? r.ready) - 1
    end = Math.max(r.before.at(-1)?.arrive || 0, r.after.at(-1)?.arrive || 0, start + 12) + 3
  } else {
    start = delay() ? 1505 : 450
    end = delay()
      ? Math.max(1570, 1565 + plan.holds[1].minutes)
      : Math.max(1595, ...plan[phase].trips.map((t) => t.arrivals.at(-1)))
  }
  minute = clamp(minute, start, end)
}
function masthead() {
  if (live) return runHeader()
  if (page === 'city' && neutral) {
    put(
      'nav',
      btn('city', svg(Building2) + '<span>City</span>', 'selected', 'City') +
        btn('browse', svg(TrainFront) + '<span>Dispatch</span>', '', 'Configure a disruption') +
        btn('pick', svg(Users) + '<span>Riders</span>', '', 'Follow a rider') +
        btn('runList', svg(ClipboardList) + '<span>Run log</span>', '', 'Run log'),
    )
    put(
      'right',
      iconBtn('help', CircleHelp, 'How Metropolis works') +
        btn('runProof', svg(CircleCheck, 16) + '<span>Checks</span>', 'secondary', 'Timetable checks'),
    )
    return
  }
  put(
    'nav',
    [
      ['city', Building2, 'City'],
      ['map', MapIcon, 'Dispatch'],
      ['riders', Users, 'Riders'],
      ['log', ClipboardList, 'Log'],
    ]
      .map(([id, icon, label]) =>
        btn(
          id,
          svg(icon) + `<span>${label}</span>`,
          page === id || (page === 'shift' && id === 'city') || ((trial || page === 'scan') && id === 'map')
            ? 'selected'
            : '',
          label,
          `aria-pressed="${page === id}"`,
        ),
      )
      .join(''),
  )
  put(
    'right',
    `<span class="sim">Bay Area simulation</span>${iconBtn('help', CircleHelp, 'How Metropolis works')}${btn('export', svg(Download, 16) + '<span>Export</span>', 'secondary', trial && !trial.verified ? 'Use the proposed holds to export' : 'Export recovery plan', trial && !trial.verified ? 'disabled' : '')}`,
  )
}
function impact() {
  const { stranded, total } = plan[phase]
  const good = !stranded
  const count = isAfter() && recovered() > 0 ? recovered() : good ? total : stranded
  const result = isAfter() && recovered() > 0 ? 'reconnected' : good ? 'connected' : 'stranded'
  const message = delay()
    ? isAfter()
      ? '24th St → Daly City → Millbrae'
      : '24th St / Mission · Last bus to Daly City'
    : scenario.type === 'fleet'
      ? `${nice(plan[phase].busCount)} bus trips · ${nice(total)} modeled riders`
      : `${stop(scenario.station)} · ${nice(total)} modeled riders`
  const follow =
    page === 'map' && rider()
      ? btn('riders', svg(CircleUserRound, 16) + 'Follow ' + rider().name + svg(ChevronRight, 14), 'follow')
      : ''
  put(
    'impact',
    `<div class="eyebrow city">${svg(MapPin, 14)} San Francisco Bay Area</div>
   <h1 class="${good || (isAfter() && recovered() > 0) ? 'good' : 'bad'}"><span>${nice(count)}</span> ${count === 1 ? 'rider' : 'riders'} ${result}</h1>
   <div class="location">${esc(message)}</div>${follow}`,
  )
}
function range(key, caption, icon, unit, min, max, step = 1) {
  return `<label class="range" for="${key}"><span>${svg(icon, 16)}${caption}</span><output id="${key}-val">${scenario[key]}${unit}</output></label>
   <input id="${key}" type="range" min="${min}" max="${max}" value="${scenario[key]}" step="${step}" data-unit="${unit}" style="--p:${((scenario[key] - min) * 100) / (max - min)}%">`
}
function incident() {
  const { type } = scenario
  const s = delay()
    ? 'Buses replace trains between 24th Street and Daly City.'
    : type === 'fleet'
      ? 'Compare cutting the last trips with spreading the cuts across the day.'
      : type === 'closure'
        ? 'Trains skip this station. Shuttles serve nearby stops.'
        : 'All riders here need step-free access. A shuttle bypasses the platform.'
  const stationInput = ['closure', 'elevator'].includes(type)
    ? `<label class="field">Affected station<div class="select"><select id="station" aria-label="Affected station">${[
        ...network.stations,
      ]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(
          (st) =>
            `<option value="${st.id}" ${st.id === scenario.station ? 'selected' : ''}>${esc(st.name)}</option>`,
        )
        .join('')}</select>${svg(ChevronDown, 15)}</div></label>`
    : ''
  const gap = 7 - scenario.delay
  const impactText = delay()
    ? `<div class="connection ${plan.before.stranded ? 'miss' : ''}">
    <div>${svg(TrainFront, 16)} Train arrives<b>${time(1519 + scenario.delay)}</b></div>
    <div class="join"></div>
    <div>${svg(BusFront, 16)} Bus leaves<b>${time(1526)}</b></div>
    <small>${plan.before.stranded ? svg(TriangleAlert, 14) + (gap < 0 ? `Bus left ${-gap} min earlier` : `${scenario.transfer - gap} min short of the transfer`) : svg(Check, 14) + `${gap} min to transfer`}</small></div>`
    : `<div class="note">${svg(Users, 16)} <div>${nice(plan.before.total)} affected riders<br><small>${nice(plan.before.served)} can still finish their trip</small></div></div>`
  return `<div class="panelBody">
    <div class="bar"><div class="eyebrow">${svg(Settings2, 15)} Scenario</div>${iconBtn('reset', RotateCcw, 'Reset simulation')}</div>
    ${btn('choose', `${cases[type][0]} ${svg(ChevronDown, 21)}`, 'caseBtn', 'Choose scenario')}
    <p>${s}</p>
    <div class="fields">${stationInput}${delay() ? range('delay', 'Train delay', Clock3, ' min', 1, 30) : type === 'fleet' ? range('cut', 'Trips removed', BusFront, '%', 5, 60, 5) : ''}
      ${range('transfer', 'Transfer time', Footprints, ' min', 1, 10)}</div>
    ${impactText}${delay() && plan.before.stranded ? btn('try', svg(Clock3, 16) + 'Adjust departure times' + svg(ChevronRight, 15), 'listLink') : ''}</div>
    <div class="foot">${primary(plan.before.stranded ? 'Find recovery plan' : 'Check timetable')}</div>`
}
function actions() {
  return plan.actions
    .map((a) =>
      row(
        a.at === '24TH' || a.title.includes('bus') || a.title.includes('Shuttle')
          ? BusFront
          : a.at === 'DALY'
            ? TrainFront
            : Route,
        esc(a.title),
        esc(a.detail),
      ),
    )
    .join('')
}
function comparison() {
  return `<div class="comparison"><div>Stranded before<strong>${nice(plan.before.stranded)}</strong></div>${svg(ArrowRight, 18)}<div>After recovery<strong>${nice(plan.after.stranded)}</strong></div></div>`
}
function review() {
  const applied = stage === 2
  const pending = plan.after.stranded
  return `<div class="panelBody">
    <div class="bar">${btn('edit', svg(ArrowLeft, 15) + 'Edit scenario', 'back')}<span class="tag">${applied ? 'Applied' : 'Preview'}</span></div>
    <h2>${applied ? 'Plan applied' : 'Recovery plan'}</h2>
    ${comparison()}
    <div class="actions">${actions()}</div>
    ${applied && rider() ? share(rider().name + '’s rider pass') : ''}
    ${btn('checks', svg(ShieldCheck, 16) + `${plan.checks.filter((c) => c.ok).length} of ${plan.checks.length} checks passed${delay() ? ' · Test holds' : ''} ` + svg(ChevronRight, 15), 'listLink')}
    ${btn('log', svg(ClipboardList, 16) + (evidence ? 'Factory + Vercel run' : 'Local dispatch log') + svg(ChevronRight, 15), 'listLink')}
    ${pending ? `<p class="warn">${nice(pending)} riders still have no route.</p>` : ''}
    <p class="fine">Simulation only. Crews and vehicle capacity are unverified.</p>
    </div><div class="foot">${applied ? primary('Export dispatch pack', 'export', Download) : primary('Apply in simulation', 'apply', Check, !checksPass())}</div>`
}
function itinerary() {
  const r = rider()
  if (!r)
    return `<div class="panelBody"><h2>No affected riders</h2><p>Try another station or scenario.</p>${primary('Edit scenario', 'edit')}</div>`
  const served = r[phase + 'Served']
  const legs = r[phase]
  return `<div class="panelBody">
    <div class="bar"><div class="eyebrow">${svg(Users, 15)} Rider view</div>${iconBtn('map', X, 'Back to network')}</div>
    <label class="select riderSelect"><select aria-label="Modeled rider" id="rider">${plan.riders.map((p, i) => `<option value="${i}" ${i === riderIndex ? 'selected' : ''}>${esc(p.name)} → ${esc(stop(p.to))}</option>`).join('')}</select>${svg(ChevronDown, 17)}</label>
    <p class="fine">Model journey · ${esc(stop(r.from))} to ${esc(stop(r.to))}</p>
    <div class="legs">${legs.map((l, i) => `<button data-do="leg-${i}" class="leg" title="Go to this departure"><span>${time(l.depart)}</span><i>${svg(l.mode === 'bus' ? BusFront : TrainFront, 15)}</i><div><strong>${esc(stop(l.from))}</strong><small>${l.mode === 'bus' ? 'Bus' : 'Train'} ${esc(l.tripId)} · ${l.arrive - l.depart} min</small></div></button>`).join('')}
    <div class="leg lastLeg ${served ? '' : 'lost'}"><span>${time(legs.at(-1)?.arrive ?? r.ready)}</span><i>${svg(served ? Check : Ban, 15)}</i><div><strong>${esc(stop(legs.at(-1)?.to ?? r.from))}</strong><small>${served ? 'Destination reached' : delay() ? 'Missed the last bus' : 'No onward service'}</small></div></div></div>
    <p class="fine">Pacific time · Fictional rider names</p>
    ${isAfter() ? share() : ''}${btn('follow', svg(Focus, 16) + 'Replay journey', 'listLink')}
   </div>
   <div class="foot">${stage === 0 ? primary('Find recovery plan') : primary('Back to plan', 'map', ArrowRight)}</div>`
}

function runLink(s) {
  return btn(
    'preset-' + s.delay,
    svg(History, 15) + `${s.delay} min late · ${s.transfer} min transfer` + svg(ChevronRight, 15),
    'listLink',
  )
}
function audit() {
  const e = evidence
  const intro = `<div class="bar"><div class="eyebrow">${svg(ClipboardList, 15)} Dispatch log</div>${iconBtn('map', X, 'Return to network')}</div>`
  const tasks = e
    ? `<h2>Verified replay</h2><p class="fine">Saved run · ${scenario.delay} min late · ${scenario.transfer} min transfer</p>
    <div class="trace">
    ${row(Layers, 'Vercel Board', `${esc(e.board.channel)}<br>Awaiting dispatch review`)}
    ${row(SquareTerminal, 'Factory Droid', esc(e.report.headline) + '.')}
    ${row(ShieldCheck, 'Vercel Sandbox', `${nice(e.tested)} alternatives · ${nice(e.totalRows)} stop times checked · ${e.changedRows} changed`)}
    ${row(PersonStanding, 'Dispatcher review', 'Confirm crews, vehicles and actual transfer times.', 'human')}
    </div>
    ${btn('proof', svg(ListChecks, 16) + 'Run details' + svg(ChevronRight, 15), 'listLink')}`
    : `<h2>Local simulation</h2><p>No saved run matches this scenario.</p>${actions()}
     ${btn('checks', svg(ListChecks, 16) + 'Inspect checks' + svg(ChevronRight, 15), 'listLink')}`
  const other = receipts.filter((r) => r !== e)
  return `<div class="panelBody">${intro}${tasks}${other.length ? `<div class="eyebrow load">Load a verified run</div>${other.map((r) => runLink(r.scenario)).join('')}` : ''}</div>
    <div class="foot">${stage ? primary('Back to plan', 'map') : primary('Review recovery plan', 'review')}</div>`
}
function panel() {
  put(
    'dock',
    `<div class="panel">${page === 'log' ? audit() : page === 'riders' ? itinerary() : stage ? review() : incident()}</div>`,
  )
  $('dock').classList.toggle('log', page === 'log')
}
function tools() {
  put(
    'mapTools',
    `<div class="group">${iconBtn('plus', Plus, 'Zoom in')}${iconBtn('minus', Minus, 'Zoom out')}</div><div class="group">${iconBtn('home', Focus, 'Reset camera')}${iconBtn('fit', Globe, 'Show all 50 stations')}${iconBtn('rotate', Orbit, 'Rotate map')}${iconBtn('clean', Scan, 'Toggle unobstructed map')}</div>`,
  )
  put(
    'mode',
    stage
      ? `<div class="switch">${btn('before', 'Before', !isAfter() ? 'selected' : '')}${btn('after', stage === 2 ? 'Applied' : 'Proposed', isAfter() ? 'selected' : '')}</div>`
      : `<div class="legend"><span><i></i>Rail</span><span><i></i>Bus bridge</span><span><i></i>Disruption</span></div>`,
  )
}
let activity
function activityChart() {
  activity = map.activity(start, end)
  const peak = activity.reduce((a, b) => Math.max(a, b), 1)
  const points = Array.from({ length: 190 }, (_, i) => i * 6)
  const bars = points
    .map((i) => `<i style="height:${Math.max(4, (activity[i] / peak) * 100)}%"></i>`)
    .join('')
  const marks = [480, 600, 720, 840, 960, 1080, 1200, 1320, 1440, 1560]
  return `<div class="cityTicks">${marks.map((m) => `<span style="left:${((m - start) * 100) / (end - start)}%">${time(m).replace(':00', '')}</span>`).join('')}</div>
  <div class="dayGraph" aria-label="Active riders across the service day">${bars}</div>
  <output class="scrubHover" id="peek" hidden></output>`
}
function timeline() {
  const events = live
    ? [live.plan.scenario.at, live.stats.clear, live.stats.recovery]
    : trial
      ? trial.preview.riders[0].after.slice(1).map((l) => l.depart)
      : page === 'riders' && rider()
        ? rider()[phase].flatMap((l) => [l.depart, l.arrive])
        : delay() && !exploring()
          ? [
              1519 + scenario.delay,
              1526 + (isAfter() ? plan.holds[0].minutes : 0),
              1547 + (isAfter() ? plan.holds[1].minutes : 0),
            ]
          : []
  const ticks = trial
    ? [stop(trial.inbound.from), stop('24TH'), stop('DALY'), stop('MLBR')]
        .slice(0, trial.place + 2)
        .map(
          (name, i) =>
            `<span style="left:${(100 * ((i ? trial.preview.riders[0].after[i - 1].arrive : start) - start)) / (end - start)}%">${name}</span>`,
        )
        .join('')
    : Array.from(
        { length: 7 },
        (_, i) =>
          `<span>${time(Math.round(start + ((end - start) * i) / 6), !exploring() && (delay() || page === 'riders'))}</span>`,
      ).join('')
  put(
    'time',
    `<div id="transport">${pl()}</div><div class="clock"><strong id="clock"></strong><small>${delay() && !exploring() ? 'Nov 16' : 'Nov 15–16'} · PT</small></div>
    <div class="scrub">
    ${
      page === 'city' && !live
        ? activityChart()
        : `<div class="ticks">${ticks}</div>
    <div class="rail">${Array.from(new Set(events))
      .map((m) => `<i title="${time(m)}" style="left:${(100 * (m - start)) / (end - start)}%"></i>`)
      .join('')}</div>`
    }
    <input type="range" id="seek" aria-label="Replay time" min="${start}" max="${end}" step="0.01" value="${minute}"></div>
    ${btn('speed', speed + '×', 'speed', 'Change playback speed')}${iconBtn('replay', RotateCcw, 'Replay from start', 'rewind')}`,
  )
  if (page === 'city' && !live) {
    const scrub = $('seek')
    scrub.onpointermove = (e) => {
      const bounds = scrub.getBoundingClientRect()
      const pct = clamp((e.clientX - bounds.left) / bounds.width, 0, 1)
      const i = Math.round(pct * (end - start))
      const peek = $('peek')
      peek.style.left = clamp(pct * bounds.width, 60, bounds.width - 60) + 'px'
      peek.textContent = time(start + i) + ' · ' + nice(activity[i]) + ' riders'
      peek.hidden = false
    }
    scrub.onpointerleave = scrub.onpointercancel = () => {
      $('peek').hidden = true
    }
  }
  updateTime()
}
function updateTime() {
  map.setTime(minute)
  if (live) ops.advance(live, minute)
  const clock = $('clock')
  if (!clock) return
  clock.innerHTML = `${time(minute, true)}<em>${minute % 1440 < 720 ? 'AM' : 'PM'}</em>`
  $('seek').value = minute
  $('seek').setAttribute('aria-valuetext', time(minute))
  $('time').style.setProperty('--progress', (100 * (minute - start)) / (end - start) + '%')

  if (page === 'riders' && rider())
    document.querySelectorAll('.leg').forEach((l, i) => {
      const list = rider()[phase],
        leg = list[i]
      l.classList.toggle(
        'current',
        leg ? minute >= leg.depart && minute < leg.arrive : minute >= (list.at(-1)?.arrive ?? rider().ready),
      )
    })
}
function play(active) {
  playing = active
  if (active && minute >= end) minute = start
  put('transport', pl())
}
function tick(t) {
  const dt = clamp(t - last, 0, 250) / 1000
  map.pauseCamera(!playing || $('dialog').open)
  if (page === 'opening') {
    if (playing && !document.hidden) openingTick(dt)
    last = t
    requestAnimationFrame(tick)
    return
  }
  if (page === 'scan') {
    last = t
    requestAnimationFrame(tick)
    return
  }
  if (page === 'city') {
    cityStats(t)
    if (autoView && playing && canAnimate && !$('dialog').open && !document.hidden) {
      shotElapsed += dt
      if (shotElapsed >= 18) changeCam((map.currentCamera() + 1) % cameras.length)
    }
  }
  if (page === 'shift') {
    if (playing && !document.hidden && !$('dialog').open) shiftTick(dt)
    last = t
    requestAnimationFrame(tick)
    return
  }
  if (playing && !document.hidden && !$('dialog').open) {
    minute += (dt * speed) / 60
    if (minute >= end) {
      if (live?.sequence) {
        minute = end
        randomRun(true)
      } else if (live || page === 'riders' || person || trial) {
        minute = end
        play(false)
      } else minute = start
    }
    updateTime()
  }
  last = t
  requestAnimationFrame(tick)
}
function refresh() {
  framing()
  if (live) map.setPlan(live.plan, live.plan.scenario, live.phase)
  else if (neutral && page === 'city') map.setPlan(null, {}, 'normal')
  else map.setPlan(plan, scenario, phase)
  masthead()
  cityHud()
  if (exploring()) {
    timeline()
    return
  }
  impact()
  panel()
  tools()
  timeline()
}
function follow(index = riderIndex) {
  endCity()
  page = 'riders'
  riderIndex = index
  if (!rider()) {
    refresh()
    return
  }
  framing()
  minute = start
  speed = 180
  playing = true
  refresh()
  map.focusRider(rider().id)
}
function view(p) {
  endCity()
  if (page === 'riders' && p !== 'riders') {
    map.reset()
    speed = delay() ? 30 : 600
  }
  page = p
  refresh()
}
function dialog(title, body) {
  put('dialog', `<div class="bar"><h2>${title}</h2>${iconBtn('close', X, 'Close')}</div>${body}`)
  if (!$('dialog').open) $('dialog').showModal()
  $('dialog').scrollTop = 0
}
function showCases() {
  dialog(
    'Scenarios',
    `<p>Sunday, November 15 · BART</p>
   ${btn('browse', row(TrainFront, 'Suspend rail service', 'Choose a track, start time and bus fleet') + svg(ChevronRight, 18), 'choice')}
   ${btn('connection', row(BusFront, 'Last train to Millbrae', 'Adjust the final two connections') + svg(ChevronRight, 18), 'choice')}
   ${btn('shift', row(Play, 'Watch 42s replay', 'Maya’s last train home') + svg(ChevronRight, 18), 'choice')}
   ${Object.entries(cases)
     .map(([k, [name, icon, detail]]) =>
       btn(
         'type-' + k,
         row(icon, name, detail) + svg(k === scenario.type ? Check : ChevronRight, 18),
         'choice',
       ),
     )
     .join('')}
   ${btn('stress', row(Radar, 'Compare closures', '50 stations, each closed for one day') + svg(ChevronRight, 18), 'choice')}
   <div class="eyebrow load">${receipts.length ? 'Verified Factory runs' : 'Last train presets'}</div>
   ${(receipts.length ? receipts.map((e) => e.scenario) : [defaultCase, { delay: 14, transfer: 2 }]).map(runLink).join('')}`,
  )
}
function showStation(id) {
  const counts = plan[phase].trips.filter((t) => t.stops.includes(id)).length
  dialog(
    esc(station(id)),
    `<p>${nice(counts)} scheduled trips pass this station in the current replay.</p>
   ${btn('focus-' + id, row(Focus, 'Zoom to station', 'Explore the neighborhood') + svg(ChevronRight, 17), 'choice')}
   ${['closure', 'elevator'].map((k) => btn('station-' + k + '-' + id, row(cases[k][1], cases[k][0], cases[k][2]) + svg(ChevronRight, 17), 'choice')).join('')}`,
  )
}
function checks(list) {
  return list
    .map((c) => row(c.ok ? CircleCheck : TriangleAlert, esc(c.label), esc(c.detail), c.ok ? 'pass' : 'human'))
    .join('')
}
function showChecks() {
  const experiment = delay()
    ? `<section class="experiment">
    <div class="bar"><h3>Test a different hold</h3>${btn('optimum', 'Use plan', 'back')}</div>
    <small>Exports use the proposed times.</small>
    <div class="switch">${btn('express', 'Express bus', 'selected')}${btn('local', 'Local bus')}</div>
    ${plan.holds.map((h, i) => `<label class="range" for="try-${i}"><span>${svg(i ? TrainFront : BusFront, 15)}${i ? 'Train hold' : 'Bus hold'}</span><output id="try-${i}-val">${h.minutes} min</output></label><input type="range" min="0" max="60" data-unit=" min" id="try-${i}" value="${h.minutes}" style="--p:${(h.minutes / 60) * 100}%">`).join('')}
    <div id="trialResult" aria-live="polite"></div>
    </section>`
    : ''
  dialog(
    'Timetable checks',
    `<p>${esc(plan.scope)}. Each check runs against the proposed timetable.</p>${experiment}${delay() ? '<h3>Checks on the proposed plan</h3>' : ''}${checks(plan.checks)}<p>These checks establish route feasibility only. A dispatcher must still confirm crews, capacity and transfer paths.</p>`,
  )
  if (delay()) updateTrial()
}
function updateTrial() {
  const alternate = Number(!!document.querySelector('[data-do="local"].selected'))
  const times = tryDepartureTimes(plan, +$('try-0').value, +$('try-1').value, alternate)
  const count = times.missedBus + times.missedTrain
  const caption = times.missedBus
    ? 'Riders miss the last bus.'
    : times.missedTrain
      ? 'Riders miss the last train at Daly City.'
      : `Both transfers work. Millbrae arrival ${time(times.arrives)}.`
  put(
    'trialResult',
    `<div class="trialDots">${Array.from({ length: plan.before.total }, (_, i) => `<i class="${i < times.served ? 'made' : ''}"></i>`).join('')}</div><strong style="color:var(--${count ? 'bad' : 'mint'})">${count} stranded</strong><small>${caption}</small>`,
  )
}
function traceView(e) {
  const trace = traces.find((t) => t.receiptSha256 === e.sha256)
  if (!trace)
    return `<div class="logRows">${e.board.tasks.map((t) => `<div>${esc(t.label)} <b>${esc(t.state)}</b><code>${esc(t.id)}</code></div>`).join('')}</div>`
  const stamp = (ev) =>
    new Date(ev.at).toLocaleTimeString('en-GB', { timeZone: 'America/Los_Angeles', hour12: false })
  return `<div class="task-intake">${esc(trace.tasks[0].text)}</div><div class="history">${trace.tasks
    .map((t, i) => {
      const claim = t.events.findLast((a) => a.type === 'task.claimed')
      const title = claim ? `${esc(claim.actor)} claimed task ${i + 1}` : 'Dispatcher review requested'
      const note = i === 0 ? e.report.headline : i === 1 ? t.result : t.reason
      return `<div class="historyRow"><div><span>${stamp(claim || t.events.at(-1))}</span> <b>${title}</b></div>
      <small>${esc(note)} · ${esc(t.state)}</small>
      <details><summary>${t.events.length} Board events${claim?.epoch > 1 ? ' · retried' : ''}</summary>
      <code>${esc(t.id)}</code>${t.needs.length ? `<code>Needs ${esc(t.needs[0])}</code>` : ''}
      ${t.events.map((a) => `<div class="eventTime">${stamp(a)} ${esc(a.type)} ${esc(a.actor || '')}</div>`).join('')}
      </details></div>`
    })
    .join('')}</div>`
}
function showProof() {
  const e = evidence
  if (!e) return
  dialog(
    'Last train · Saved run',
    `<div class="runGrid"><div>
      <h3>Vercel Board · ${esc(e.board.channel)}</h3>${traceView(e)}
      <details class="runMeta"><summary>Run IDs and checks</summary><p>${new Date(e.generatedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} PT</p>
      <b>Factory Droid</b><code>${esc(e.factory.sessionId)}</code>
      <b>Vercel Sandbox</b><code>${esc(e.sandbox.id)}</code>${checks(e.checks)}</details>
      ${btn('receipt', svg(Download, 15) + 'Download run receipt', 'textButton')}
    </div><div>
      <h3>Factory Droid</h3>
      <p>${esc(e.report.headline)}.</p>
      <details class="runMeta proposal"><summary>Droid response</summary><p>${esc(e.report.brief)}</p></details>
      <h3>Vercel Sandbox</h3>
      <p>${nice(e.tested)} timetables tested. ${e.changedRows} of ${nice(e.totalRows)} stop times changed.</p>
      <div id="holdSearch"></div>
      <small>The rings mark the shortest total holds. Hover to recalculate a timetable.</small>
    </div></div>`,
  )
  showSearch($('holdSearch'), plan)
}
function showExport() {
  dialog(
    'Export timetable',
    `<p>${cases[scenario.type][0]} · ${nice(plan.before.stranded)} → ${nice(plan.after.stranded)} stranded</p>
   ${actions()}<h3>Dispatch pack</h3>
   <p>Driver timetable, itineraries, dispatch memo, revised GTFS feed${evidence ? ', run receipt' : ''} and sources.</p>${delay() && checksPass() ? `<a class="textButton printLink" href="${sheetsUrl()}" target="_blank" rel="noopener">${svg(ClipboardList, 16)} Print all ${plan.after.total} passes</a>` : ''}
   <div class="note">${svg(ShieldCheck, 18)}<div>Simulation only · Pending dispatch review</div></div>
   ${primary('Download ZIP', 'zip', FileArchive, !checksPass())}
   ${btn('gtfs', svg(FileDown, 16) + 'GTFS schedule only', 'textButton', '', !checksPass() ? 'disabled' : '')}`,
  )
}
function help() {
  dialog(
    'About Metropolis',
    `<p>Each dot represents one simulated passenger. Pick a rider for their itinerary or a station for its next departures.</p>
  <h3>Run simulation</h3><p>A track closes for 25 to 60 minutes. The draw favors busy links with trains due soon. Auto starts another independent incident when the last affected trip ends.</p>
  <p>Wait keeps passengers on their scheduled service. Reroute looks for faster connections. Add buses also lets them take a shuttle. Shuttle travel times are estimates. The green line shows the stops served.</p>
  <p>Overdue counts passengers who should have arrived by now and are still on their way. Riders without a route are counted separately. The graph shows the full forecast. The white line marks the current time.</p>
  <h3>Controls</h3><p>Drag to pan. Shift-drag to rotate. Scroll to zoom. Space pauses playback. Use ← and → to switch cameras and C to hide the controls.</p>
  <h3>Sources</h3><p>We combined <a href="https://www.bart.gov/news/articles/2026/news20261015" target="_blank" rel="noopener">BART’s November 15, 2026 track work</a> and <a href="https://www.bart.gov/schedules/developers/gtfs" target="_blank" rel="noopener">published schedule</a> with <a href="https://www.bart.gov/about/reports/ridership" target="_blank" rel="noopener">November 16, 2025 exit counts</a>.</p>
  <p>The 66,137 journeys use historical exit counts. Rider names, delays, walking paths, vehicle positions and extra shuttles are simulated. Crews, capacity and street access need field review. Each closure runs separately.</p>
  <h3>Dispatch runs</h3><p>Factory Droid selected stress tests for all 48 links through Vercel Board. Vercel Sandbox checked 96 incidents. Changes you make run in this browser.  <a href="/maps/credits.html" target="_blank" rel="noopener">Map credits ↗</a></p>
  <h3>Project contributors</h3><p>Kian Kyars and Ivar Åkerholm · <a href="https://github.com/kiankyars/metropolis" target="_blank" rel="noopener">GitHub ↗</a></p>`,
  )
}
const sheetsUrl = () => esc(linkFor(location.origin, scenario) + '&sheets=1')
async function showPass(passenger = rider(), passId = riderIndex, dispatch = false, config = scenario) {
  if (!passenger) return
  const picker = dispatch
    ? `<label class="select passPicker"><select aria-label="Rider itinerary" id="passChoice">${trial.stops.map(({ to }) => `<optgroup label="${esc(stop(to))}">${manifest.map((p, i) => (p.to === to ? `<option value="${i}" ${p === passenger ? 'selected' : ''}>${esc(p.name)} → ${esc(stop(p.to))}</option>` : '')).join('')}</optgroup>`).join('')}</select>${svg(ChevronDown, 16)}</label>`
    : ''
  const url = linkFor(location.origin, config, passId)
  const qr = await QRCode.toDataURL(url, {
    width: 520,
    margin: 3,
    color: { dark: '#07131d', light: '#ffffff' },
    errorCorrectionLevel: 'M',
  })
  dialog(
    dispatch ? 'Rider passes' : passenger.name + '’s rider pass',
    `${picker}<p class="qrCaption">${dispatch ? `${time(passenger.after[0].depart)} – ${time(passenger.after.at(-1).arrive)} · ${passenger.after.length - 1} transfer${passenger.after.length === 2 ? '' : 's'}` : config.type === 'normal' ? 'Scan for the itinerary.' : 'Scan for the revised timetable.'}</p>
    <a class="codeBox" href="${esc(url)}" target="_blank" rel="noopener"><img alt="Scan to open this rider pass" width="232" height="232" src="${qr}"></a>
    <div class="ticketRoute">${esc(stop(passenger.from))} → ${esc(stop(passenger.to))}</div>
    <a id="passLink" class="primary openPass" href="${esc(url)}" target="_blank" rel="noopener">Open itinerary ${svg(ArrowRight, 17)}</a>
    ${dispatch ? `<a class="textButton printLink" href="${sheetsUrl()}" target="_blank" rel="noopener">${svg(ClipboardList, 16)} Print all ${plan.after.total} passes</a>${btn('zip', svg(FileArchive, 16) + 'Download dispatch ZIP', 'textButton')}` : btn('copy', svg(Copy, 16) + 'Copy pass link', 'textButton')}`,
  )
}
async function download(kind) {
  if (busy) return
  busy = true
  const name =
    'metropolis-' +
    scenario.type +
    '-' +
    (delay() ? scenario.delay + 'm' : scenario.type === 'fleet' ? scenario.cut + 'pct' : scenario.station) +
    '-t' +
    scenario.transfer
  try {
    const json = kind === 'receipt'
    if (!json && !checksPass()) throw new Error('Review failed checks first.')
    const data = json
      ? JSON.stringify(evidence, null, 2)
      : kind === 'gtfs'
        ? await exportFeed(network, scenario, plan)
        : await exportPack(network, scenario, plan, evidence)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([data], { type: json ? 'application/json' : 'application/zip' }))
    a.download = name + (json ? '-verification.json' : kind === 'gtfs' ? '.gtfs.zip' : '-dispatch.zip')
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    $('dialog').close()
    notify(json ? 'Receipt ready' : kind === 'gtfs' ? 'GTFS schedule ready' : 'Dispatch pack ready')
  } catch (e) {
    $('dialog').close()
    notify('Export failed. ' + e.message)
    console.error(e)
  } finally {
    busy = false
  }
}
function action(key) {
  if (!key) return
  const [command, param, id] = key.split('-')
  if (
    ![
      'close',
      'runCopy',
      'incidentZip',
      'runProof',
      'manifest',
      'impactReport',
      'proof',
      'help',
      'export',
      'choose',
      'checks',
      'copy',
      'express',
      'local',
      'optimum',
      'issue',
    ].includes(command)
  )
    $('dialog').close()
  switch (command) {
    case 'simulate':
      randomRun()
      break
    case 'selectTrack':
      resumeCity(true)
      break
    case 'endRun':
      resumeCity()
      break
    case 'recenter':
      map.focusLink(live.plan.scenario.a, live.plan.scenario.b)
      break
    case 'sequence':
      live.sequence = !live.sequence
      if (live.sequence && minute >= end) {
        randomRun(true)
        break
      }
      masthead()
      break
    case 'segment':
      ops.options(minute, {}, param)
      break
    case 'browse':
      ops.options(minute)
      break
    case 'tune':
      ops.options(minute, live.plan.scenario)
      break
    case 'runBlock':
      startEvent(ops.readConfig())
      break
    case 'strategy':
      live.phase = param
      live.previous = null
      refresh()
      break
    case 'buses': {
      const config = live.plan.scenario
      startEvent(
        { ...config, fleet: clamp(config.fleet + (param === 'less' ? -2 : 2), 0, 24) },
        live.sequence,
        true,
      )
      break
    }
    case 'impactReport':
      ops.report(live)
      break
    case 'manifest':
      ops.manifest(live)
      break
    case 'trip':
      showPass(map.getPerson(+param), 'rider-' + param, false, live.plan.scenario)
      break
    case 'runList':
      if (!runLog.length) {
        dialog(
          'Run log',
          `<p>No incidents yet. Runs stay here until you reload.</p>${btn('simulate', svg(Play, 15) + 'Run simulation', 'primary')}`,
        )
        break
      }
      dialog(
        'Run log',
        runLog
          .map(({ scenario: s, stats }, i) =>
            btn(
              'revisit-' + i,
              row(
                RotateCcw,
                ops.title(s),
                `${time(s.at)} · ${s.duration} min · ${s.fleet} buses · ${nice(stats)} late if waiting`,
              ) + svg(ChevronRight, 16),
              'choice',
            ),
          )
          .join(''),
      )
      break
    case 'revisit':
      startEvent(runLog[+param].scenario)
      break
    case 'verifiedRun': {
      const { a, b, at, duration, fleet } = railRecord.record.results[+param]
      startEvent({ type: 'block', a, b, at, duration, fleet })
      break
    }
    case 'runProof':
      showRunChecks()
      break
    case 'runCopy': {
      const url = linkFor(location.origin, live.plan.scenario)
      const fallback = () => dialog('Copy replay link', `<code>${esc(url)}</code>`)
      const button = document.querySelector('[data-do="runCopy"]')
      if (navigator.clipboard)
        navigator.clipboard
          .writeText(url)
          .then(() => (button.textContent = 'Link copied'))
          .catch(fallback)
      else fallback()
      break
    }
    case 'incidentZip':
      incidentZip()
      break
    case 'show':
      openShow()
      break
    case 'roll':
      openingPlay(!playing)
      break
    case 'cut':
      startConnection(openingCase)
      break
    case 'connection':
      startConnection()
      break
    case 'try':
      startConnection(scenario)
      break
    case 'hold': {
      const diff = id === 'more' ? 1 : -1
      if (param === 'reset') testHolds(0, 0)
      else testHolds(trial.bus + (param === 'bus' ? diff : 0), trial.train + (param === 'train' ? diff : 0))
      break
    }
    case 'suggest': {
      if (param === 'plan') testHolds(...plan.holds.map((h) => h.minutes))
      else if (param === 'bus') testHolds(trial.action[1], trial.train)
      else testHolds(trial.bus, trial.action[1])
      break
    }
    case 'issue':
      if (trial?.verified && checksPass()) {
        const passenger = manifest[Number(param ?? 0)]
        if (passenger) showPass(passenger, passenger.pass ?? passenger.id, true)
      }
      break
    case 'stress':
      stressTest()
      break
    case 'rank':
      sweep?.rank(param)
      break
    case 'inspect':
      inspectClosure(param)
      break
    case 'stressCsv':
      sweep?.csv()
      break
    case 'pick':
      if (selecting) resumeCity()
      choosePerson()
      break
    case 'disrupt':
    case 'disrupted':
    case 'detour':
      reroutePerson(command === 'detour')
      break
    case 'personalPass':
      if (person) showPass(person, person.id, false, neutral ? { type: 'normal' } : scenario)
      break
    case 'city':
      cityView()
      break
    case 'shift':
      shiftStart(delay() && scenario.delay === 14 && scenario.transfer === 2)
      break
    case 'chapter':
      showTime = chapters[+param][0]
      playing = true
      chapter = -1
      shiftTick(0)
      break
    case 'finish':
      endCity()
      stage = 1
      phase = 'after'
      minute = plan.riders[0].before[0].arrive
      playing = true
      refresh()
      break
    case 'cameras':
      dialog(
        'Jump to a camera',
        (live
          ? ''
          : btn('show', svg(Sunset, 17) + 'Sunset to last train · 12s' + svg(ChevronRight, 16), 'listLink')) +
          cameras
            .map((c, i) => btn('cam-' + i, svg(Video, 17) + c.name + svg(ChevronRight, 16), 'listLink'))
            .join(''),
      )
      break
    case 'cam':
      changeCam(+param)
      break
    case 'prevCam':
      changeCam(map.currentCamera() - 1)
      break
    case 'nextCam':
      changeCam(map.currentCamera() + 1)
      break
    case 'autoCam':
      autoView = !autoView
      shotElapsed = 0
      if (autoView) {
        playing = true
        changeCam(map.currentCamera())
        timeline()
      } else {
        map.drift(false)
        cameraBar()
      }
      break
    case 'people':
      seePeople = !seePeople
      map.showPeople(seePeople)
      document.querySelector('[data-do="people"]').classList.toggle('activeTour', seePeople)
      break
    case 'unpick':
      if (selecting) {
        resumeCity()
        break
      }
      changeCam(map.currentCamera())
      break
    case 'type':
      configure({ type: param })
      break
    case 'station':
      configure({ type: param, station: id })
      break
    case 'focus':
      map.focusStation(param)
      break
    case 'preset':
      configure({ delay: +param, transfer: +param === 14 ? 2 : 1 })
      break
    case 'reset':
      configure()
      break
    case 'edit':
      stage = 0
      phase = 'before'
      view('map')
      break
    case 'map':
    case 'log':
      view(command)
      break
    case 'riders':
    case 'follow':
      follow()
      break
    case 'leg':
      minute = rider()[phase][+param].depart
      map.focusRider(rider().id)
      play(true)
      updateTime()
      break
    case 'review':
    case 'apply':
      if (command === 'apply' && !checksPass()) return
      stage = command === 'review' ? 1 : 2
      phase = 'after'
      if (delay()) {
        minute = 1518
        speed = 90
        playing = true
      }
      view('map')
      break
    case 'after':
    case 'before':
      phase = command
      refresh()
      if (page === 'riders') map.focusRider(rider()?.id)
      break
    case 'choose':
      showCases()
      break
    case 'checks':
    case 'optimum':
      showChecks()
      break
    case 'local':
    case 'express':
      for (const k of ['local', 'express'])
        document.querySelector(`[data-do="${k}"]`).classList.toggle('selected', k === command)
      updateTrial()
      break
    case 'proof':
      showProof()
      break
    case 'help':
      help()
      break
    case 'close':
      $('dialog').close()
      break
    case 'export':
      showExport()
      break
    case 'pass':
      showPass()
      break
    case 'copy': {
      const url = $('passLink').href
      const fallback = () => dialog('Copy this link', `<code>${esc(url)}</code>`)
      if (navigator.clipboard)
        navigator.clipboard
          .writeText(url)
          .then(() => {
            document.querySelector('[data-do="copy"]').textContent = 'Link copied'
          })
          .catch(fallback)
      else fallback()
      break
    }
    case 'zip':
    case 'gtfs':
    case 'receipt':
      download(command)
      break
    case 'plus':
      map.zoom(1.4)
      break
    case 'minus':
      map.zoom(1 / 1.4)
      break
    case 'home':
      if (page === 'city') changeCam(0)
      else map.reset()
      break
    case 'rotate':
      map.orbit(0.52)
      break
    case 'fit':
      if (page === 'city') {
        autoView = false
        changeCam(6)
      } else map.fit()
      break
    case 'clean':
      compact = !compact
      $('app').classList.toggle('minimal', compact)
      break
    case 'play':
    case 'pause':
      if (page === 'shift' && chapter === 7) {
        shiftStart(scenario.delay === 14)
        break
      }
      play(!playing)
      break
    case 'replay':
      if (page === 'shift') {
        shiftStart(scenario.delay === 14)
        break
      }
      minute = start
      play(true)
      updateTime()
      break
    case 'speed': {
      const rates = [1, 30, 60, 90, 180, 600, 1800]
      speed = rates[(rates.indexOf(speed) + 1) % rates.length]
      timeline()
      break
    }
  }
}
function events() {
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-do]')
    if (trigger) action(trigger.dataset.do)
    else if (e.target === $('dialog')) {
      const b = $('dialog').getBoundingClientRect()
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
        $('dialog').close()
    }
  })
  document.addEventListener('keydown', (e) => {
    if ($('dialog').open) return
    if (page === 'opening') {
      if (e.target.closest('[data-do="cut"]') && e.code === 'Space') return
      if (!e.repeat && e.code === 'Space') {
        e.preventDefault()
        openingPlay(!playing)
      } else if (e.key === 'Escape') cityView()
      else if (e.key === 'ArrowRight') startConnection(openingCase)
      return
    }
    if (page === 'scan') {
      if (e.key === 'Escape') cityView()
      return
    }
    if (
      page === 'city' &&
      !e.repeat &&
      e.key.toLowerCase() === 'c' &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.target.closest('input,select')
    ) {
      action('clean')
      return
    }
    if (e.key === 'Escape' && compact) {
      action('clean')
      return
    }
    if (e.key === 'Escape' && (live || selecting)) {
      resumeCity()
      return
    }
    if (e.code === 'Space' && live && !e.target.closest('select,input,a')) {
      e.preventDefault()
      if (!e.repeat) play(!playing)
      return
    }
    if (e.key === 'Escape' && (page === 'shift' || trial)) cityView()
    if (page === 'city' && !e.target.closest('input,select')) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        action(e.key === 'ArrowLeft' ? 'prevCam' : 'nextCam')
        e.preventDefault()
      }
      if (e.key === 'Escape' && (person || selectedStop)) action('unpick')
    }
    if (e.code === 'Space' && !e.target.closest('button,select,input,a')) {
      e.preventDefault()
      action(playing ? 'pause' : 'play')
    }
  })
  document.addEventListener('input', ({ target: t }) => {
    if (t.matches('.railInput,#railEdge')) {
      ops.updateConfig()
      return
    }
    if (t.id === 'seek') {
      minute = +t.value
      updateTime()
      return
    }
    if (t.type === 'range') {
      t.style.setProperty('--p', ((t.value - t.min) / (t.max - t.min)) * 100 + '%')
      $(t.id + '-val').textContent = t.value + t.dataset.unit
      if (t.id.startsWith('try-')) updateTrial()
    }
  })
  document.addEventListener('change', ({ target: t }) => {
    if (t.matches('.railInput,#railEdge')) return
    if (t.id === 'destination') {
      ops.passengers(live, t.value)
      return
    }
    if (t.id === 'passChoice') {
      action('issue-' + t.value)
      return
    }
    if (t.id === 'rider') {
      follow(+t.value)
      return
    }
    if (t.id === 'station') {
      configure({ ...scenario, station: t.value })
      return
    }
    if (t.type === 'range' && t.id !== 'seek' && !t.id.startsWith('try-')) {
      configure({ ...scenario, [t.id]: +t.value }, false)
      $(t.id)?.focus({ preventScroll: true })
    }
  })
  document.addEventListener('pointerdown', ({ target }) => {
    if (target.id === 'seek') {
      wasPlaying = playing
      play(false)
    }
  })
  function release() {
    if (wasPlaying !== undefined) {
      play(wasPlaying && minute < end)
      wasPlaying = undefined
    }
  }
  document.addEventListener('pointerup', release)
  document.addEventListener('pointercancel', release)
}
async function init() {
  network = await fetch('/data/transit.json').then((r) => r.json())
  ops = controls({ network, btn, iconBtn, svg, stop, time, nice, dialog, put, $, esc })
  const params = readLink(location.search, network)
  const query = new URLSearchParams(location.search)
  if (query.has('sheets') && !query.has('pass') && params.scenario.type === 'delay') {
    scenario = { ...defaultCase, ...params.scenario }
    run()
    const { renderPasses } = await import('./passes.js')
    const html = renderPasses(network, plan)
    if (!html) throw new Error('No complete itinerary available')
    document.open()
    document.write(html)
    document.close()
    return
  }
  if (params.pass !== null) {
    const { renderPass } = await import('./pass.js')
    scenario = { ...defaultCase, ...params.scenario }
    if (scenario.type === 'block') {
      scenario.fleet ??= 6
      plan = disrupt(network, scenario)
    } else if (scenario.type === 'normal') plan = { scenario, after: { trips: network.trips } }
    else run()
    const r =
      scenario.type === 'normal'
        ? createRiderIndex(network, 1, 42).person(+params.pass.slice(6))
        : typeof params.pass === 'string'
          ? personForPass(network, plan, params.pass)
          : plan.riders[params.pass]
    const url = linkFor(location.origin, scenario)
    document.title = 'Metropolis · ' + (r ? r.name + '’s itinerary' : 'Rider pass')
    document.body.classList.add('ticketPage')
    put(
      'app',
      `<div id="pass">${renderPass(network, plan, r)}
      <a class="primary openPass" href="${esc(url)}">Explore the simulation ${svg(ArrowRight, 17)}</a></div>`,
    )
    return
  }
  loadRailRecord(network).then((data) => {
    railRecord = data
    if ($('dialog').open && $('dialog').querySelector('.runChecks,.railLoading')) showRunChecks()
  })
  const [scene, proofs] = await Promise.all([
    import('./map.js').then(({ createMap }) =>
      createMap($('map'), network, {
        onLink: (a, b) => {
          if (page === 'city') ops.options(minute, { a, b })
        },
        onStation: pickStation,
        onPick: pickRider,
        onCamera: () => {
          if (page === 'city' && !freeCam) {
            freeCam = true
            autoView = false
            cameraBar()
          }
        },
        onRider: (id) =>
          !trial &&
          !neutral &&
          !live &&
          follow(
            Math.max(
              0,
              plan.riders.findIndex((r) => r.id === id),
            ),
          ),
      }),
    ),
    loadReceipts(network),
  ])
  map = scene
  receipts = proofs
  loadTraces(receipts).then((r) => (traces = r))
  if (params.scenario.type === 'block') {
    run()
    cityView(true, 1)
    startEvent(params.scenario)
  } else if (query.has('show')) openShow(query.get('show') === 'slow')
  else if (query.has('demo'))
    startConnection(
      query.get('demo') === 'slow'
        ? { delay: 14, transfer: 2 }
        : params.scenario.type === 'delay'
          ? params.scenario
          : defaultCase,
    )
  else if (query.has('case') && params.scenario.type !== 'normal') configure(params.scenario)
  else {
    run()
    const n = Number(query.get('camera'))
    cityView(true, Number.isInteger(n) && cameras[n] ? n : 0)
    const at = Number(query.get('minute'))
    if (query.has('minute') && at >= 450 && at <= 1590) {
      minute = at
      updateTime()
    }
    if (query.has('run')) randomRun()
    else if (query.has('night')) shiftStart(query.get('night') === 'slow')
    else if (query.has('stress')) stressTest()
    else if (query.get('cinema') === '1') action('clean')
  }
  events()
  $('loading').remove()
  requestAnimationFrame(tick)
}
init().catch((e) => {
  console.error(e)
  put('loading', '<b>Unable to load the simulation</b><a href="./">Reload the network</a>')
})
