export function linkFor(origin, s, riderIndex = null) {
  const url = new URL('/', origin)
  const p = url.searchParams
  p.set('case', s.type)
  if (s.type === 'delay') p.set('delay', s.delay)
  else if (s.type === 'fleet') p.set('cut', s.cut)
  else p.set('station', s.station)
  p.set('transfer', s.transfer)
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
  const scenario = {
    type: ['closure', 'elevator', 'fleet'].includes(type) ? type : 'delay',
    transfer: n('transfer', 1, 10, type === 'slow' ? 2 : 1),
  }
  if (scenario.type === 'delay') scenario.delay = n('delay', 1, 30, type === 'slow' ? 14 : 12)
  else if (type === 'fleet') scenario.cut = n('cut', 5, 60, 20)
  else if (network.stations.some((s) => s.id === p.get('station'))) scenario.station = p.get('station')
  const key=p.get('pass')
  const individual=/^rider-[1-9]\d{0,5}$/.test(key)&&Number(key.slice(6))<=network.demand.reduce((n,r)=>n+r[3],0)
  return { scenario, pass: individual?key:n('pass', 0, 7, null) }
}
