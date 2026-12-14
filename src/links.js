import { isRailLink } from './disruption.js'

export function linkFor(origin, s, riderIndex = null) {
  const url = new URL('/', origin)
  const p = url.searchParams
  p.set('case', s.type)
  if (s.type === 'delay') p.set('delay', s.delay)
  else if (s.type === 'fleet') p.set('cut', s.cut)
  else if (s.type === 'block') {
    for (const key of ['a', 'b', 'at', 'duration']) p.set(key, s[key])
    if (s.fleet != null) p.set('fleet', s.fleet)
  } else if (s.type !== 'normal') p.set('station', s.station)
  if (s.type !== 'normal') p.set('transfer', s.transfer ?? 1)
  if (riderIndex !== null) p.set('pass', riderIndex)
  return url.href
}

export function readLink(query, network) {
  const p = new URLSearchParams(query)
  const n = (key, min, max, fallback) => {
    const v = Number(p.get(key))
    return p.has(key) && Number.isInteger(v) && v >= min && v <= max ? v : fallback
  }
  const type = p.get('case')
  const key = p.get('pass')
  const individual =
    /^rider-[1-9]\d{0,5}$/.test(key) && Number(key.slice(6)) <= network.demand.reduce((n, r) => n + r[3], 0)
  if (type === 'normal') {
    return { scenario: { type, transfer: 1, seed: 42 }, pass: individual ? key : null }
  }
  const pass = individual ? key : n('pass', 0, 7, null)
  if (type === 'block') {
    const a = p.get('a')
    const b = p.get('b')
    const at = n('at', 450, 1590, null)
    const duration = n('duration', 5, 90, null)
    const fleet = n('fleet', 0, 24, null)
    const invalidFleet = p.has('fleet') && (!p.get('fleet').trim() || fleet === null || fleet % 2 !== 0)
    if (at === null || duration === null || invalidFleet || !isRailLink(network, a, b)) {
      return { scenario: { type: 'delay', transfer: 1, delay: 12 }, pass: null }
    }
    const scenario = { type, a, b, at, duration, transfer: 1, seed: 42 }
    if (fleet !== null) scenario.fleet = fleet
    return { scenario, pass }
  }
  const scenario = {
    type: ['closure', 'elevator', 'fleet'].includes(type) ? type : 'delay',
    transfer: n('transfer', 1, 10, type === 'slow' ? 2 : 1),
  }
  if (scenario.type === 'delay') scenario.delay = n('delay', 1, 30, type === 'slow' ? 14 : 12)
  else if (type === 'fleet') scenario.cut = n('cut', 5, 60, 20)
  else if (network.stations.some((s) => s.id === p.get('station'))) scenario.station = p.get('station')
  return { scenario, pass }
}
