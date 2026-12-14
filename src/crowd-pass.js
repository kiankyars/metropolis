import { createRiderIndex, riderNumber } from './crowd.js'

const plans = new WeakMap()

// Share the map's deterministic rider assignment, without a renderer, map
// tiles, hit targets, animation buckets or station departure boards.
export function personForPass(network, plan, id) {
  const n = riderNumber(id)
  if (!n || !network?.demand || !plan?.scenario || typeof plan.journeys !== 'function') return null
  let cached = plans.get(plan)
  if (cached?.network !== network) {
    if (n > network.demand.reduce((sum, row) => sum + row[3], 0)) return null
    const { transfer, seed } = plan.scenario
    const people = createRiderIndex(network, transfer, seed)
    people.bind(plan)
    cached = { network, person: people.person }
    plans.set(plan, cached)
  }
  return cached.person(n)
}

export function passengers(network, plan) {
  const { transfer, seed } = plan.scenario
  const index = createRiderIndex(network, transfer, seed)
  index.bind(plan)
  const riders = []
  for (const g of index.groups) {
    if (!g.change) continue
    for (let i = g.first; i < g.first + g.count; i++) riders.push(index.person(i))
  }
  if (riders.length !== plan.after.total || riders.some((r) => !r.afterServed))
    throw new Error('Printed itineraries do not match the complete journeys')
  // Only give the featured rider's link to the crowd member who shares both itineraries.
  const featured = plan.riders[0]
  const first = riders.findIndex((r) => r.after === featured.after && r.before === featured.before)
  if (first !== -1) {
    const [person] = riders.splice(first, 1)
    riders.unshift({ ...person, name: featured.name, pass: 0 })
  }
  return riders
}
