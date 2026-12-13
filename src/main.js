import '@fontsource/ibm-plex-mono/latin-400.css'
import './style.css'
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
  CircleUserRound,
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
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
const defaultCase = { type: 'delay', station: '24TH', delay: 12, transfer: 1, cut: 20, seed: 42 }
const cases = {
  delay: ['Last train delay', TrainFront, 'A late train misses the last replacement bus.'],
  closure: ['Station closure', Ban, 'Remove all boarding and alighting at one station.'],
  elevator: ['Elevator outage', Accessibility, 'Test a step-free detour around a closed platform.'],
  fleet: ['Bus shortage', BusFront, 'Reduce the number of replacement bus trips.'],
}
let traces = []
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
  if (page === 'riders' && r) {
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
  put(
    'nav',
    [
      ['map', MapIcon, 'Network'],
      ['riders', Users, 'Riders'],
      ['log', ClipboardList, 'Dispatch log'],
    ]
      .map(([id, icon, label]) =>
        btn(
          id,
          svg(icon) + `<span>${label}</span>`,
          page === id ? 'selected' : '',
          label,
          `aria-pressed="${page === id}"`,
        ),
      )
      .join(''),
  )
  put(
    'right',
    `<span class="sim"><i></i>Simulation</span>${iconBtn('help', CircleHelp, 'How Metropolis works')}${btn('export', svg(Download, 16) + '<span>Export</span>', 'secondary', 'Export recovery plan')}`,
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
    ? 'Track work replaces trains with buses from 24th Street to Daly City. Will the last riders make the connection?'
    : type === 'fleet'
      ? 'Cut the last bus trips of the day, then redistribute the same reduced service to protect connections.'
      : type === 'closure'
        ? 'No one can board or exit here. Trains can pass through. Test a street shuttle to nearby stops.'
        : 'Assume every affected rider needs step-free access. Keep existing curb buses and test a shuttle around the rail platform.'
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
    ${impactText}</div>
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
    ${pending ? `<p class="warn">${nice(pending)} riders still have no route. Further service is needed.</p>` : ''}
    <p class="fine">${applied ? 'Applied in this simulation only. No agency service has changed.' : delay() ? `Review crew availability and the ${scenario.transfer}-minute transfers before real dispatch.` : 'Vehicle capacity, crew availability and street access require field review.'}</p>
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
    ${row(Layers, 'Vercel Board', `${esc(e.board.channel)}<br>Task claimed → replay → review.`)}
    ${row(SquareTerminal, 'Factory Droid', esc(e.report.headline) + '. Tested both final buses.')}
    ${row(ShieldCheck, 'Vercel Sandbox', `${nice(e.tested)} alternatives · ${nice(e.totalRows)} stop times checked · ${e.changedRows} changed`)}
    ${row(PersonStanding, 'Dispatcher review', 'Confirm crews, vehicles and actual transfer times.', 'human')}
    </div>
    ${btn('proof', svg(ListChecks, 16) + 'Inspect run and IDs' + svg(ChevronRight, 15), 'listLink')}`
    : `<h2>Local simulation</h2><p>This input runs in your browser. No saved agent run matches these settings.</p>${actions()}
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
function timeline() {
  const events =
    page === 'riders' && rider()
      ? rider()[phase].flatMap((l) => [l.depart, l.arrive])
      : delay()
        ? [
            1519 + scenario.delay,
            1526 + (isAfter() ? plan.holds[0].minutes : 0),
            1547 + (isAfter() ? plan.holds[1].minutes : 0),
          ]
        : []
  const ticks = Array.from(
    { length: 7 },
    (_, i) =>
      `<span>${time(Math.round(start + ((end - start) * i) / 6), delay() || page === 'riders')}</span>`,
  ).join('')
  put(
    'time',
    `<div id="transport">${pl()}</div><div class="clock"><strong id="clock"></strong><small>${delay() ? 'Nov 16' : 'Nov 15–16'} · PT</small></div>
    <div class="scrub">
    <div class="ticks">${ticks}</div>
    <div class="rail">${Array.from(new Set(events))
      .map((m) => `<i title="${time(m)}" style="left:${(100 * (m - start)) / (end - start)}%"></i>`)
      .join('')}</div>
    <input type="range" id="seek" aria-label="Replay time" min="${start}" max="${end}" step="0.01" value="${minute}"></div>
    ${btn('speed', speed + '×', 'speed', 'Change playback speed')}${iconBtn('replay', RotateCcw, 'Replay from start', 'rewind')}`,
  )
  updateTime()
}
function updateTime() {
  map.setTime(minute)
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
        leg
          ? minute >= leg.depart && minute < leg.arrive
          : minute >= (list.at(-1)?.arrive ?? rider().ready),
      )
    })
}
function play(active) {
  playing = active
  if (active && minute >= end) minute = start
  put('transport', pl())
}
function tick(t) {
  if (playing && !document.hidden && !$('dialog').open) {
    minute += (clamp(t - last, 0, 100) * speed) / 60000
    if (minute >= end) {
      if (page === 'riders') {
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
  map.setPlan(plan, scenario, phase)
  masthead()
  impact()
  panel()
  tools()
  timeline()
}
function follow(index = riderIndex) {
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
    'Choose a scenario',
    `<p>Each change replays the same Sunday service.</p>
   ${Object.entries(cases)
     .map(([k, [name, icon, detail]]) =>
       btn(
         'type-' + k,
         row(icon, name, detail) + svg(k === scenario.type ? Check : ChevronRight, 18),
         'choice',
       ),
     )
     .join('')}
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
    .map((c) =>
      row(c.ok ? CircleCheck : TriangleAlert, esc(c.label), esc(c.detail), c.ok ? 'pass' : 'human'),
    )
    .join('')
}
function showChecks() {
  const experiment = delay()
    ? `<section class="experiment">
    <div class="bar"><h3>Test a different hold</h3>${btn('optimum', 'Use plan', 'back')}</div>
    <small>Try removing one minute. The exported plan stays the same.</small>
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
    ? 'The bus leaves before riders can board.'
    : times.missedTrain
      ? 'The bus makes it. The last train leaves too soon.'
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
    'Dispatch evidence',
    `<p>Recorded ${new Date(e.generatedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} PT. The browser verifies the saved proposal and independently recomputes both holds.</p>
  <h3>Vercel Board · ${esc(e.board.channel)}</h3>${traceView(e)}
  <h3>Factory Droid</h3><p>${esc(e.report.brief)}</p><small>${esc(e.factory.model)} · ${e.factory.trials.length} trials</small><code>${esc(e.factory.sessionId)}</code>
  <h3>Vercel Sandbox</h3><code>${esc(e.sandbox.id)}</code>${checks(e.checks)}
  <p>${esc(e.report.caveat)} Applying a preview here leaves the Board review pending.</p>
  ${primary('Download run receipt', 'receipt', Download)}`,
  )
}
function showExport() {
  dialog(
    'Export recovery plan',
    `<p>${cases[scenario.type][0]} · ${nice(plan.before.stranded)} → ${nice(plan.after.stranded)} stranded</p>
   ${actions()}<h3>Dispatch pack</h3>
   <p>Print-ready dispatch memo, driver timetable, all rider itineraries, assumptions, ${evidence ? 'run receipt and' : 'and'} a reimportable GTFS schedule.</p>
   <div class="note">${svg(ShieldCheck, 18)}<div>Simulation only. No service changes will be published. ${stage === 2 ? 'Reviewed in this browser.' : 'Draft for review.'}</div></div>
   ${primary('Download ZIP', 'zip', FileArchive, !checksPass())}
   ${btn('gtfs', svg(FileDown, 16) + 'GTFS schedule only', 'textButton', '', !checksPass() ? 'disabled' : '')}`,
  )
}
function help() {
  dialog(
    'About Metropolis',
    `<p>What if a dispatcher could test a service disruption against every affected journey, then hand a checked timetable to the next shift?</p>
  <h3>Try the last train</h3><p>Change the delay, find a recovery plan, then follow Maya. Compare both timetables, inspect the dispatch log and export a simulation package. Select a station to test its closure. Drag to pan, scroll to zoom, shift-drag to rotate. Space pauses playback.</p>
  <h3>What counts as stranded?</h3><p>A modeled rider has no complete route left that day. Counts reflect affected journeys only. We combine <a href="https://www.bart.gov/news/articles/2026/news20261015" target="_blank" rel="noopener">BART’s November 15, 2026 track work</a> and <a href="https://www.bart.gov/schedules/developers/gtfs" target="_blank" rel="noopener">published schedule</a> with <a href="https://www.bart.gov/about/reports/ridership" target="_blank" rel="noopener">November 16, 2025 exit counts</a>.</p>
  <p>We assign 29 late-night journeys to the last train as a stress test. The other scenarios use 66,137 modeled exits. Names, delays, vehicle positions and street shuttles are simulated. Capacity, crew limits and curb accessibility need independent review.</p>
  <h3>What runs here?</h3><p>Two saved Factory Droid proposals went through Vercel Board and Vercel Sandbox. The browser checks their fingerprints and reroutes locally for every edit. Map lights are illustrative. <a href="/maps/credits.html" target="_blank" rel="noopener">Map credits ↗</a></p>
  <h3>Project contributors</h3><p>Kian Kyars and Ivar Åkerholm · <a href="https://github.com/kiankyars/metropolis" target="_blank" rel="noopener">GitHub ↗</a></p>`,
  )
}
async function showPass() {
  if (!rider()) return
  const url = linkFor(location.origin, scenario, riderIndex)
  const qr = await QRCode.toDataURL(url, {
    width: 520,
    margin: 3,
    color: { dark: '#07131d', light: '#ffffff' },
    errorCorrectionLevel: 'M',
  })
  dialog(
    rider().name + '’s rider pass',
    `<p>Scan to open the revised itinerary on a phone. This link recreates the simulation without a login.</p>
    <a class="codeBox" href="${esc(url)}" target="_blank" rel="noopener"><img alt="Scan to open this rider pass" width="232" height="232" src="${qr}"></a>
    <div class="ticketRoute">${esc(stop(rider().from))} → ${esc(stop(rider().to))}</div>
    <a id="passLink" class="primary openPass" href="${esc(url)}" target="_blank" rel="noopener">Open rider pass ${svg(ArrowRight, 17)}</a>
    ${btn('copy', svg(Copy, 16) + 'Copy pass link', 'textButton')}`,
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
      'proof',
      'help',
      'export',
      'choose',
      'checks',
      'copy',
      'express',
      'local',
      'optimum',
    ].includes(command)
  )
    $('dialog').close()
  switch (command) {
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
      map.reset()
      break
    case 'rotate':
      map.orbit(0.52)
      break
    case 'fit':
      map.fit()
      break
    case 'clean':
      compact = !compact
      $('app').classList.toggle('minimal', compact)
      break
    case 'play':
    case 'pause':
      play(!playing)
      break
    case 'replay':
      minute = start
      play(true)
      updateTime()
      break
    case 'speed': {
      const rates = [1, 30, 90, 180, 600, 1800]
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
    if (e.key === 'Escape' && compact) action('clean')
    if (e.code === 'Space' && !e.target.closest('button,select,input,a')) {
      e.preventDefault()
      play(!playing)
    }
  })
  document.addEventListener('input', ({ target: t }) => {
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
  const params = readLink(location.search, network)
  if (params.pass !== null) {
    const { renderPass } = await import('./pass.js')
    scenario = { ...defaultCase, ...params.scenario }
    run()
    const r = plan.riders[params.pass]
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
  const [scene, proofs] = await Promise.all([
    import('./map.js').then(({ createMap }) =>
      createMap($('map'), network, {
        onStation: showStation,
        onRider: (id) =>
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
  configure(params.scenario)
  events()
  $('loading').remove()
  requestAnimationFrame(tick)
}
init().catch((e) => {
  console.error(e)
  put('loading', '<b>Unable to load the simulation</b><a href="./">Reload the network</a>')
})
