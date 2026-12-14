import { journeyLeg, shift, summarize } from './engine.js'

// Always start with the disrupted schedule so moving a slider never stacks holds.
export function replayHolds(plan, busHold, trainHold, alternative = 0) {
  if (
    plan.scenario.type !== 'delay' ||
    !Number.isInteger(alternative) ||
    !plan.alternatives[alternative] ||
    ![busHold, trainHold].every((m) => Number.isInteger(m) && m >= 0 && m <= 60)
  ) {
    throw new RangeError('Choose one final bus and two holds between 0 and 60 minutes')
  }
  const trip = (id) => plan.before.trips.find((t) => t.id === id)
  const bus = shift(trip(plan.alternatives[alternative].tripId), busHold)
  const train = shift(trip(plan.holds[1].tripId), trainHold)
  const trips = plan.before.trips.map((t) => (t.id === bus.id ? bus : t.id === train.id ? train : t))
  const busLeg = journeyLeg(bus, 0, bus.stops.length - 1)
  const trainDep = train.departures[0]
  const { transfer } = plan.scenario
  let missedBus = 0,
    missedTrain = 0
  const groups = []
  for (const group of plan.journeys()) {
    const inbound = group.before[0]
    const legs = [inbound]
    if (inbound.arrive + transfer > busLeg.depart) missedBus += group.count
    else {
      legs.push(busLeg)
      if (group.to !== busLeg.to) {
        if (busLeg.arrive + transfer > trainDep) missedTrain += group.count
        else legs.push(journeyLeg(train, 0, train.stops.indexOf(group.to)))
      }
    }
    groups.push({ ...group, legs, afterServed: legs.at(-1).to === group.to })
  }
  const after = summarize(trips, groups)
  const riders = plan.riders.map((rider) => {
    const group = groups.find((g) => g.from === rider.from && g.to === rider.to && g.ready === rider.ready)
    return { ...rider, after: group.legs, afterServed: group.afterServed }
  })
  return {
    ...plan,
    after,
    riders,
    holds: [
      { tripId: bus.id, at: bus.stops[0], minutes: busHold },
      { tripId: train.id, at: train.stops[0], minutes: trainHold },
    ],
    times: {
      busDep: busLeg.depart,
      busArr: busLeg.arrive,
      trainDep,
      arrives: train.arrivals.at(-1),
      missedBus,
      missedTrain,
      served: after.served,
    },
    // Trial results must never inherit the verified proposal's export eligibility.
    actions: [],
    checks: [{ label: 'Trial timetable', ok: false, detail: 'Only the checked proposal can be exported.' }],
    *journeys() {
      for (const { legs, ...group } of groups) yield { ...group, after: legs }
    },
  }
}

export function tryDepartureTimes(plan, busHold, trainHold, alternative = 0) {
  return replayHolds(plan, busHold, trainHold, alternative).times
}
