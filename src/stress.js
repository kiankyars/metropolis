import { simulate } from './engine.js'

const priority = ['MONT', 'EMBR', 'CIVC', 'POWL', '16TH', '24TH', 'DALY', 'SFIA']

function stationOrder(stations) {
  const remaining = [...stations].sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const ids = new Set(remaining.map((s) => s.id))
  if (ids.size !== stations.length) throw new Error('Duplicate station ID')
  const first = priority.filter((id) => ids.delete(id))
  return [...first, ...ids]
}

// Keep the full plan local to one station. A suspended iterator holds only
// the compact result, never the previous trips and passenger itineraries.
function trial(network, id, type, transfer) {
  const plan = simulate(network, { type, station: id, transfer })
  const shuttles = new Set()
  for (const trip of plan.after.trips) {
    if (trip.shuttle) shuttles.add(trip.vehicle)
  }
  for (const trip of plan.before.trips) shuttles.delete(trip.vehicle)
  const before = plan.before.stranded,
    after = plan.after.stranded
  return {
    id,
    before,
    after,
    restored: before - after,
    total: plan.before.total,
    buses: shuttles.size,
    links: plan.links.map((link) => link.id),
    ok: plan.checks.every((check) => check.ok),
  }
}

export function* stationTrials({ network, transfer = 1, type = 'closure' } = {}) {
  if (!network?.stations?.length) throw new Error('Station trials require a transit network')
  if (!['closure', 'elevator'].includes(type))
    throw new Error('Choose a station closure or an elevator outage')
  for (const id of stationOrder(network.stations)) yield trial(network, id, type, transfer)
}

const csvRow = (values) =>
  values.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(',') + '\r\n'

// Each row describes an independent incident on the original timetable.
// A single rider can be affected in many rows, so these counts cannot be added.
export function stressCSV(network, results, { transfer = 1, type = 'closure' } = {}) {
  const names = new Map(network.stations.map((s) => [s.id, s.name]))
  let csv = csvRow([
    'Station ID',
    'Station',
    'Independent simulation',
    'Service date',
    'Transfer time (min)',
    'Modeled riders affected',
    'Stranded before',
    'Stranded after',
    'Riders reconnected',
    'Additional shuttle buses',
    'Shuttle station IDs',
    'Shuttle destinations',
    'Timetable checks passed',
  ])
  for (const r of results) {
    csv += csvRow([
      r.id,
      names.get(r.id),
      type === 'elevator' ? 'Elevator outage' : 'Station closure',
      network.date,
      transfer,
      r.total,
      r.before,
      r.after,
      r.restored,
      r.buses,
      r.links.join(' | '),
      r.links.map((id) => names.get(id)).join(' | '),
      r.ok ? 'Yes' : 'No',
    ])
  }
  return csv
}
