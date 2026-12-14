import {
  BusFront,
  Shuffle,
  MapPin,
  ChevronRight,
  SlidersHorizontal,
  ArrowUpRight,
  X,
  Focus,
  Download,
  Copy,
  Play,
  CheckCheck,
  Layers,
  Plus,
  Minus,
  List,
  ChevronDown,
} from 'lucide'
import { railLinks } from './incident.js'

const names = { before: 'Wait', rerouted: 'Reroute', after: 'Add buses' }
const locationName = (id) =>
  ({
    '12TH': '12th St Oakland',
    '19TH': '19th St Oakland',
    CIVC: 'Civic Center',
    '24TH': '24th St',
    '16TH': '16th St',
    MONT: 'Montgomery',
    POWL: 'Powell St',
    PHIL: 'Pleasant Hill',
    BERY: 'Berryessa',
    WDUB: 'West Dublin',
    DUBL: 'Dublin',
    NCON: 'North Concord',
    SFIA: 'SFO',
    OAKL: 'Oakland Airport',
    PLZA: 'El Cerrito Plaza',
    DELN: 'El Cerrito Norte',
  })[id]

function plot(curves, focus, at, clear, end, large = false) {
  const w = large ? 550 : 275,
    h = large ? 106 : 52
  const peak = Math.max(1, ...curves.before, ...curves.rerouted, ...curves.after)
  const x = (i) => (i * w) / (end - at)
  const y = (v) => h - 2 - ((h - 5) * v) / peak
  const keys = Object.keys(names)
    .filter((s) => s !== focus)
    .concat(focus)
  return `<svg class="lossPlot" aria-label="Passengers past scheduled arrival by minute" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <rect x="0" width="${x(clear - at)}" height="${h}" fill="#ffffff0b"/>
      <path d="M${x(clear - at)} 0V${h}" stroke="#ffffff49" stroke-dasharray="2 3"/>
      ${keys.map((key) => `<polyline points="${Array.from(curves[key].slice(0, end - at + 1), (v, i) => x(i).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')}" stroke-linejoin="round" fill="none" class="${key} ${key === focus ? 'current' : ''}" />`).join('')}
    </svg>`
}
export function controls({ network, btn, iconBtn, svg, stop, time, nice, dialog, put, $, esc }) {
  const label = (id) => esc(locationName(id) || stop(id))
  const title = (s) => `${label(s.a)} <span>↔</span> ${label(s.b)}`
  const count = (n) => nice(Math.round(n))
  const hours = (minutes) => (minutes >= 60 ? count(minutes / 60) + ' hr' : count(minutes) + ' min')
  function entry() {
    return `<div class="entrypoint cityEntry">
      ${btn('simulate', svg(Shuffle, 17) + 'Run simulation' + svg(Play, 15), 'night', 'Run a random track disruption')}
      <div class="labActions">${btn('selectTrack', svg(MapPin, 14) + 'Pick a track', 'exploreBtn')}${btn('choose', svg(Layers, 14) + 'Scenarios', 'exploreBtn')}</div>
    </div>`
  }
  function selecting() {
    return `<div class="liveTools selectTrack"><div class="bar"><strong>Pick a stretch of track</strong>${iconBtn('unpick', X, 'Cancel selection')}</div>
      ${btn('browse', svg(List, 16) + 'All rail links' + svg(ChevronRight, 15), 'listLink')}</div>`
  }
  function options(minute, config = {}, station = null) {
    const at = Math.min(1590, config.at ?? Math.floor(minute))
    const duration = config.duration ?? 45,
      fleet = config.fleet ?? 6
    const links = railLinks(network, at, duration)
      .filter((s) => !station || s.a === station || s.b === station)
      .sort((a, b) => b.passengers - a.passengers)
    if (!links.length) return
    const selected =
      links.find((s) => (s.a === config.a && s.b === config.b) || (s.a === config.b && s.b === config.a)) ??
      links[0]
    const field = (
      id,
      name,
      min,
      max,
      value,
      step = 1,
    ) => `<label class="inputLabel">${name}<output id="${id}Output"></output></label>
      <input id="${id}" class="railInput" type="range" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${name}">`
    dialog(
      'Suspend rail service',
      `<div class="runConfig"><label class="select">
      <select id="railEdge" aria-label="Track segment">${links.map((s) => `<option value="${s.key}" ${s === selected ? 'selected' : ''}>${label(s.a)} ↔ ${label(s.b)}</option>`).join('')}</select>${svg(ChevronDown, 14)}</label>
      ${field('onset', 'Start', 450, 1590, at)}
      ${field('duration', 'Closure', 5, 90, duration)}
      ${field('fleet', 'Buses available', 0, 24, fleet, 2)}
      <div id="exposure"></div>${btn('runBlock', 'Run simulation' + svg(Play, 15), 'primary')}
    </div>`,
    )
    updateConfig()
  }
  function readConfig() {
    const [a, b] = $('railEdge').value.split('-')
    return {
      type: 'block',
      a,
      b,
      at: +$('onset').value,
      duration: +$('duration').value,
      fleet: +$('fleet').value,
      transfer: 1,
      seed: 42,
    }
  }
  function updateConfig() {
    const s = readConfig()
    const link = railLinks(network, s.at, s.duration).find((l) => l.a === s.a && l.b === s.b)
    for (const [id, value] of [
      ['onset', time(s.at)],
      ['duration', s.duration + ' min'],
      ['fleet', s.fleet],
    ]) {
      const input = $(id)
      input.style.setProperty('--p', ((input.value - input.min) * 100) / (input.max - input.min) + '%')
      input.setAttribute('aria-valuetext', String(value))
      $(id + 'Output').textContent = value
    }
    $('exposure').textContent = link.trains
      ? `${nice(link.passengers)} scheduled rider crossings · ${link.trains} ${link.trains === 1 ? 'train' : 'trains'}`
      : 'No trains scheduled in this interval.'
  }

  function scene(run) {
    const { plan, stats, phase } = run
    const s = plan.scenario
    const peak = Math.max(...stats.curves[phase])
    run.previous = null
    const showStranded = stats.before.stranded > 0
    const loss = (key) => (showStranded ? count(stats[key].stranded) : hours(stats[key].lost))
    put(
      'mode',
      `<div class="liveTools railCam">
       ${btn('recenter', svg(Focus, 16) + 'Incident', 'back')}
       ${btn('cameras', svg(MapPin, 15) + 'Cameras', 'back')}
       ${btn('selectTrack', svg(SlidersHorizontal, 15) + 'Pick track', 'back')}
      </div>`,
    )
    put(
      'impact',
      `<div class="liveStatus">
        <div class="stateLine"><i id="signal"></i><span id="stateText">Rail service</span></div>
        <h1 id="holdCount"></h1>
        <div class="incidentSub" id="incSub"></div>
        <div id="queueList"></div>
        <div id="runOutcome"></div>
      </div>`,
    )
    put(
      'dock',
      `<section class="liveTools runDesk">
      <div class="bar runHead">
        ${btn('tune', title(s) + svg(ChevronDown, 15), 'linkName', 'Change the incident')}
        ${iconBtn('endRun', X, 'Return to city')}
      </div>
      <div class="eventInfo">${time(s.at)} – ${time(stats.clear)} · ${s.duration} min closure</div>
      <div class="compareLabel">${showStranded ? 'Riders without a route' : 'Total passenger delay'}</div>
      <div class="strategy" role="group" aria-label="Compare responses">${Object.entries(names)
        .map(([k, name]) =>
          btn(
            'strategy-' + k,
            name + '<strong>' + loss(k) + '</strong>',
            k === phase ? 'current' : '',
            '',
            `aria-pressed="${k === phase}"`,
          ),
        )
        .join('')}</div>
      <div class="budgetRow"><span>${svg(BusFront, 16)} Buses available</span><div class="stepper">
        ${btn('buses-less', svg(Minus, 15), '', 'Remove two buses', s.fleet === 0 ? 'disabled' : '')}<b id="stock">${s.fleet}</b>${btn('buses-more', svg(Plus, 15), '', 'Add two buses', s.fleet === 24 ? 'disabled' : '')}
      </div></div>
      <div class="runGraph"><div class="chartTitle">Overdue now <strong id="liveLate">0</strong><small>Peak ${count(peak)}</small></div>
      <div class="plotFrame">${plot(stats.curves, phase, s.at, stats.clear, stats.end)}<i id="plotNow"></i></div>
      </div>
      <div class="reportLine">${btn('impactReport', 'Compare outcomes' + svg(ArrowUpRight, 16), 'reportBtn')}
       ${btn('simulate', svg(Shuffle, 16) + 'New run', 'back', 'Another random disruption')}</div>
      </section>`,
    )
  }
  function advance(run, minute) {
    const { plan, stats, phase } = run
    const s = plan.scenario
    const position = Math.min(1, Math.max(0, (minute - s.at) / (stats.end - s.at)))
    $('plotNow').style.left = 100 * position + '%'
    const mark = Math.floor(minute)
    if (run.previous === mark) return
    run.previous = mark
    const now = stats.current(mark)
    const queued = now.queued.length
    const active = minute >= s.at && minute < stats.clear
    const upcoming = minute < s.at
    const complete = minute >= stats.recovery
    const remaining = Math.ceil(stats.clear - minute)
    const line = upcoming
      ? 'Scheduled service'
      : active
        ? `Track closed · ${remaining} min left`
        : complete
          ? 'Track open'
          : 'Track open · Queue clearing'
    if ($('stateText')) {
      $('stateText').textContent = line
      $('signal').classList.toggle('clear', !active)
      const arrived = plan.delayed.length
      const message = complete
        ? arrived === 1
          ? 'train delayed'
          : 'trains delayed'
        : queued === 1
          ? 'train waiting'
          : 'trains waiting'
      const heading = `<span>${complete ? arrived : queued}</span><em>${message}</em>`
      if ($('holdCount').innerHTML !== heading) put('holdCount', heading)
      const queue = [s.a, s.b].map((id) => [id, now.queued.filter((d) => d.station === id)])
      const trains = queue
        .map(
          ([id, list]) =>
            `<div title="${list.length} waiting at ${label(id)}"><span>${label(id)}</span><div>${list.map(() => '<i></i>').join('')}</div><b>${list.length}</b></div>`,
        )
        .join('')
      const ended =
        phase === 'before'
          ? `${nice(stats.before.late)} late arrivals forecast`
          : `${hours(phase === 'after' ? stats.saved : stats.rerouteSaved)} of rider time saved`
      const subtitle = active || !complete ? `${count(plan.before.total)} riders affected` : ended
      $('incSub').textContent = subtitle
      const bus = plan.bridge
      $('runOutcome').textContent =
        phase === 'after' && bus.vehicles
          ? `${bus.vehicles} buses · ${count(stats.onboard)} shuttle riders`
          : phase === 'rerouted'
            ? 'Alternate routes · No shuttles'
            : phase === 'before'
              ? 'Waiting for delayed trains'
              : 'No shuttles'
      put('queueList', complete ? '' : trains)
      $('liveLate').textContent = count(now[phase])
    }
  }
  function report(run) {
    const { plan, stats, phase } = run
    const s = plan.scenario
    const row = (key) =>
      `<tr class="${key} ${phase === key ? 'chosen' : ''}"><td><i></i>${names[key]}</td><td>${nice(stats[key].late)}</td><td>${nice(stats[key].stranded)}</td><td>${hours(stats[key].lost)}</td></tr>`
    const overview = stats.people
      ? `${nice(stats.people)} ${stats.people === 1 ? 'rider arrives' : 'riders arrive'} sooner`
      : stats.restored
        ? `${nice(stats.restored)} ${stats.restored === 1 ? 'rider regains a route' : 'riders regain a route'}`
        : 'No earlier arrivals'
    dialog(
      title(s),
      `<div class="incidentReport">
      <small>${time(s.at)} – ${time(stats.clear)} · ${plan.delayed.length} trains held · ${nice(plan.before.total)} riders affected</small>
      <h2>${overview}</h2>
      <p>${hours(stats.saved)} saved across completed trips compared with waiting. ${stats.restored ? `${nice(stats.restored)} more riders reach their destination.` : ''}</p>
      <div class="fullPlot">${plot(stats.curves, phase, s.at, stats.clear, stats.end, true)}<small><span>${time(s.at)}</span><span>Overdue arrivals</span><span>${time(stats.end)}</span></small></div>
      <table><thead><tr><th>Response</th><th>Late</th><th>No route</th><th>Time lost</th></tr></thead><tbody>${Object.keys(names).map(row).join('')}</tbody></table>
      <p>${plan.bridge.vehicles ? `${plan.bridge.vehicles} buses · every ${plan.bridge.headway} min · ${nice(stats.onboard)} riders. ${hours(stats.busSaved)} saved over rerouting alone.` : 'No replacement buses in this run.'}</p>
      ${stats.riders.length ? btn('manifest', svg(List, 16) + 'Rider itineraries' + svg(ChevronRight, 15), 'listLink') : ''}
      ${btn('runProof', svg(CheckCheck, 16) + 'Timetable checks' + svg(ChevronRight, 15), 'listLink')}
      <div class="reportLine">${btn('runCopy', svg(Copy, 14) + 'Copy replay link', 'back')}${btn('incidentZip', svg(Download, 15) + 'Dispatch ZIP', 'primary', 'Download incident report, trips and GTFS', plan.checks.every((c) => c.ok) ? '' : 'disabled')}</div>
      <small>Simulation · Exports include reroutes and the selected bus fleet. Vehicle capacities and crews are unverified.</small>
      </div>`,
    )
  }
  function manifest(run, selected = '') {
    const { riders } = run.stats
    const stops = [...new Set(riders.map((p) => p.to))].sort((a, b) => stop(a).localeCompare(stop(b)))
    dialog(
      'Rider itineraries',
      `<div class="manifest"><div class="bar">${btn('impactReport', '← Outcomes', 'back')}
       <label class="select"><select aria-label="Destination" id="destination"><option value="">All destinations</option>${stops.map((id) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${label(id)}</option>`).join('')}</select>${svg(ChevronDown, 15)}</label></div>
       <div id="passengerList"></div></div>`,
    )
    passengers(run, selected)
  }
  function passengers(run, destination) {
    const list = run.stats.riders.filter((p) => !destination || destination === p.to)
    const timeOrDash = (value) => (value === null ? '—' : time(value))
    put(
      'passengerList',
      `<div class="lineCols"><span>${nice(list.length)} riders</span><span>Wait</span><span>With plan</span></div>${list.map((p) => btn('trip-' + p.id.slice(6), `<span>${label(p.from)} → ${label(p.to)}<small>Rider ${p.id.slice(6)} ${p.usesBus ? ' · Shuttle' : ''}</small></span><span>${timeOrDash(p.first)}</span><strong>${timeOrDash(p.revised)}</strong>`, 'lineCols')).join('')}`,
    )
  }
  return {
    entry,
    selecting,
    options,
    scene,
    advance,
    report,
    manifest,
    passengers,
    readConfig,
    updateConfig,
    title,
    label,
  }
}
