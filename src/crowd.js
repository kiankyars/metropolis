import { dayJourneys } from './engine.js'

const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi))
const tau = 2 * Math.PI
const interval = 5
const windowMinutes = 10

function hash(i) {
  let x = Math.imul(i ^ (i >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return (x ^ (x >>> 16)) >>> 0
}

function counts(total) {
  return { total, active: 0, riding: 0, walking: 0, waiting: 0, stranded: 0 }
}

// Walking is modeled, not observed. Branch out from each station in the
// orientation of its neighborhood grid. A rider retraces the same route
// when scrubbing backwards or comparing timetables.
function grid(id, center) {
  const degrees =
    {
      EMBR: -45,
      MONT: -45,
      POWL: -45,
      CIVC: -45,
      '16TH': -5,
      '24TH': -5,
      '12TH': -21,
      '19TH': -21,
      WOAK: -12,
      FTVL: -35,
      COLS: -35,
      LAKE: -20,
      DBRK: -13,
      NBRK: -13,
      ASHB: -12,
      MCAR: -7,
      SBRN: -33,
      MLBR: -33,
    }[id] ?? (hash(id.charCodeAt(1)) % 72) - 36
  const angle = (degrees * Math.PI) / 180
  return { center, x: Math.cos(angle), z: Math.sin(angle), shore: id === 'EMBR' }
}

const walkMinutes = (bits) => 8 + (bits >>> 24) / 64

function walk(grid, bits, fraction, inbound) {
  const { center, x, z, shore } = grid
  const length = walkMinutes(bits) * (0.067 + ((bits >>> 17) & 127) * 0.00017)
  const turn = bits & 1 ? 1 : -1
  const back = bits & 2 ? -1 : 1
  const side = bits & 4 ? -1 : 1
  let a = bits & 8 ? x : -z,
    b = bits & 8 ? z : x
  a *= back
  b *= back
  const first = 0.13 + ((bits >>> 4) & 3) * 0.032
  const corner = first + 0.2 + ((bits >>> 6) & 3) * 0.04
  const last = 0.7 + ((bits >>> 8) & 3) * 0.026
  let u = Math.min(first, fraction) + clamp(fraction - corner, 0, last - corner)
  let v = (clamp(fraction - first, 0, corner - first) + side * Math.max(0, fraction - last)) * turn
  let dx = fraction < first || (fraction >= corner && fraction < last) ? 1 : 0
  let dz = dx ? 0 : fraction < last ? turn : turn * side
  // Keep the eastern end of Market's walks on the city side of the waterfront.
  if (shore && bits & 8 && back === 1) {
    u *= -0.68
    dx *= -0.68
  }
  if (shore && !(bits & 8) && turn * back < 0) {
    v *= -0.68
    dz *= -0.68
  }
  const sign = inbound ? -1 : 1
  return [
    center[0] + length * (a * u - b * v),
    center[1] + length * (b * u + a * v),
    sign * (a * dx - b * dz),
    sign * (b * dx + a * dz),
  ]
}

// A phase changes vehicles, never the population. Match the engine's ordered
// groups by readiness. The last-connection experiment instead reassigns all
// midnight exits of each selected OD pair to one departure.
function match(groups, plan) {
  for (const g of groups) g.change = null
  if (!plan) return
  let assigned = 0
  if (plan.scenario.type === 'block') {
    for (const change of plan.journeys()) {
      const g = groups[change.index]
      if (
        !g ||
        g.change ||
        g.from !== change.from ||
        g.to !== change.to ||
        g.count !== change.count ||
        g.ready !== change.ready
      )
        throw new Error('Incident rider mismatch')
      g.change = change
      assigned += g.count
    }
  } else if (plan.scenario.type === 'delay') {
    const late = new Map()
    for (const g of plan.journeys()) late.set(g.from + ':' + g.to, g)
    for (const g of groups) {
      if (g.hour >= 24) g.change = late.get(g.from + ':' + g.to)
      if (g.change) assigned += g.count
    }
  } else {
    const it = plan.journeys()
    let next = it.next().value
    for (const g of groups) {
      if (!next) break
      if (next.from === g.from && next.to === g.to && next.ready === g.ready && next.count === g.count) {
        g.change = next
        assigned += g.count
        next = it.next().value
      }
    }
  }
  if (assigned !== plan.before.total || assigned !== plan.after.total)
    throw Error('Crowd does not reconcile with affected journeys')
}

export function riderNumber(id) {
  if (typeof id === 'string' && /^(?:rider-)?[1-9]\d*$/.test(id)) id = Number(id.replace(/^rider-/, ''))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

// Day groups are emitted in demand order. A change to the seed or transfer
// time may split a group but does not change its OD cell's range of IDs.
export function createRiderIndex(network, transfer, seed) {
  const groups = dayJourneys(network, transfer, seed)
  const total = network.demand.reduce((sum, record) => sum + record[3], 0)
  const index = new Uint32Array(total + 1)
  let first = 1
  for (const [i, g] of groups.entries()) {
    g.first = first
    index.fill(i, first, first + g.count)
    first += g.count
  }
  if (first !== total + 1) throw Error('Missing origin-destination demand')
  const groupOf = (id) => groups[index[id]]
  function person(id) {
    if (!id || id > total) return null
    const g = groupOf(id)
    return {
      id: 'rider-' + id,
      name: 'Rider ' + id,
      from: g.from,
      to: g.to,
      ready: g.change?.ready ?? g.ready,
      before: g.change?.before ?? g.legs,
      after: g.change?.after ?? g.legs,
      ...(g.change?.rerouted ? { rerouted: g.change.rerouted, reroutedServed: g.change.reroutedServed } : {}),
      beforeServed: g.change?.beforeServed ?? true,
      afterServed: g.change?.afterServed ?? true,
      affected: !!g.change,
    }
  }
  return { groups, groupOf, person, bind: (plan) => match(groups, plan) }
}

function calls(network, trips) {
  const stations = new Map(network.stations.map((s) => [s.id, { arrivals: [], departures: [] }]))
  const byTrip = new Map()
  for (const t of trips) {
    const first = t.stops.findIndex((s) => s !== t.blocked)
    const last = t.stops.findLastIndex((s) => s !== t.blocked)
    const route = { tripId: t.id, mode: t.mode, line: t.line, from: t.stops[first], to: t.stops[last] }
    const stops = new Map()
    byTrip.set(t.id, stops)
    for (const [i, stop] of t.stops.entries()) {
      if (stop === t.blocked) continue
      const s = stations.get(stop)
      // The airport dwell is published as two consecutive SFIA calls.
      if (t.stops[i - 1] === stop) {
        stops.get(stop).board.time = t.departures[i]
        continue
      }
      const alight = { ...route, time: t.arrivals[i], count: 0 }
      const board = { ...route, time: t.departures[i], count: 0 }
      if (i > first) s.arrivals.push(alight)
      if (i < last) s.departures.push(board)
      stops.set(stop, { alight, board })
    }
  }
  for (const { arrivals, departures } of stations.values()) {
    for (const list of [arrivals, departures]) list.sort((a, b) => a.time - b.time)
  }
  return { stations, byTrip }
}

function upcoming(list, time) {
  let i = 0
  while (i < list.length && list[i].time < time) i++
  let count = 0
  for (let j = i; j < list.length && list[j].time < time + windowMinutes; j++) count += list[j].count
  return { count, next: list.slice(i, i + 4) }
}

// Distance along the actual stop-to-stop map paths, with dwell time at each
// stop. All passengers on a trip share one calculation of the vehicle center.
function track(trip, geometry) {
  const paths = [],
    lengths = [0]
  for (let i = 1; i < trip.stops.length; i++) {
    const path = geometry.path(trip.stops[i - 1], trip.stops[i], trip.mode)
    paths.push(path)
    lengths.push(lengths.at(-1) + path.length)
  }
  const stops = new Map(trip.stops.map((stop, i) => [stop, lengths[i]]))
  return { trip, paths, lengths, stops, time: -1, center: 0, segment: 0 }
}

function ride(rail, leg, bits, time, span) {
  const { trip, paths, lengths } = rail
  if (rail.time !== time) {
    let j = 0
    while (j + 1 < paths.length && time >= trip.arrivals[j + 1]) j++
    const start = trip.departures[j],
      end = trip.arrivals[j + 1]
    rail.time = time
    rail.segment = j
    rail.center = lengths[j] + paths[j].length * clamp((time - start) / (end - start), 0, 1)
  }
  // Stretch a vehicle's visual footprint with zoom so individual riders are
  // legible citywide. Displacements follow the route, even through curves.
  const spread = trip.mode === 'bus' ? clamp(span * 0.036, 0.085, 0.47) : clamp(span * 0.122, 0.19, 1.65)
  const from = rail.stops.get(leg.from),
    to = rail.stops.get(leg.to)
  const distance =
    rail.center +
    ((bits >>> 8) / 8388608 - 1) * Math.min(spread, (rail.center - from) * 0.93, (to - rail.center) * 0.93)
  let j = rail.segment
  while (j > 0 && distance < lengths[j]) j--
  while (j + 1 < paths.length && distance > lengths[j + 1]) j++
  const { points, d } = paths[j]
  const offset = distance - lengths[j]
  let lo = 1,
    hi = points.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (d[mid] < offset) lo = mid + 1
    else hi = mid
  }
  const a = points[lo - 1],
    b = points[lo]
  const len = d[lo] - d[lo - 1] || 1
  const dx = (b[0] - a[0]) / len,
    dz = (b[1] - a[1]) / len
  const s = offset - d[lo - 1]
  return [a[0] + dx * s, a[1] + dz * s, dx, dz]
}

const palette = [
  ['#00b3fb', '#0ae9ff', '#9dfffa'], // trains
  ['#00d4c5', '#1debd1', '#aafff4'], // buses
  ['#ff7600', '#ffa81e', '#ffce63'], // on foot
  ['#f6be08', '#ffe855', '#ffffac'], // waiting
  ['#ff211b', '#ff5136', '#ffc188'], // stranded
  ['#ff4c19', '#ff805c', '#ffe1cb'], // delayed
  ['#00e48d', '#38ffaf', '#e2fff4'], // relief bus
]

function paint(ctx, layer, color, scale) {
  const { dots, size } = layer
  if (!size) return
  const [glow, body, core] = palette[color]
  const red = color === 4
  ctx.beginPath()
  for (let i = 0; i < size; i += 4) {
    ctx.moveTo(dots[i], dots[i + 1])
    ctx.lineTo(dots[i] - dots[i + 2], dots[i + 1] - dots[i + 3])
  }
  ctx.globalAlpha = red ? 0.42 : 0.25
  ctx.lineWidth = (red ? 8 : 4.6) * scale
  ctx.strokeStyle = glow
  ctx.stroke()
  ctx.globalAlpha = red ? 0.97 : 0.82
  ctx.lineWidth = (red ? 3.8 : 1.08) * scale
  ctx.strokeStyle = body
  ctx.stroke()
  ctx.beginPath()
  for (let i = 0; i < size; i += 4) {
    ctx.moveTo(dots[i], dots[i + 1])
    ctx.lineTo(dots[i] - 0.18 * dots[i + 2], dots[i + 1] - 0.18 * dots[i + 3])
  }
  ctx.globalAlpha = 1
  ctx.lineWidth = (red ? 2.4 : 1.54) * scale
  ctx.strokeStyle = core
  ctx.stroke()
}

export function createCrowd(network, geometry) {
  const total = network.demand.reduce((sum, record) => sum + record[3], 0)
  const homes = new Map(network.stations.map((s) => [s.id, grid(s.id, geometry.stops[s.id])]))
  const vehicles = new Map(network.trips.map((t) => [t.id, t]))
  const tracks = new WeakMap()
  const random = Uint32Array.from({ length: total + 1 }, (_, id) => hash(id))
  const hits = new Float32Array(total * 3)
  const layers = palette.map(() => ({ dots: new Float32Array(4096), size: 0 }))
  let people, buckets, timetable, phaseTrips, plan, phase, transfer, seed
  let stats = counts(total),
    visible = 0,
    span = 10,
    minute = 0

  function setPlan(next, scenario = next?.scenario, stage = 'before') {
    if (people && next === plan && stage === phase) return
    const buffer = scenario?.transfer ?? next?.scenario.transfer ?? 1
    const rng = scenario?.seed ?? next?.scenario.seed ?? 42
    const rebuild = buffer !== transfer || rng !== seed
    if (rebuild) {
      transfer = buffer
      seed = rng
      people = createRiderIndex(network, transfer, seed)
    }
    const current = stage === 'normal' ? null : next
    if (rebuild || current !== plan) people.bind(current)
    plan = current
    phase = stage
    const trips = plan?.[phase]?.trips ?? network.trips
    phaseTrips = new Map(trips.map((t) => [t.id, t]))
    timetable = calls(network, trips)
    buckets = []
    visible = 0
    stats = counts(total)
    for (const g of people.groups) {
      const legs = g.change?.[phase] ?? g.legs
      g.current = legs
      g.lateFrom = Infinity
      if (g.change && plan?.scenario.type === 'block') {
        const due = g.legs.at(-1)?.arrive
        if (!g.change[phase + 'Served'] || legs.at(-1)?.arrive > due) {
          for (const leg of g.legs) {
            const revised = phaseTrips.get(leg.tripId)
            const first = vehicles.get(leg.tripId)
            if (!revised || revised === first) continue
            const a = first.departures.indexOf(leg.depart),
              b = first.arrivals.indexOf(leg.arrive)
            for (let i = a; i < b; i++)
              if (revised.departures[i] > first.departures[i]) {
                g.lateFrom = first.departures[i]
                break
              }
            if (Number.isFinite(g.lateFrom)) break
          }
        }
      }
      g.start = g.change?.ready ?? g.ready
      g.end = legs.at(-1)?.arrive ?? g.start
      g.served = legs.at(-1)?.to === g.to
      g.until = g.served
        ? g.end + 12
        : plan?.scenario.type === 'delay'
          ? Math.max(1621, g.end + 15)
          : g.end + 15
      for (let m = Math.floor((g.start - 12) / interval); m <= Math.floor(g.until / interval); m++) {
        ;(buckets[m] ??= []).push(g)
      }
      for (const leg of legs) {
        const trip = timetable.byTrip.get(leg.tripId)
        const { board } = trip.get(leg.from),
          { alight } = trip.get(leg.to)
        // Background riders stay on their original schedule. Do not assign
        // them to a delayed or held call outside the experiment's cohort.
        if (board.time === leg.depart) board.count += g.count
        if (alight.time === leg.arrive) alight.count += g.count
      }
    }
  }

  // Add each rider once at the first active minute and remove them on arrival.
  function activity(start, end) {
    if (!people) setPlan()
    const levels = new Int32Array(end - start + 1)
    for (const g of people.groups) {
      for (let id = g.first; id < g.first + g.count; id++) {
        const enter = Math.floor(g.start - walkMinutes(random[id])) + 1
        const exit = Math.ceil(g.served ? g.end + walkMinutes(hash(random[id])) : g.until)
        if (exit <= start || enter > end) continue
        levels[Math.max(0, enter - start)]++
        if (exit <= end) levels[exit - start]--
      }
    }
    for (let i = 1; i < levels.length; i++) levels[i] += levels[i - 1]
    return levels
  }

  function getPerson(key) {
    if (!people) setPlan()
    return people.person(riderNumber(key))
  }

  // Codes 0–4 correspond to the palette. A group shares departure and arrival
  // times, but every person has their own access paths, walk times and seat.
  function state(g, time) {
    if (time < g.start) return { kind: 2, stop: g.from, inbound: true }
    const scheduled = plan?.scenario.type === 'block' && time < plan.scenario.at
    for (const leg of scheduled ? g.legs : g.current) {
      if (time < leg.depart) return { kind: 3, stop: leg.from }
      if (time < leg.arrive) {
        const trip = (g.change && !scheduled ? phaseTrips : vehicles).get(leg.tripId)
        if (!tracks.has(trip)) tracks.set(trip, track(trip, geometry))
        return { kind: trip.mode === 'bus' ? 1 : 0, rail: tracks.get(trip), leg }
      }
    }
    return g.served
      ? { kind: 2, stop: g.to, inbound: false }
      : { kind: 4, stop: g.current.at(-1)?.to ?? g.from }
  }

  function locate(g, s, id, time) {
    const bits = random[id]
    if (s.rail) return ride(s.rail, s.leg, bits, time, span)
    const grid = homes.get(s.stop)
    if (s.kind === 2) {
      const key = s.inbound ? bits : hash(bits)
      const fraction = (s.inbound ? g.start - time : time - g.end) / walkMinutes(key)
      return fraction < 1 ? walk(grid, key, fraction, s.inbound) : null
    }
    const angle = (tau * (bits & 65535)) / 65536
    const radius = 0.016 + (0.043 * (bits >>> 16)) / 65536
    return [grid.center[0] + radius * Math.cos(angle), grid.center[1] + radius * Math.sin(angle), 0, 0]
  }

  function position(id, time = minute) {
    if (!people) setPlan()
    const n = riderNumber(id)
    if (!n || n > total) return null
    const g = people.groupOf(n)
    if (time < g.start - 12 || time >= g.until) return null
    return locate(g, state(g, time), n, time)?.slice(0, 2) ?? null
  }

  function pick(x, y, radius = 10) {
    let best = radius * radius + 1,
      id
    for (let i = 0; i < visible; i += 3) {
      const d = (hits[i] - x) ** 2 + (hits[i + 1] - y) ** 2
      if (d < best) {
        id = hits[i + 2]
        best = d
      }
    }
    return id ? getPerson(id) : null
  }

  // Boarding and alighting count the next ten minutes. Waiting, stranded,
  // approaching and leaving count people currently at or walking near this
  // station. Each arrival/departure carries its own alighting/boarding count.
  function stationStats(id, time = minute) {
    if (!people) setPlan()
    const station = timetable.stations.get(id)
    if (!station) return null
    const inbound = upcoming(station.arrivals, time),
      outbound = upcoming(station.departures, time)
    const result = {
      boarding: outbound.count,
      alighting: inbound.count,
      waiting: 0,
      stranded: 0,
      approaching: 0,
      leaving: 0,
      arrivals: inbound.next,
      departures: outbound.next,
    }
    for (const g of buckets[Math.floor(time / interval)] ?? []) {
      if (time >= g.until || time < g.start - 12) continue
      if (time < g.start && g.from === id) {
        for (let i = g.first; i < g.first + g.count; i++)
          if (time > g.start - walkMinutes(random[i])) result.approaching++
      } else if (time >= g.end) {
        if (!g.served && (g.current.at(-1)?.to ?? g.from) === id) result.stranded += g.count
        if (g.served && g.to === id) {
          for (let i = g.first; i < g.first + g.count; i++)
            if (time < g.end + walkMinutes(hash(random[i]))) result.leaving++
        }
      } else if (time >= g.start) {
        for (const l of g.current) {
          if (l.arrive <= time) continue
          if (time < l.depart && l.from === id) result.waiting += g.count
          break
        }
      }
    }
    return result
  }

  function draw(ctx, time, project, screen, view, now = 0) {
    if (!people) setPlan()
    minute = time
    if (view) span = view.span
    const scale = clamp(1.42 - 0.38 * Math.log10(span), 0.67, 1.46)
    visible = 0
    stats = counts(total)
    for (const layer of layers) layer.size = 0
    for (const g of buckets[Math.floor(time / interval)] ?? []) {
      if (time >= g.until || time < g.start - 12) continue
      const s = state(g, time)
      const late = time >= g.lateFrom && time < g.end
      const layer = layers[s.rail?.trip.shuttle && plan?.scenario.type === 'block' ? 6 : late ? 5 : s.kind]
      for (let id = g.first; id < g.first + g.count; id++) {
        const p = locate(g, s, id, time)
        if (!p) continue
        stats.active++
        if (s.rail) stats.riding++
        else if (s.kind === 2) stats.walking++
        else if (s.kind === 3) stats.waiting++
        else stats.stranded++
        if (!ctx) continue
        const xy = project(p)
        let x = xy[0],
          y = xy[1]
        if (!(x > -20 && y > -20 && x < screen.w + 20 && y < screen.h + 20)) continue
        const bits = random[id]
        let dx = 0,
          dy = 0
        if (s.kind <= 2) {
          const tail = project([p[0] - p[2] * 0.012, p[1] - p[3] * 0.012])
          const vx = x - tail[0],
            vy = y - tail[1]
          const len = Math.sqrt(vx * vx + vy * vy)
          if (len > 0.0001 && Number.isFinite(len)) {
            const a = vx / len,
              b = vy / len
            const lane = s.rail ? 1.4 + 12 * ((bits & 255) / 255) ** 1.6 : 0.5 + (bits & 255) / 75
            const streak = (0.55 + ((bits >>> 8) & 255) / 255) * (s.rail ? 4.15 : 2.45)
            x -= b * lane * scale
            y += a * lane * scale
            dx = a * streak * scale
            dy = b * streak * scale
          }
        } else {
          const angle = ((bits & 65535) * tau) / 65536
          const radius = late
            ? 9 + ((bits >>> 16) & 255) * 0.085
            : (s.kind === 4 ? 11 : 5) + ((bits >>> 16) & 255) * (s.kind === 4 ? 0.07 : 0.025)
          x += Math.cos(angle) * radius * scale
          y += Math.sin(angle) * radius * scale
          dy = s.kind === 4 ? (1.6 + 0.85 * Math.sin(now * 3.1 + angle)) * scale : scale
        }
        if (x < 0 || y < 0 || x >= screen.w || y >= screen.h) continue
        if (layer.size === layer.dots.length) {
          const next = new Float32Array(layer.size * 2)
          next.set(layer.dots)
          layer.dots = next
        }
        layer.dots[layer.size++] = x
        layer.dots[layer.size++] = y
        layer.dots[layer.size++] = dx
        layer.dots[layer.size++] = dy
        hits[visible++] = x
        hits[visible++] = y
        hits[visible++] = id
      }
    }
    if (!ctx) return stats
    ctx.save()
    ctx.lineCap = 'round'
    ctx.globalCompositeOperation = 'source-over'
    for (const i of [2, 3, 0, 1, 5, 6, 4]) paint(ctx, layers[i], i, scale)
    ctx.restore()
  }

  return {
    setPlan,
    draw,
    activity,
    getStats: () => stats,
    sample: (time) => draw(null, time),
    getPerson,
    pick,
    position,
    stationStats,
  }
}
