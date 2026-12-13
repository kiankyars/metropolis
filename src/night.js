import { tryDepartureTimes } from './trial.js'

export function nightShift(plan, receipt, clock) {
  const { before, after, scenario, holds, riders } = plan
  const [inbound, express, train] = riders[0].after
  const lastBus = before.trips.find((t) => t.id === express.tripId).departures[0]
  const partial = tryDepartureTimes(plan, holds[0].minutes, 0)
  const departure = express.depart
  const atRisk = before.stranded
  const protectedTrips = atRisk - after.stranded
  const operator = receipt ? 'Factory Droid · saved run' : 'Timetable replay'
  const verifier = receipt ? 'Vercel Sandbox · saved run' : 'Timetable replay'
  const verifyText = receipt
    ? `Of ${receipt.tested.toLocaleString('en-US')} options, none connects everyone with a shorter total hold.`
    : 'Both transfers now have enough time.'
  const wait = holds[1].minutes
  return [
    [
      0,
      1027,
      1033,
      0,
      'San Francisco · 5:07 PM',
      'A city in motion',
      'One rider needs two connections to get home. A delay on the last train puts both at risk.',
    ],
    [
      5,
      inbound.depart - 4,
      inbound.depart + 3,
      1,
      `Montgomery St · ${clock(inbound.depart)}`,
      'Maya is going home',
      'She needs a train, a replacement bus and one last train to Millbrae.',
    ],
    [
      10,
      inbound.depart + 3,
      lastBus,
      2,
      `Inbound train · ${inbound.tripId}`,
      `A ${scenario.delay}-minute delay`,
      `The last bus leaves at ${clock(lastBus)}. Maya’s train won’t arrive until ${clock(inbound.arrive)}.`,
    ],
    [
      16,
      lastBus,
      inbound.arrive,
      3,
      '24th Street / Mission',
      `${atRisk} riders miss the bus`,
      'Both buses leave before the train arrives. Which one should dispatch hold?',
    ],
    [
      21,
      inbound.arrive,
      departure + 2,
      4,
      operator,
      `Hold the express ${holds[0].minutes} min`,
      `It leaves at ${clock(departure)}. Without a second hold, ${partial.missedTrain} still miss the last train in Daly City.`,
    ],
    [
      27,
      departure + 2,
      train.depart,
      5,
      verifier,
      `Hold the train ${wait} more min`,
      `${partial.missedTrain} more riders make it. ${verifyText}`,
    ],
    [
      34,
      train.depart,
      train.arrive,
      6,
      `Daly City · Train ${train.tripId}`,
      `All ${protectedTrips} have a route`,
      `Maya reaches Millbrae at ${clock(train.arrive)}. Crew availability and transfer paths still need review.`,
    ],
    [
      42,
      train.arrive,
      train.arrive,
      7,
      'Simulation complete',
      `${atRisk} → ${after.stranded} stranded`,
      'Inspect the proposal, scan Maya’s pass or export the revised timetable.',
    ],
  ]
}
