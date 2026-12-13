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
