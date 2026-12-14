import { along, clamp, distance, measure } from './map-geo.js'

const coral = '#ff755e'
const amber = '#ffc261'
const green = '#55f0a7'
const ink = '#051222'
const tau = Math.PI * 2

export function nearestLink(geometry, project, x, y) {
  let best = 25 ** 2
  let hit = null
  for (const { a, b, path, gap } of geometry.edges) {
    if (gap) continue
    let prev
    for (const p of path.points) {
      const xy = project(p)
      if (prev) {
        const u = xy[0] - prev[0],
          v = xy[1] - prev[1]
        const dx = x - prev[0],
          dy = y - prev[1]
        const t = clamp((u * dx + v * dy) / (u * u + v * v || 1))
        const d = (dx - u * t) ** 2 + (dy - v * t) ** 2
        if (d < best) {
          best = d
          hit = { a, b }
        }
      }
      prev = xy
    }
  }
  return hit
}

// Frame the chord broadside. Offset the aim point toward the eye to raise
// both stations clear of the controls, compensating for the change in scale.
export function linkView(geometry, height, screen, a, b) {
  const { w, h, cx, cy } = screen
  const [x, z] = geometry.stops[a],
    [u, v] = geometry.stops[b]
  const mobile = w < 760
  const transbay = geometry.key(a, b) === 'EMBR:WOAK'
  const downtown = [a, b].some((id) => ['MONT', 'EMBR', 'POWL'].includes(id)) && !transbay
  const width = mobile ? w * 0.498 : Math.min(w * 0.415, w - 548)
  const extent = Math.max(
    downtown ? Math.min(h * 0.00342, 2.95) : 1.89,
    (Math.hypot(u - x, v - z) * h) / width,
  )
  const pitch = mobile ? 1.246 : 1.337
  let angle = Math.atan2(z - v, u - x)
  if (Math.cos(angle - 1.15) < 0) angle += Math.PI
  angle -= mobile ? 0.13 : 0.188
  if (transbay) angle = mobile ? 3.73 : 3.85
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const ground = (height(x, z) + height(u, v)) / 2
  const middle = mobile ? 0.414 : transbay ? 0.527 : 0.55
  const shift = (0.07 - ground + (cy / h - middle) * extent) / Math.cos(pitch)
  const right = mobile ? 0 : ((cx - (w - (transbay ? 315 : 286)) / 2) * extent) / h
  const span = extent - shift * Math.sin(pitch) * 2 * Math.tan((19 * Math.PI) / 180)
  return {
    x: (x + u) / 2 + right * c + shift * s,
    z: (z + v) / 2 - right * s + shift * c,
    span,
    angle,
    pitch,
  }
}

function stroke(ctx, path, width, color) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke(path)
}

function dot(ctx, p, radius, color, width = 0) {
  ctx.beginPath()
  ctx.arc(p[0], p[1], radius, 0, tau)
  if (width) {
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke()
  } else {
    ctx.fillStyle = color
    ctx.fill()
  }
}

function projected(segment, project) {
  const result = new Path2D()
  let prev
  for (const p of segment.points) {
    const xy = project(p)
    if (!Number.isFinite(xy[0] + xy[1])) {
      prev = null
      continue
    }
    if (prev && distance(prev, xy) < 5000) result.lineTo(xy[0], xy[1])
    else result.moveTo(xy[0], xy[1])
    prev = xy
  }
  return result
}

function pulse(ctx, p, color, t, size) {
  ctx.globalAlpha = 1 - t
  dot(ctx, p, 8 + t * size, color, 2)
  ctx.globalAlpha = 1
}

function drawClosure(ctx, segment, project, now) {
  const line = projected(segment, project)
  stroke(ctx, line, 14, coral + '39')
  stroke(ctx, line, 7, ink + 'dc')
  ctx.setLineDash([10, 6])
  ctx.lineDashOffset = -(now * 12) % 16
  stroke(ctx, line, 3.8, coral)
  ctx.setLineDash([])
  for (const p of [segment.points[0], segment.points.at(-1)]) {
    const xy = project(p)
    if (!Number.isFinite(xy[0] + xy[1])) continue
    dot(ctx, xy, 10, ink)
    dot(ctx, xy, 8, coral, 2.6)
    dot(ctx, xy, 4, coral)
  }
  const xy = project(along(segment, 0.5))
  if (!Number.isFinite(xy[0] + xy[1])) return
  dot(ctx, xy, 11, ink)
  dot(ctx, xy, 9, coral)
  ctx.fillStyle = ink
  ctx.fillRect(xy[0] - 5, xy[1] - 1.4, 10, 2.8)
}

// The simulation supplies endpoints and running times but no detour shape.
// This offset arc keeps each shuttle distinct from the affected railway.
function shuttleArc(start, end) {
  const d = distance(start, end)
  if (!Number.isFinite(d) || d < 4) return null
  const bow = clamp(0.14 * d, 18, 58)
  return measure(
    Array.from({ length: 33 }, (_, i) => {
      const u = i / 32
      const offset = 4 * u * (1 - u) * bow
      return [start[0] + (end[0] - start[0]) * u, start[1] + (end[1] - start[1]) * u + offset]
    }),
  )
}

function drawShuttles(ctx, buses, a, arc, time, hits) {
  if (!buses.length || !arc) return
  const path = projected(arc, (p) => p)
  stroke(ctx, path, 10, green + '24')
  stroke(ctx, path, 5, ink + 'cc')
  stroke(ctx, path, 2.3, green)
  for (const trip of buses) {
    const k = (time - trip.departures[0]) / (trip.arrivals.at(-1) - trip.departures[0])
    const forward = trip.stops[0] === a
    const t = forward ? k : 1 - k
    const u = clamp(t, 0.047, 0.953)
    const [x, y] = along(arc, u)
    const before = along(arc, u - 0.01),
      after = along(arc, u + 0.01)
    hits.push({ trip, x, y })
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(after[1] - before[1], after[0] - before[0]) + (forward ? 0 : Math.PI))
    ctx.translate(0, 5)
    if (arc.length < 300) ctx.scale(0.76, 0.78)
    ctx.beginPath()
    ctx.roundRect(-9, -4.5, 18, 9, 2)
    ctx.strokeStyle = ink
    ctx.lineWidth = 2.5
    ctx.stroke()
    ctx.fillStyle = green
    ctx.fill()
    ctx.fillStyle = ink
    for (let j = -7; j < 5; j += 4) ctx.fillRect(j, -2.5, 3, 3.2)
    ctx.fillRect(5, -2.5, 2, 5)
    ctx.restore()
  }
}

// Use the approaching train's actual route, with a short extension of the
// tangent when it starts at the blocked station. Preserve spacing in pixels.
function approach(geometry, project, trip, i, length) {
  const points = [project(geometry.stops[trip.stops[i]])]
  if (!Number.isFinite(points[0][0] + points[0][1])) return null
  let remaining = length
  for (let j = i; j > 0 && remaining > 0; j--) {
    const path = geometry.path(trip.stops[j], trip.stops[j - 1])
    for (const p of path.points) {
      const xy = project(p)
      const d = distance(xy, points.at(-1))
      if (!Number.isFinite(d) || d < 0.25) continue
      points.push(xy)
      remaining -= d
      if (remaining <= 0) break
    }
  }
  if (remaining > 0) {
    const last = points.at(-1)
    const neighbor = points.at(-2) ?? project(geometry.stops[trip.stops[i + 1]])
    const d = distance(last, neighbor)
    if (!Number.isFinite(d) || d < 0.01) return null
    points.push([
      last[0] + ((last[0] - neighbor[0]) * remaining) / d,
      last[1] + ((last[1] - neighbor[1]) * remaining) / d,
    ])
  }
  return measure(points)
}

function drawQueue(ctx, queue, geometry, project, time, now, screen, consist, hits) {
  const [x0] = project(geometry.stops[queue[0].station])
  const margin = screen.w < 760 ? screen.w : screen.w - 325
  const available = Math.min(x0, margin - x0, screen.w * 0.165)
  const size = clamp((available - 20) / queue.length - 5, 9, 36)
  const interval = size + 5
  const train = queue[0]
  const line = approach(geometry, project, train.trip, train.i, 18 + queue.length * interval)
  if (!line) return
  const origin = line.points[0]
  const phase = (now * 0.56) % 1
  pulse(ctx, origin, amber, phase, Math.min(34, 16 + queue.length * 3))
  dot(ctx, origin, 12, amber, 1.8)
  const release = clamp((time - train.release + 0.62) / 0.62)
  const move = release * release * (3 - 2 * release)
  for (const [j, { trip, depart }] of queue.entries()) {
    const enter = clamp((time - depart) / 0.44)
    const offset =
      15 +
      (j + 0.5) * interval -
      (j === 0 ? 15 + interval * 0.5 : interval) * move +
      (1 - enter) * 0.4 * interval
    const [x, y] = along(line, offset / line.length)
    const front = along(line, (offset - 4) / line.length)
    hits.push({ x, y, trip })
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(front[1] - y, front[0] - x))
    ctx.beginPath()
    ctx.roundRect(-size / 2 - 1, -4, size + 2, 8, 3)
    ctx.shadowColor = amber
    ctx.shadowBlur = 8
    ctx.fillStyle = ink
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.lineWidth = 1.5
    ctx.strokeStyle = amber
    ctx.stroke()
    ctx.scale(1, Math.max(1, 37 / size))
    consist(ctx, [0, 0], [1, 0], false, true, amber, size / 40)
    ctx.restore()
  }
}

export function incidentLayer(plan, phase, geometry, network) {
  if (plan?.scenario?.type !== 'block' || phase === 'normal') return null
  const { a, b, at, duration } = plan.scenario
  const trips = plan[phase].trips
  const schedule = new Map(network.trips.map((t) => [t.id, t]))
  const actual = new Map(trips.map((t) => [t.id, t]))
  const holds = plan.delayed
    .map((hold) => ({ ...hold, trip: actual.get(hold.tripId), base: schedule.get(hold.tripId) }))
    .sort((l, r) => l.release - r.release)
  const segment = geometry.path(a, b)
  const shuttles = trips.filter((t) => t.shuttle)
  const closed = (time) => time >= at && time < at + duration
  const waiting = (hold, time) => time >= hold.depart && time < hold.release
  return {
    key: geometry.key(a, b),
    closed,
    endpoint: (id) => id === a || id === b,
    status(id, time) {
      const n = holds.filter((h) => h.station === id && waiting(h, time)).length
      if (n) return n === 1 ? '1 train held' : n + ' trains held'
      return closed(time) ? 'Blocked' : time >= at + duration ? 'Reopened' : ''
    },
    draw(ctx, project, time, now, screen, consist, hits) {
      const queues = new Map(),
        hidden = new Set(),
        late = new Set(),
        stations = new Map()
      ctx.save()
      ctx.lineCap = ctx.lineJoin = 'round'
      for (const hold of holds) {
        const { trip, base, station, i } = hold
        if (waiting(hold, time)) {
          if (!queues.has(station)) queues.set(station, [])
          queues.get(station).push(hold)
          hidden.add(trip.id)
        }
        if (time < hold.depart || time > trip.arrivals.at(-1)) continue
        if (time >= hold.release) late.add(trip.id)
        for (let k = i + 1; k < trip.stops.length && base.arrivals[k] <= time; k++) {
          if (time < trip.arrivals[k]) stations.set(trip.stops[k], base.arrivals[k])
        }
        if (time < hold.release) continue
        const trail = new Path2D()
        for (let j = 0; j <= 8; j++) {
          const t = Math.max(hold.release, time - 1.1 * (1 - j / 8))
          const loc = geometry.onTrip(trip, t)
          if (!loc) continue
          const [x, y] = project(loc.p)
          if (Number.isFinite(x + y)) trail.lineTo(x, y)
        }
        stroke(ctx, trail, 7, ink + 'a8')
        stroke(ctx, trail, 3, amber)
      }
      for (const [id, scheduled] of stations) {
        if (closed(time) && (id === a || id === b)) continue
        const xy = project(geometry.stops[id])
        if (!Number.isFinite(xy[0] + xy[1])) continue
        dot(ctx, xy, 7, ink, 3)
        dot(ctx, xy, 7, amber, 1.8)
        pulse(ctx, xy, amber, (now * 0.56 + (time - scheduled) * 0.14) % 1, 13)
      }
      if (closed(time)) drawClosure(ctx, segment, project, now)
      const buses = shuttles.filter((t) => time >= t.departures[0] && time <= t.arrivals.at(-1))
      for (const t of buses) hidden.add(t.id)
      if (buses.length)
        drawShuttles(
          ctx,
          buses,
          a,
          shuttleArc(project(geometry.stops[a]), project(geometry.stops[b])),
          time,
          hits,
        )
      for (const queue of queues.values())
        drawQueue(ctx, queue, geometry, project, time, now, screen, consist, hits)
      ctx.restore()
      return { hidden, late }
    },
  }
}
