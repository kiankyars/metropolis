import direct from './map-peninsula.json' with { type:'json' }
// Local Web Mercator in km at the latitude of San Francisco. Positive z is south.
export const unit = 40075.017 * Math.cos(37.75 * Math.PI / 180) / 16384
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const mix = (a, b, t) => a + (b - a) * t
export function point(lon, lat) {
  return [
    ((lon / 360 + .5) * 16384 - 2620.5) * unit,
    ((.5 - Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI)) * 16384 - 6334) * unit,
  ]
}
export const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
export function measure(points) {
  const d = [0]
  for (let i = 1; i < points.length; i++) d.push(d[i - 1] + distance(points[i - 1], points[i]))
  return { points, d, length: d.at(-1) }
}
export function along({points, d, length}, t) {
  if (length === 0) return points[0]
  const s = clamp(t) * length
  let i = 1, hi = d.length - 1
  while (i < hi) {
    const mid = (i + hi) >> 1
    if (s > d[mid]) i = mid + 1
    else hi = mid
  }
  const a = points[i-1], b = points[i], u = (s - d[i-1]) / (d[i] - d[i-1] || 1)
  return [mix(a[0], b[0], u), mix(a[1], b[1], u)]
}
export function makeNetwork(data) {
  const stops = Object.fromEntries(data.stations.map(s => [s.id, point(s.lon,s.lat)]))
  const edges = new Map()
  const bridge = ['24TH','GLEN','BALB','DALY']
  const key = (a,b) => [a,b].sort().join(':')
  const nearest = (points,p) => {
    let min = Infinity, idx = 0
    points.forEach((v,i) => {
      const d = distance(v,p)
      if (d < min) { min = d; idx = i }
    })
    return idx
  }
  // BART 001E_shp covers the direct San Bruno–Millbrae approach on a different timetable.
  for (const line of [...data.lines,direct]) {
    if (line.stations.some(id=>!stops[id]))continue
    if (line.id === 'bridge') continue
    const route = line.path?.map(p=>point(...p)) || line.stations.map(id=>stops[id])
    const indices = line.stations.map(id=>nearest(route,stops[id]))
    for (let k=1; k<indices.length; k++) {
      const a=line.stations[k-1], b=line.stations[k]
      const id=key(a,b)
      if (edges.has(id)) continue
      const from=indices[k-1], to=indices[k]
      const shape=route.slice(Math.min(from,to)+1,Math.max(from,to))
      if (from>to) shape.reverse()
      const path=measure([stops[a],...shape,stops[b]])
      const gap=bridge.includes(a)&&bridge.includes(b)
      edges.set(id, {a,b,key:id,path,gap})
    }
  }

  const cache = new Map()
  function path(a,b,mode='train') {
    const id=a+':'+b+':'+mode
    if (cache.has(id)) return cache.get(id)
    const edge=edges.get(key(a,b))
    let points
    if (mode==='bus' && bridge.includes(a) && bridge.includes(b)) {
      // GTFS includes stop locations but no street shape for these buses.
      const i=bridge.indexOf(a), j=bridge.indexOf(b)
      points = bridge.slice(Math.min(i,j),Math.max(i,j)+1).map(s=>stops[s])
      if (i>j) points.reverse()
    } else if (edge && mode==='train') {
      points = edge.a===a ? edge.path.points : edge.path.points.slice().reverse()
    } else points = [stops[a],stops[b]]
    const p=measure(points)
    cache.set(id,p)
    return p
  }
  function onTrip(trip, time) {
    const {stops:names,arrivals,departures,mode}=trip
    if (time<departures[0] || time>arrivals.at(-1)) return null
    let i=1
    while(i<names.length-1 && time>arrivals[i]) i++
    const t=(time-departures[i-1])/Math.max(.1,arrivals[i]-departures[i-1])
    const p=path(names[i-1],names[i],mode)
    return {p:along(p,t), q:along(p,t<.97?Math.max(0,t)+.02:t-.02), t}
  }
  return {stops, edges:[...edges.values()], key, path, onTrip, bridge}
}

export const layers = [
  ['region',324*8,788*8,80,80,180],
  ['city',653*4,1580*4,24,32,210],
  ['oak',2625,6327,5,6,154],
  ['sfo',2617,6337,7,8,178],
  ['sf',2616,6330,8,8,260],
].map(([name,x,z,w,h,steps])=>({name,x:(x-2620.5)*unit,z:(z-6334)*unit,w:w*unit,h:h*unit,steps}))

export function elevationMap(image) {
  const {width:w,height:h}=image
  const c=document.createElement('canvas')
  c.width=w
  c.height=h
  const ctx=c.getContext('2d')
  ctx.drawImage(image,0,0)
  const px=ctx.getImageData(0,0,w,h).data
  return (u,v) => {
    const x=clamp(u*w-.5,0,w-1.001), z=clamp(v*h-.5,0,h-1.001)
    const i=(Math.floor(x)+w*Math.floor(z))*4
    const tx=x%1, tz=z%1, j=i+4*w
    return mix(mix(px[i],px[i+4],tx),mix(px[j],px[j+4],tx),tz)*.00166
  }
}

export function elevation(tiles,x,z) {
  let y=0
  for(const tile of tiles){
    const u=(x-tile.x)/tile.w,v=(z-tile.z)/tile.h
    const margin=Math.min(u,1-u,v,1-v)
    if(margin>0) y=mix(y,tile.dem(u,v),clamp(margin*32))
  }
  return y
}
