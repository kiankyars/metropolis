import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { verifyTrips } from './engine.js'

const pad = n => String(n).padStart(2, '0')
const time = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60) + ':00'
const cell = value => /[\r\n",]/.test(value) ? '"' + String(value).replaceAll('"', '""') + '"' : value
const csv = (columns, records) => strToU8(columns + '\r\n' + records.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n')
const source = 'https://www.bart.gov/schedules/developers/gtfs'
const publisher = 'https://community.vercel.com/hackathons/sleigh-the-backlog'
const brand = 'Metropolis • simulation only'
const service = 'replay'

function feedFiles(network, plan) {
  const { date, stations } = network
  const { trips } = plan.after
  const transfer = plan.scenario.transfer
  if (!verifyTrips(network, trips) || plan.checks.some(c => !c.ok)) throw new Error('This schedule has not passed replay checks')
  const names = new Map(stations.map(s => [s.id, s.name]))
  const platforms = new Map(network.platforms.map(p => [p.id, p]))
  const routes = new Map(network.routes.map(r => [r.id, r]))
  const used = new Set(), active = new Set()
  const runs = [], times = []
  for (const trip of trips) {
    const { id, routeId, direction, stops } = trip
    if (trip.shuttle && !routes.has(routeId)) routes.set(routeId, {
      id: routeId, name: 'S-' + stops[1], type: 3, color: '#59F4CF',
      description: 'Proposed shuttle · ' + names.get(stops[0]) + ' to ' + names.get(stops[1])
    })
    if (!routes.has(routeId)) throw new Error('Unknown route ' + routeId)
    active.add(routeId)
    const terminal = stops.findLast(s => s !== trip.blocked)
    runs.push([routeId, service, id, names.get(terminal), direction, trip.vehicle || ''])
    stops.forEach((stop, i) => {
      const platform = trip.platforms[i]
      if (trip.shuttle) {
        const s = stations.find(s => s.id === stop)
        platforms.set(platform, { station: stop, lat: s.lat, lon: s.lon, code: 'Shuttle' })
      }
      if (platforms.get(platform)?.station !== stop) throw new Error('Invalid platform ' + platform)
      used.add(platform)
      const closed = stop === trip.blocked
      times.push([id, time(trip.arrivals[i]), time(trip.departures[i]), platform, i + 1,
        Number(closed || i === stops.length - 1), Number(closed || !i)])
    })
  }
  const locations = stations.map(s => [s.id, s.name, s.lat, s.lon, 1, '', ''])
  for (const id of used) {
    const p = platforms.get(id)
    locations.push([id, names.get(p.station), p.lat, p.lon, 0, p.station, p.code])
  }
  const transfers = stations.map(s => [s.id, s.id, 2, transfer * 60])
  if (transfer < 4 && used.has('H10')) {
    for (const p of ['A30-1', 'A30-2']) {
      if (used.has(p)) transfers.push([p, 'H10', 2, 240], ['H10', p, 2, 240])
    }
  }
  return {
    'agency.txt': csv('agency_id,agency_name,agency_url,agency_timezone,agency_lang',
      [['M', brand, source, 'America/Los_Angeles', 'en']]),
    'feed_info.txt': csv('feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version',
      [[brand, publisher, 'en', date, date, date + '-' + plan.scenario.type]]),
    'attributions.txt': csv('organization_name,is_producer,is_operator,is_authority,attribution_url',
      [['Bay Area Rapid Transit (source schedule)', 1, 0, 0, source]]),
    'stops.txt': csv('stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code', locations),
    'routes.txt': csv('route_id,agency_id,route_short_name,route_long_name,route_type,route_color,route_text_color',
      [...active].map(id => {
        const r = routes.get(id)
        const color = r.color.slice(1)
        return [id, 'M', r.name, r.description, r.type, color,
          ['FFFF33', 'FFA64D', 'FF9933', '59F4CF', 'B0BEC7'].includes(color) ? '000000' : 'FFFFFF']
      })),
    'calendar_dates.txt': csv('service_id,date,exception_type', [[service, date, 1]]),
    'trips.txt': csv('route_id,service_id,trip_id,trip_headsign,direction_id,block_id', runs),
    'stop_times.txt': csv('trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type', times),
    'transfers.txt': csv('from_stop_id,to_stop_id,transfer_type,min_transfer_time', transfers)
  }
}

export async function exportFeed(network, scenario, plan) {
  for (const key of ['type', 'transfer', 'delay', 'station', 'cut', 'seed', 'a', 'b', 'at', 'duration', 'fleet']) {
    if (scenario[key] != null && plan.scenario[key] !== scenario[key]) throw new Error('Recalculate the schedule before exporting')
  }
  const files = feedFiles(network, plan)
  const bytes = zipSync(files, { level: 6, mtime: new Date(2026, 10, 15) })
  const decoded = unzipSync(bytes)
  for (const [file, expected] of Object.entries(files)) {
    if (strFromU8(decoded[file]) !== strFromU8(expected)) throw new Error('Feed round-trip failed for ' + file)
  }
  return bytes
}
