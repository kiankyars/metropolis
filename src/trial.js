// Counterfactuals only. The export always uses the checked optimum.
export function tryDepartureTimes(plan, busHold, trainHold, alternative = 0) {
  if (
    plan.scenario.type !== 'delay' ||
    !plan.alternatives[alternative] ||
    ![busHold, trainHold].every((m) => Number.isInteger(m) && m >= 0 && m <= 60)
  ) {
    throw new RangeError('Choose one final bus and two holds between 0 and 60 minutes')
  }
  const trip = (id) => plan.before.trips.find((t) => t.id === id)
  const bus = trip(plan.alternatives[alternative].tripId)
  const train = trip(plan.holds[1].tripId)
  const busDep = bus.departures[0] + busHold
  const busArr = bus.arrivals.at(-1) + busHold
  const trainDep = train.departures[0] + trainHold
  const arrives = train.arrivals.at(-1) + trainHold
  const transfer = plan.scenario.transfer
  let missedBus = 0,
    missedTrain = 0,
    served = 0
  for (const group of plan.journeys()) {
    if (group.before[0].arrive + transfer > busDep) missedBus += group.count
    else if (group.to !== train.stops[0] && busArr + transfer > trainDep) missedTrain += group.count
    else served += group.count
  }
  return { busDep, busArr, trainDep, arrives, missedBus, missedTrain, served }
}
