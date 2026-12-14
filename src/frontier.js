const side = 61

export function searchHolds(plan) {
  if (plan.scenario.type !== 'delay') throw new RangeError('Holds require the final train scenario')
  const { transfer } = plan.scenario
  const trip = (id) => plan.before.trips.find((t) => t.id === id)
  const onward = trip(plan.holds[1].tripId)
  const groups = Array.from(plan.journeys(), (g) => ({
    ready: g.before[0].arrive + transfer,
    needsTrain: g.to !== onward.stops[0],
    count: g.count,
  }))
  return plan.alternatives.map(({ tripId }) => {
    const coach = trip(tripId)
    const name = coach.stops.length === 2 ? 'Express' : 'Local'
    const cells = new Uint8Array(side * side)
    let best = null
    let feasible = 0
    for (let bus = 0; bus < side; bus++) {
      // Everyone on this departure reaches Daly City together. Only through
      // passengers depend on the train, and a missed bus counts just once.
      const depart = coach.departures[0] + bus
      const ready = coach.arrivals.at(-1) + bus + transfer
      let missed = 0
      let transferring = 0
      for (const group of groups) {
        if (group.ready > depart) missed += group.count
        else if (group.needsTrain) transferring += group.count
      }
      for (let train = 0; train < side; train++) {
        const stranded = missed + (ready > onward.departures[0] + train ? transferring : 0)
        cells[train * side + bus] = stranded
        if (stranded) continue
        feasible++
        if (
          !best ||
          bus + train < best.bus + best.train ||
          (bus + train === best.bus + best.train && train < best.train)
        )
          best = { bus, train }
      }
    }
    return { tripId, name, cells, best, feasible }
  })
}
