import './map.css'
import { solarLight } from './sky-daylight.js'
import { incidentLayer, nearestLink, linkView } from './incident-layer.js'
import { createCrowd } from './crowd.js'
import { cameras, viewpoint, travel, shortest } from './cameras.js'
import { point, clamp, along, makeNetwork } from './map-geo'
import { createScene } from './map-scene'

const names = {
  EMBR: 'Embarcadero',
  MONT: 'Montgomery',
  POWL: 'Powell St',
  CIVC: 'Civic Center',
  '16TH': '16th St / Mission',
  '24TH': '24th St / Mission',
  '19TH': '19th St Oakland',
  '12TH': '12th St Oakland',
  SFIA: 'SFO Airport',
  OAKL: 'Oakland Airport',
  BERY: 'Berryessa',
  SSAN: 'South San Francisco',
}
const priority = [
  '24TH',
  'DALY',
  'EMBR',
  '16TH',
  'GLEN',
  'BALB',
  'WOAK',
  'MCAR',
  '12TH',
  'MLBR',
  'SFIA',
  'DBRK',
  'RICH',
  'BERY',
  'DUBL',
  'ANTC',
  'BAYF',
]
const leftSide = [
  'CIVC',
  'MONT',
  '16TH',
  'GLEN',
  'COLM',
  'SSAN',
  'SBRN',
  '19TH',
  'DBRK',
  'NBRK',
  'BAYF',
  'MLBR',
  'SANL',
  'HAYW',
]
const district = [
  ['SAN FRANCISCO', -122.458, 37.768, 5, 20],
  ['SAN FRANCISCO BAY', -122.344, 37.75, 6, 27],
  ['GOLDEN GATE PARK', -122.48, 37.769, 2, 7],
  ['THE PRESIDIO', -122.461, 37.797, 3, 12],
  ['SUNSET', -122.489, 37.75, 3, 9],
  ['NOE VALLEY', -122.437, 37.747, 2, 7],
  ['POTRERO HILL', -122.399, 37.761, 2, 8],
  ['DOGPATCH', -122.388, 37.76, 0.5, 4],
  ['MISSION BAY', -122.389, 37.772, 0.8, 5],
  ['FINANCIAL DISTRICT', -122.401, 37.795, 0.8, 5],
  ['NORTH BEACH', -122.412, 37.802, 0.8, 5],
  ['TWIN PEAKS', -122.45, 37.751, 2, 8],
  ['SAUSALITO', -122.48, 37.86, 7, 35],
  ['OAKLAND', -122.23, 37.811, 7, 36],
  ['ALAMEDA', -122.25, 37.764, 7, 25],
  ['SAN BRUNO MTN', -122.431, 37.686, 2, 16],
  ['PACIFIC OCEAN', -122.59, 37.71, 10, 80],
  ['SAN FRANCISCO', -122.51, 37.77, 20, 100],
  ['SAN FRANCISCO BAY', -122.263, 37.64, 27, 110],
  ['MOUNT DIABLO', -121.915, 37.883, 16, 96],
  ['SAN JOSE', -121.903, 37.323, 19, 110],
].map(([name, lon, lat, lo, hi]) => ({ name, p: point(lon, lat), lo, hi }))

const aqua = '#59f4cf',
  ice = '#a3fff4',
  amber = '#ffb865',
  red = '#ff7052',
  blue = '#70d8ff'
const pinned = new Set(['2096728', '2098132', '2096771'])
const circle = (ctx, x, y, r, c, stroke = 0) => {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  if (stroke) {
    ctx.strokeStyle = c
    ctx.lineWidth = stroke
    ctx.stroke()
  } else {
    ctx.fillStyle = c
    ctx.fill()
  }
}
function light(color) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'white')
  g.addColorStop(0.12, color)
  g.addColorStop(0.34, color + '55')
  g.addColorStop(1, color + '00')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return canvas
}
function dotsAt(p, project) {
  const result = new Path2D()
  let prev
  for (const v of p.points) {
    const [x, y] = project(v)
    if (!Number.isFinite(x + y)) {
      prev = null
      continue
    }
    if (!prev || Math.abs(prev[0] - x) > 5000 || Math.abs(prev[1] - y) > 5000) result.moveTo(x, y)
    else result.lineTo(x, y)
    prev = [x, y]
  }
  return result
}

function route(ctx, line, color, size = 3, dashed = false) {
  ctx.save()
  ctx.lineJoin = ctx.lineCap = 'round'
  if (dashed) ctx.setLineDash([7, 7])
  for (const [width, stroke] of [
    [size + 5, '#02101fa8'],
    [size + 13, color + '18'],
    [size + 5, color + '39'],
    [size, color],
    [0.85, '#f5fffbbe'],
  ]) {
    ctx.lineWidth = width
    ctx.strokeStyle = stroke
    ctx.stroke(line)
  }
  ctx.restore()
}

function initial(screen) {
  const { w, h, available } = screen
  const mobile = w < 760
  return {
    x: mobile ? -0.67 : -0.87,
    z: mobile ? 1.15 : 0.72,
    angle: mobile ? -0.22 : 0.132,
    pitch: mobile ? 0.88 : 0.94,
    span: mobile ? Math.max(17, (8.1 * h) / available) : Math.max(10.25, (10.7 * h) / available),
  }
}
function projection(w, h, cityView = false) {
  if (cityView)
    return {
      w,
      h,
      dpr: Math.min(1.6, window.devicePixelRatio || 1),
      available: w - 22,
      cx: w * 0.5,
      cy: h * (w < 760 ? 0.54 : 0.602),
    }
  const side = w < 760 ? 0 : w < 1050 ? 292 : 350
  const available = w - side
  return {
    w,
    h,
    dpr: Math.min(2, window.devicePixelRatio || 1),
    available,
    cx: available / 2 + (w < 760 ? -7 : 20),
    cy: w < 760 ? (104 + Math.max(h * 0.54, h - 360)) / 2 - 9 : h * 0.48,
  }
}
function hits(a, b) {
  return a[0] < b[2] + 6 && a[2] > b[0] - 6 && a[1] < b[3] + 4 && a[3] > b[1] - 4
}
function consist(ctx, xy, q, bus, active, color, zoom) {
  const angle = Math.atan2(q[1] - xy[1], q[0] - xy[0])
  const unit = Math.min(1.55, zoom) * (active ? 1 : 0.76)
  ctx.save()
  ctx.translate(xy[0], xy[1])
  ctx.rotate(angle)
  ctx.scale(unit, unit)
  ctx.lineWidth = 1.6
  ctx.strokeStyle = '#040e17'
  const n = bus ? 1 : 4
  for (let k = 0; k < n; k++) {
    const x = (k - (n - 1) * 0.5) * (bus ? 11 : 10.3)
    ctx.beginPath()
    ctx.roundRect(x - 4.6, -1.9, bus ? 12 : 9.6, 4, 1.3)
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fill()
    ctx.fillStyle = '#ecffff'
    ctx.fillRect(x - 4, -1.7, bus ? 10 : 8, 1.6)
    ctx.fillStyle = '#06212f'
    for (let j = 0; j < 4; j++) ctx.fillRect(x + j * 1.98 - 3.3, 0.24, 1.45, 1.16)
  }
  ctx.restore()
}
function vehicle(ctx, xy, q, bus, active, color) {
  const [x, y] = xy
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.atan2(q[1] - y, q[0] - x))
  const r = active ? 4 : 2.7
  const length = r * (bus ? 3.9 : 6)
  ctx.beginPath()
  ctx.roundRect(-length / 2, -r, length, 2 * r, r * 0.79)
  ctx.shadowBlur = 10
  ctx.shadowColor = color
  ctx.lineWidth = 2
  ctx.strokeStyle = '#03111f'
  ctx.stroke()
  ctx.fillStyle = '#fbfffe'
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = bus ? '#985320' : '#167b80'
  const n = bus ? 2 : 3
  for (let i = 0; i < n; i++)
    ctx.fillRect(-length / 2 + 2 + (i * (length - 3)) / n, -r * 0.55, (length - 3) / n - 1, r * 1.1)
  ctx.restore()
}

export async function createMap(container, network, { onStation, onRider, onPick, onCamera, onLink } = {}) {
  const geometry = makeNetwork(network)
  const { stops } = geometry
  let block = null,
    focus = null,
    selecting = false,
    hover = null
  let panorama = false,
    drift = false,
    shot = 0,
    flight = null,
    userRider = null,
    crowdVisible = true
  let crowd,
    paused = false,
    story = false,
    risk = null,
    metric = 'before'
  const motionOk = !matchMedia('(prefers-reduced-motion: reduce)').matches
  const initCrowd = () => (crowd ??= createCrowd(network, geometry))
  const viewOf = (n) => viewpoint(n, screen)
  function fly(next, seconds = 1.8, instant = false) {
    target = { ...next, angle: shortest(view.angle, next.angle) }
    if (!motionOk || instant) {
      view = { ...next }
      flight = null
    } else flight = { duration: seconds, time: 0, path: travel(view, next, seconds) }
    dirty = true
  }
  function focusLink(a, b, instant = false) {
    if (!geometry.edges.some((e) => !e.gap && e.key === geometry.key(a, b))) return false
    story = follow = home = false
    panorama = true
    stationId = rider = riderId = userRider = null
    drift = motionOk
    root.classList.add('panorama')
    focus = null
    resize()
    fly(linkView(geometry, height, screen, a, b), 1.95, instant)
    focus = { a, b, angle: target.angle, elapsed: 0 }
    return true
  }
  function showCity(n = 0, instant = false) {
    focus = null
    story = false
    panorama = true
    stationId = rider = riderId = userRider = null
    follow = home = false
    drift = motionOk
    shot = n
    resize()
    fly(viewOf(shot), 2.4, instant)
    root.classList.add('panorama')
  }
  function zone() {
    if (!panorama) return
    follow = false
    focus = null
    story = panorama = drift = false
    userRider = riderId = rider = null
    root.classList.remove('panorama')
    resize()
    fly(initial(screen), 1.8)
  }
  const root = document.createElement('div')
  root.className = 'metro-map'
  root.setAttribute(
    'aria-label',
    'Interactive BART network. Drag to move, shift-drag to rotate, and scroll to zoom.',
  )
  root.innerHTML =
    '<canvas class="metro-base"></canvas><div class="metro-shade"></div><canvas class="metro-rail"></canvas><canvas class="metro-motion"></canvas><a class="metro-attribution" href="/maps/credits.html" target="_blank" rel="noopener">© OpenStreetMap · Map credits</a>'
  container.append(root)
  const [ground, rail, fx] = root.querySelectorAll('canvas')
  const ctx = rail.getContext('2d'),
    live = fx.getContext('2d')
  const city = await createScene(ground)
  const { project, height } = city
  const bulbs = [light('#ffbf74'), light('#a9dbff'), light('#ff715a'), light(aqua), light('#fffbd4')]
  const elements = network.stations.map((s) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'metro-stop'
    button.dataset.station = s.id
    button.setAttribute('aria-label', s.name)
    const label = document.createElement('span')
    label.innerHTML = '<b></b><em></em>'
    const name = names[s.id] || s.name.split(' / ')[0]
    label.firstChild.textContent = name
    button.append(label)
    button.addEventListener('click', () => onStation?.(s.id))
    root.append(button)
    return {
      id: s.id,
      button,
      label,
      name,
      p: stops[s.id],
      priority: priority.includes(s.id) ? priority.indexOf(s.id) : 50,
    }
  })
  const person = document.createElement('button')
  person.hidden = true
  person.type = 'button'
  person.className = 'metro-person'
  person.addEventListener('click', () => {
    if (story) return
    if (userRider) onPick?.(userRider)
    else if (rider) onRider?.(rider.id)
  })
  root.append(person)

  let plan = null,
    scenario = {},
    phase = 'normal',
    time = 1516,
    trips = network.trips
  let rider = null,
    riderId = null,
    stationId = null,
    follow = false,
    home = true
  let screen,
    view,
    target,
    frame = 0,
    prev = 0,
    lastMotion = 0,
    dirty = true,
    pins = [],
    vehicleHits = []
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const isAlert = () => phase === 'before' || plan?.times?.missedBus || plan?.times?.missedTrain
  const hub = () =>
    plan?.times
      ? plan.times.missedTrain
        ? 'DALY'
        : plan.times.missedBus
          ? '24TH'
          : null
      : ['closure', 'elevator'].includes(scenario.type)
        ? scenario.station
        : '24TH'

  function resize() {
    const w = Math.max(root.clientWidth, 1),
      h = Math.max(root.clientHeight, 1)
    screen = projection(w, h, panorama)
    for (const [el, c] of [
      [rail, ctx],
      [fx, live],
    ]) {
      el.width = w * screen.dpr
      el.height = h * screen.dpr
      c.setTransform(screen.dpr, 0, 0, screen.dpr, 0, 0)
    }
    if (focus && !flight) {
      const next = linkView(geometry, height, screen, focus.a, focus.b)
      focus.angle = next.angle
      target = { ...next }
      view = { ...next }
    } else if (home) {
      view = initial(screen)
      target = { ...view }
    }
    dirty = true
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(root)

  function track() {
    if (!rider) return null
    if (userRider) {
      const pos = crowd?.position(userRider.id, time)
      if (pos) return pos
    }
    let point = stops[rider.from]
    const legs = rider[phase] || rider.before
    for (const leg of legs) {
      if (time < leg.depart) break
      if (time > leg.arrive) {
        point = stops[leg.to]
        continue
      }
      const t = trips.find((t) => t.id === leg.tripId)
      point = (t && geometry.onTrip(t, time)?.p) || point
      break
    }
    return point
  }

  function redraw() {
    const { w, h, available } = screen
    city.render(view, screen, time)
    ctx.clearRect(0, 0, w, h)
    const scale = clamp(11 / view.span, 0.52, 1.26)
    const routeStops = plan?.times ? new Set(plan.riders[0].after.flatMap((leg) => leg.stops)) : null
    const incident =
      !risk &&
      !!(
        story ||
        !panorama ||
        userRider?.affected ||
        (!story && ['closure', 'elevator'].includes(scenario.type))
      )
    const marker = incident && !block ? hub() : null
    const corridors = new Set()
    const itinerary = rider?.[phase] || rider?.before || []
    for (const leg of itinerary)
      if (leg.mode === 'train')
        for (let i = 1; i < leg.stops.length; i++) corridors.add(geometry.key(leg.stops[i - 1], leg.stops[i]))
    const main = new Path2D(),
      dim = new Path2D()
    for (const edge of geometry.edges) {
      if (edge.gap || (block?.key === edge.key && block.closed(time))) continue
      const line = dotsAt(edge.path, project)
      if (!rider || corridors.has(edge.key)) main.addPath(line)
      else dim.addPath(line)
    }
    if (rider) {
      ctx.globalAlpha = routeStops ? 0.095 : 0.42
      route(ctx, dim, blue, 1.6)
      ctx.globalAlpha = 1
    }
    if (panorama && !rider) {
      ctx.globalAlpha = selecting ? 1 : clamp(0.23 + (view.span - 3) * 0.055, 0.23, 0.86)
      route(ctx, main, '#3dd6e6', selecting ? 3.25 : 0.94)
      ctx.globalAlpha = 1
    } else route(ctx, main, aqua, (rider ? 3 : 2.55) * scale)
    if (selecting && hover) route(ctx, dotsAt(geometry.path(hover.a, hover.b), project), amber, 5)
    const busPath = geometry.path('24TH', 'DALY', 'bus')
    const isRepaired = phase === 'after'
    const busColor =
      isRepaired && !plan?.times?.missedBus && (scenario.type === 'delay' || scenario.type === 'fleet')
        ? aqua
        : amber
    if (panorama && !rider) ctx.globalAlpha = 0.54
    route(ctx, dotsAt(busPath, project), busColor, (panorama && !rider ? 1.15 : 2.9) * scale, true)
    ctx.globalAlpha = 1
    if (incident && isRepaired && plan?.links) {
      for (const link of plan.links) {
        const line = dotsAt(geometry.path(marker, link.id, 'bus'), project)
        route(ctx, line, amber, 3, true)
      }
    }

    pins = elements
      .map((s) => {
        const [x, y, depth = 0] = project(s.p)
        const selected = stationId === s.id
        const hold = incident && phase === 'after' && plan?.holds?.find((o) => o.at === s.id && o.minutes > 0)
        const affected = s.id === marker && phase !== 'normal'
        const endpoint = rider && [rider.to, rider.from].includes(s.id)
        const boundary = !risk && block?.endpoint(s.id)
        const active = selected || hold || affected || endpoint || boundary
        const value = risk?.get(s.id)?.[metric]
        const color = risk
          ? value == null
            ? '#617386'
            : value === 0
              ? aqua
              : metric === 'before'
                ? red
                : amber
          : boundary
            ? block.closed(time)
              ? red
              : aqua
            : affected && isAlert()
              ? red
              : active
                ? aqua
                : geometry.bridge.includes(s.id)
                  ? busColor
                  : ice
        const outside =
          !Number.isFinite(x + y) ||
          x < 1 ||
          x > w - 1 ||
          y < 1 ||
          y > h - 1 ||
          (routeStops && !routeStops.has(s.id) && !['24TH', 'DALY', 'MLBR'].includes(s.id)) ||
          (panorama && (depth > view.span * 3.5 || y < h * 0.26 || y > h - 78))
        s.button.hidden = outside
        return {
          ...s,
          x,
          y,
          active,
          color,
          hold,
          affected,
          boundary,
          selected,
          outside,
          rank: risk
            ? -(value ?? -1)
            : boundary
              ? -170
              : (selected ? -110 : affected ? -105 : active ? -98 : 0) + s.priority,
        }
      })
      .filter((s) => !s.outside)
      .sort((a, b) => a.rank - b.rank)
    if (risk) {
      const max = Math.max(1, ...[...risk.values()].map((r) => r[metric]))
      for (const { id, x, y, color } of pins) {
        const value = risk.get(id)?.[metric]
        if (!value) continue
        const radius = 4 + Math.sqrt(value / max) * (w > 760 ? 29 : 14)
        circle(ctx, x, y, radius, color + '4a')
        circle(ctx, x, y, radius, color + 'ed', 1)
      }
    }
    const placed = [],
      pinBoxes = []
    let corridor
    if (block && panorama) {
      const [a, b] = pins.filter((p) => p.boundary)
      if (a && b) {
        corridor = [
          Math.min(a.x, b.x) - 110,
          Math.min(a.y, b.y) - 10,
          Math.max(a.x, b.x) + 110,
          Math.max(a.y, b.y) + 63,
        ]
      }
      if (w >= 760) placed.push([w - 325, h - 385, w, h - 80], [0, 65, 300, 225])
      else placed.push([0, 0, w, 185], [0, h * 0.54, w, h])
    }
    if (routeStops) {
      if (w >= 760) placed.push([0, 0, w >= 1060 ? 360 : w >= 920 ? 284 : 230, 380])
      else placed.push([0, 0, w, 174])
    }
    if (story || userRider || routeStops) {
      const location = track()
      if (location) {
        const [x, y] = project(location)
        if (Number.isFinite(x + y)) placed.push([x - 44, y - 64, x + 44, y - 15])
      }
    }
    for (const s of pins) {
      const { x, y, button, label, active, color, id } = s
      const r = risk ? 2 : active ? 6 : panorama ? 3 : clamp(4.7 * scale, 2.2, 5.4)
      const pinBox = [x - 7, y - 7, x + 7, y + 7]
      if (!active && pinBoxes.some((p) => hits(p, pinBox))) {
        circle(ctx, x, y, 2.2, color)
        button.hidden = true
        continue
      }
      pinBoxes.push(pinBox)
      circle(ctx, x, y, r + 2.2, '#061427')
      circle(ctx, x, y, r, color, active ? 2.7 : 1.85)
      circle(ctx, x, y, active ? r * 0.53 : r * 0.41, active ? color : '#f7fffe')
      button.style.transform = 'translate(' + x + 'px,' + y + 'px)'
      button.style.zIndex = active ? '2' : ''
      const status = s.boundary
        ? block.status(id, time)
        : plan?.times && s.affected
          ? plan.times.missedTrain
            ? 'Missed train'
            : 'Missed bus'
          : s.hold
            ? 'Hold +' + s.hold.minutes + ' min'
            : s.affected
              ? scenario.type === 'delay'
                ? scenario.delay
                  ? '+' + scenario.delay + ' min'
                  : 'On time'
                : scenario.type === 'fleet'
                  ? 'Bus bridge'
                  : scenario.type === 'closure'
                    ? 'Station closed'
                    : 'Elevator out'
              : ''
      label.lastChild.textContent = status
      label.style.setProperty('--pin', color)
      const size = screen.w < 760 ? 10 : 12
      ctx.font = (active ? 650 : 550) + ' ' + (size + (active ? 2 : 0)) + 'px "Inter Variable",system-ui'
      const width =
        Math.max(ctx.measureText(s.name).width, status.length * 6.3) +
        (active ? 22 : panorama || root.dataset.solar === 'day' ? 16 : 4)
      const hh = active ? (status ? 48 : 30) : 20
      if (risk && (!risk.has(id) || (w < 760 && s.rank > -1))) {
        label.hidden = true
        continue
      }
      if (corridor && !active && hits(corridor, [x - width / 2, y - 34, x + width / 2, y + 34])) {
        label.hidden = true
        continue
      }
      if (panorama && !active && view.span < 12) {
        const wide = w > 760
        const d = wide ? 32 : 20
        const push = id === 'EMBR' || id === 'POWL' || id === '16TH' ? 1 : -1
        const rect = [x - width / 2, y + push * d - 11, x + width / 2, y + push * d + 11]
        const show =
          y > 100 && y < h - 130 && x > width / 2 && x < w - width / 2 && !placed.some((p) => hits(rect, p))
        label.hidden = !show
        label.className = 'metro-label ' + (push === 1 ? 'below' : 'above')
        if (show) placed.push(rect)
        continue
      }
      let side = null
      for (const dir of s.boundary
        ? ['above', 'below', 'left', 'right']
        : leftSide.includes(id)
          ? ['left', 'right', 'above', 'below']
          : ['right', 'left', 'above', 'below']) {
        const l = x + (dir === 'right' ? 16 : dir === 'left' ? -16 - width : -width / 2)
        const t = y + (dir === 'above' ? -16 - hh : dir === 'below' ? 16 : -hh / 2)
        const rect = [l, t, l + width, t + hh]
        if (
          rect[0] < 6 ||
          rect[2] > Math.min(w - 6, available + 18) ||
          t < 61 ||
          rect[3] > h - 84 ||
          placed.some((p) => hits(rect, p))
        )
          continue
        if (!s.boundary && pins.some((p) => p.id !== id && hits(rect, [p.x - 4, p.y - 4, p.x + 4, p.y + 4])))
          continue
        side = dir
        placed.push(rect)
        break
      }
      label.className = 'metro-label ' + (side || 'right') + (active ? ' active' : '')
      label.hidden = !side
    }
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const d of routeStops ? [] : district) {
      if ((panorama && (view.span < 10 || block)) || view.span < d.lo || view.span > d.hi) continue
      const [x, y] = project(d.p)
      if (!Number.isFinite(x + y)) continue
      const big = d.name === 'SAN FRANCISCO'
      ctx.font = (big ? '550 12px' : '500 10px') + ' "Inter Variable",system-ui'
      ctx.letterSpacing = big ? '4px' : '2.2px'
      const width = ctx.measureText(d.name).width
      const rect = [x - width / 2, y - 12, x + width / 2, y + 12]
      if (
        placed.some((r) => hits(r, rect)) ||
        rect[0] < 12 ||
        rect[2] > available + 14 ||
        y < 100 ||
        y > h - 98
      )
        continue
      if (x < 250 && y < 243) continue
      placed.push(rect)
      ctx.shadowColor = '#020a14'
      ctx.shadowBlur = 6
      ctx.fillStyle = big ? '#d6e8f2be' : '#bbcedd97'
      ctx.fillText(d.name, x, y)
    }
    ctx.restore()
  }

  function animate(now) {
    const { w, h } = screen
    live.clearRect(0, 0, w, h)
    if (risk) {
      person.hidden = true
      return
    }
    live.globalCompositeOperation = 'lighter'
    const shine = (x, y, r, kind) => live.drawImage(bulbs[kind], x - r, y - r, 2 * r, 2 * r)
    const mag = clamp(h / view.span / 90, 0.42, 2)
    for (let i = 0; i < city.traffic.length; i++) {
      const road = city.traffic[i]
      const t = (i * 0.618034 + (now * (0.031 + 0.008 * (i % 5))) / road.length) % 1
      const p = along(road, t)
      const [x, y] = project(p, road.height ?? height(...p) + 0.013)
      if (!Number.isFinite(x + y) || x < 0 || y < 0 || x > w || y > h) continue
      const intensity = Math.min(1, (0.5 + 0.5 * Math.sin(t * Math.PI)) * mag)
      live.globalAlpha = intensity * (road.height ? 0.86 : 0.72)
      shine(x, y, (road.height ? 4.4 : 3.7) * Math.sqrt(mag), i % 3 === 0 ? 1 : i % 5 === 0 ? 2 : 0)
    }
    for (const [x, z, alt] of city.beacons) {
      const [px, py] = project([x, z], alt)
      if (!Number.isFinite(px + py)) continue
      live.globalAlpha = 0.45 + 0.25 * Math.sin(now * 3.1 + x)
      shine(px, py, 4.5 * mag, alt > 0.7 ? 2 : 0)
    }
    live.globalCompositeOperation = 'source-over'
    for (const pin of pins) {
      if (!pin.active || pin.boundary) continue
      const t = (now * 0.56) % 1
      const { x, y, color } = pin
      live.globalAlpha = 0.2
      circle(live, x, y, 14, color)
      live.globalAlpha = 0.65 * (1 - t)
      circle(live, x, y, 11 + 18 * t, color, 1.6)
    }
    live.globalAlpha = 1
    if (crowdVisible && crowd) {
      live.save()
      crowd.draw(live, time, project, screen, view, now)
      live.restore()
    } else crowd?.sample(time)
    vehicleHits = []
    const event = block?.draw(live, project, time, now, screen, consist, vehicleHits)
    for (const trip of trips) {
      if (event?.hidden.has(trip.id)) continue
      const position = geometry.onTrip(trip, time)
      if (!position) continue
      const xy = project(position.p)
      const [x, y] = xy
      if (!Number.isFinite(x + y) || x < 0 || y < 0 || x > w || y > h) continue
      const bus = trip.mode === 'bus',
        late = event?.late.has(trip.id),
        active = pinned.has(trip.id) || trip.shuttle || late
      const target = (story || !panorama) && trip.id === '2096728' && isAlert() && scenario.type === 'delay'
      const color = target ? red : bus || late ? amber : aqua
      live.globalAlpha = active ? 1 : 0.86
      if (active) shine(x, y, 18, bus || late ? 0 : target ? 2 : 3)
      const q = project(position.q)
      if (!Number.isFinite(q[0] + q[1])) continue
      if (view.span < 8 || panorama) {
        live.globalAlpha = panorama && !late ? 0.75 : 1
        consist(live, xy, q, bus, active, color, clamp(4.5 / view.span, 0.32, 1.8))
      } else vehicle(live, xy, q, bus, active, color)
      vehicleHits.push({ trip, x, y })
    }
    live.globalAlpha = 1
    const p = track()
    person.hidden = !p
    if (p) {
      const [x, y] = project(p)
      if (!Number.isFinite(x + y) || x < 0 || y < 0 || x > w || y > h) {
        person.hidden = true
        return
      }
      circle(live, x, y, 9, '#081524')
      circle(live, x, y, 6, '#f8fbff')
      circle(live, x, y, 3.8, '#207f98')
      person.textContent = rider.name
      person.classList.toggle('inScene', story)
      person.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%)'
    }
  }
  function loop(ms) {
    frame = requestAnimationFrame(loop)
    if (document.hidden) {
      prev = ms
      return
    }
    const elapsed = prev ? Math.min((ms - prev) / 1000, 0.25) : 0
    if (flight) {
      flight.time += elapsed
      view = flight.path(flight.time)
      if (flight.time >= flight.duration) flight = null
      dirty = true
    } else if (drift && panorama && !paused && focus) {
      focus.elapsed += elapsed
      target.angle = view.angle = focus.angle + Math.sin(focus.elapsed * 0.1) * 0.092
      dirty = true
    } else if (drift && panorama && !paused && cameras[shot].pace) {
      target.angle += cameras[shot].pace * elapsed
      view.angle = target.angle
      dirty = true
    }
    if (follow && rider && !flight) {
      const p = track()
      target.x = p[0]
      target.z = p[1]
    }
    let moving = false
    const rate = reduce ? 1 : 1 - Math.exp(-elapsed * 7.7)
    if (!flight)
      for (const key of Object.keys(target)) {
        const d = target[key] - view[key]
        if (Math.abs(d) > 0.00018) {
          moving = true
          view[key] += d * rate
        } else view[key] = target[key]
      }
    if (dirty || moving) redraw()
    else if (panorama && !paused && !reduce && ms - lastMotion > 1000 / 33) city.render(view, screen, time)
    if (dirty || moving || ms - lastMotion > 1000 / 33) {
      animate(reduce ? 1 : ms * 0.001)
      lastMotion = ms
    }
    dirty = false
    prev = ms
  }

  const pointers = new Map()
  const custom = () => {
    focus = null
    if (drift || flight) {
      flight = null
      drift = false
      target = { ...view }
    }
    onCamera?.(false)
    home = false
    follow = false
  }
  function pan(dx, dy) {
    const c = Math.cos(view.angle),
      s = Math.sin(view.angle)
    const q = target.span / screen.h
    const v = dy / Math.cos(view.pitch)
    target.x = clamp(target.x - (c * dx + s * v) * q, -29, 62)
    target.z = clamp(target.z - (-s * dx + c * v) * q, -32, 53)
  }
  function zoom(factor, origin) {
    custom()
    const span = target.span
    target.span = clamp(span / factor, 0.52, 205)
    if (origin) {
      const diff = span / target.span - 1
      pan(-(origin[0] - screen.cx) * diff, -(origin[1] - screen.cy) * diff)
    }
  }
  function rotate(angle, delta) {
    custom()
    target.angle += angle
    target.pitch = clamp(target.pitch + delta, 0.03, 1.47)
  }
  const pinch = () =>
    Math.hypot(...[0, 1].map((i) => [...pointers.values()][0][i] - [...pointers.values()][1][i]))
  const pickLink = (x, y) => nearestLink(geometry, project, x, y)
  const linkAt = (ev) => {
    const rect = root.getBoundingClientRect()
    return pickLink(ev.clientX - rect.left, ev.clientY - rect.top)
  }
  function selectLinks(value) {
    selecting = value
    hover = null
    root.style.cursor = value ? 'crosshair' : ''
    dirty = true
  }
  let dragDistance = 0
  root.addEventListener('pointerdown', (ev) => {
    dragDistance = 0
    if (ev.target.closest('button,a')) return
    root.setPointerCapture(ev.pointerId)
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY])
    root.classList.add('is-dragging')
  })
  root.addEventListener('pointermove', (ev) => {
    const a = pointers.get(ev.pointerId)
    if (!a) {
      if (selecting && panorama && !risk && !story) {
        const link = linkAt(ev)
        if (hover?.a !== link?.a || hover?.b !== link?.b) {
          hover = link
          dirty = true
        }
      }
      return
    }
    const dist = pointers.size === 2 ? pinch() : 0
    const dx = ev.clientX - a[0],
      dy = ev.clientY - a[1]
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY])
    if (!dx && !dy) return
    dragDistance += Math.hypot(dx, dy)
    custom()
    if (dist > 1) zoom(pinch() / dist)
    else if (ev.shiftKey || ev.buttons === 2) rotate(-dx * 0.006, dy * 0.004)
    else pan(dx, dy)
  })
  function release(ev) {
    pointers.delete(ev.pointerId)
    if (!pointers.size) root.classList.remove('is-dragging')
  }
  root.addEventListener('pointerup', release)
  root.addEventListener('pointercancel', release)
  root.addEventListener('contextmenu', (ev) => ev.preventDefault())
  root.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault()
      const rect = root.getBoundingClientRect()
      zoom(Math.exp(-clamp(ev.deltaY, -180, 180) * (ev.ctrlKey ? 0.013 : 0.0021)), [
        ev.clientX - rect.left,
        ev.clientY - rect.top,
      ])
    },
    { passive: false },
  )
  root.addEventListener('pointerleave', () => {
    if (hover) {
      hover = null
      dirty = true
    }
  })
  root.addEventListener(
    'click',
    (ev) => {
      if (
        !selecting ||
        !panorama ||
        story ||
        risk ||
        !onLink ||
        dragDistance > 5 ||
        !ev.detail ||
        ev.target.closest('a')
      )
        return
      const link = linkAt(ev)
      if (!link) return
      ev.stopImmediatePropagation()
      onLink(link.a, link.b)
    },
    true,
  )
  root.addEventListener('click', (ev) => {
    if (story || risk || ev.target !== root || dragDistance > 5) return
    const rect = root.getBoundingClientRect()
    const picked = crowdVisible && crowd?.pick(ev.clientX - rect.left, ev.clientY - rect.top)
    if (picked) {
      onPick?.(picked)
      return
    }
    const found = vehicleHits.find(
      (p) => Math.hypot(p.x - ev.clientX + rect.left, p.y - ev.clientY + rect.top) < 16,
    )
    if (found) {
      const passenger = plan?.riders?.find((r) => r[phase]?.some((leg) => leg.tripId === found.trip.id))
      if (passenger) {
        onRider?.(passenger.id)
        return
      }
    }
    if (panorama && phase === 'normal' && !selecting && onLink) {
      const link = linkAt(ev)
      if (link) onLink(link.a, link.b)
    }
  })
  root.addEventListener('dblclick', (ev) => {
    if (ev.target === root) zoom(1.7, [ev.offsetX, ev.offsetY])
  })

  function reset() {
    home = !panorama
    userRider = null
    if (panorama) {
      showCity(shot)
      return
    }
    stationId = rider = riderId = null
    follow = false
    fly(initial(screen), 1.32)
    dirty = true
  }
  frame = requestAnimationFrame(loop)
  return {
    showCity,
    focusLink,
    pickLink,
    selectLinks,
    zone,
    scan(results, order) {
      risk = results
      metric = order
      dirty = true
    },
    pickNearby() {
      if (!crowdVisible || !crowd) return null
      return crowd.pick(screen.cx, screen.cy, Math.hypot(screen.w, screen.h))
    },
    getPerson: (id) => initCrowd().getPerson(id),
    storyActor(index = 0, lock = true) {
      story = true
      rider = plan.riders[index]
      riderId = rider.id
      userRider = null
      follow = lock
      dirty = true
    },
    crowdStats: () => crowd?.getStats(),
    activity: (start, end) => initCrowd().activity(start, end),
    stationStats: (id, t) => crowd?.stationStats(id, t),
    showPeople: (value) => {
      crowdVisible = value
      dirty = true
    },
    currentCamera: () => shot,
    drift: (value) => {
      drift = value && !reduce
    },
    pauseCamera: (value) => (paused = value),
    fly: (next, duration, instant) => {
      focus = null
      home = drift = follow = false
      stationId = rider = userRider = riderId = null
      fly({ ...next, angle: shortest(view.angle, next.angle) }, duration, instant)
    },
    followPerson(person) {
      custom()
      stationId = null
      rider = userRider = person
      riderId = person.id
      const [x, z] = track()
      follow = true
      fly({ x, z, span: 1.96, pitch: 1.12, angle: view.angle }, 1.2)
    },
    setPlan(next, config, stage = 'normal') {
      if (!crowd || plan !== next || phase !== stage) {
        initCrowd().setPlan(next, config, stage)
        block = incidentLayer(next, stage, geometry, network)
      }
      plan = next
      scenario = config || plan?.scenario || {}
      phase = stage
      trips = plan?.[phase]?.trips || network.trips
      rider = userRider || plan?.riders?.find((r) => r.id === riderId)
      if (!rider) follow = false
      dirty = true
    },
    setTime(minutes) {
      if (Math.floor(minutes * 4) !== Math.floor(time * 4)) dirty = true
      if (!root.dataset.solar || Math.floor(minutes) !== Math.floor(time)) {
        const { day, daylight } = solarLight(minutes)
        root.dataset.solar = day > 0.3 ? 'day' : daylight > 0.2 ? 'dusk' : 'night'
        root.style.setProperty('--sun-height', day)
      }
      time = minutes
      lastMotion = -Infinity
    },
    focusStation(id) {
      stationId = id
      userRider = rider = riderId = null
      custom()
      if (stops[id]) {
        const [x, z] = stops[id]
        fly(
          {
            x,
            z,
            angle: shortest(view.angle, 0.22),
            span: panorama ? 1.82 : 4.2,
            pitch: panorama ? 1.02 : 0.91,
          },
          1.65,
        )
      }
      dirty = true
    },
    focusRider(id, viewOptions = {}) {
      focus = null
      stationId = null
      userRider = null
      riderId = id
      rider = plan?.riders?.find((r) => r.id === id)
      follow = Boolean(rider)
      if (follow) {
        home = false
        const [x, z] = track()
        fly(
          {
            x,
            z,
            span: 2.55,
            pitch: 1.145,
            ...viewOptions,
            angle: shortest(view.angle, viewOptions.angle ?? 0.5),
          },
          1.25,
        )
      }
      dirty = true
    },
    zoom,
    reset,
    fit() {
      custom()
      riderId = stationId = rider = userRider = null
      fly(
        {
          x: 22,
          z: 7,
          span: Math.min(205, Math.max(screen.w < 760 ? 175 : 102, (85 * screen.h) / screen.available)),
          pitch: 0.21,
          angle: shortest(view.angle, 0.015),
        },
        1.9,
      )
    },
    orbit: (radians) => rotate(radians, 0),
    tilt: (degrees) => rotate(0, (degrees * Math.PI) / 180),
    destroy() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      city.dispose()
      root.remove()
    },
  }
}
