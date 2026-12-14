import { tryDepartureTimes } from './trial.js'

const duration = (n) => `${n} minute${n === 1 ? '' : 's'}`

export function nightShift(plan, receipt, clock) {
  const { before, after, scenario, holds, riders } = plan
  const [inbound, express, train] = riders[0].after
  const lastBus = before.trips.find((t) => t.id === express.tripId).departures[0]
  const partial = tryDepartureTimes(plan, holds[0].minutes, 0)
  const local = tryDepartureTimes(plan, holds[0].minutes, 0, 1)
  const scheduled = inbound.arrive - scenario.delay
  const operator = receipt ? 'Factory Droid · saved run' : 'Timetable replay'
  const verifier = receipt ? 'Vercel Sandbox · saved run' : 'Timetable replay'
  return [
    [
      0,
      1027,
      1033,
      0,
      `San Francisco · ${clock(1027)}`,
      'Maya’s last train home',
      'Maya’s headed to Millbrae. Tonight, buses replace trains between 24th Street and Daly City.',
    ],
    [
      5,
      inbound.depart - 4,
      inbound.depart + 3,
      1,
      `Montgomery St · ${clock(inbound.depart)}`,
      `${duration(lastBus - scheduled)} to catch the bus`,
      `Maya’s train is due at 24th Street at ${clock(scheduled)}. The last bus leaves at ${clock(lastBus)}.`,
    ],
    [
      10,
      inbound.depart + 3,
      lastBus,
      2,
      'Yellow Line · Southbound',
      `${duration(scenario.delay)} late`,
      `Maya’s train will reach 24th Street at ${clock(inbound.arrive)}, ${duration(inbound.arrive - lastBus)} after the bus leaves.`,
    ],
    [
      16,
      lastBus,
      inbound.arrive,
      3,
      '24th Street / Mission',
      `${before.stranded} riders miss the bus`,
      `Dispatch can hold either bus. The express reaches Daly City ${duration(local.busArr - partial.busArr)} ahead of the local.`,
    ],
    [
      21,
      inbound.arrive,
      express.depart + 2,
      4,
      operator,
      `Hold the express for ${duration(holds[0].minutes)}`,
      `All ${before.stranded} board at ${clock(express.depart)}. ${partial.missedTrain} still miss the last train at Daly City.`,
    ],
    [
      27,
      express.depart + 2,
      train.depart,
      5,
      verifier,
      `Hold the train for ${duration(holds[1].minutes)}`,
      `The bus arrives at ${clock(express.arrive)}. A ${clock(train.depart)} departure gives Maya ${duration(train.depart - express.arrive)} to reach the platform.`,
    ],
    [
      34,
      train.depart,
      train.arrive,
      6,
      `Daly City · ${clock(train.depart)}`,
      'Maya catches the train',
      `${partial.served} riders end their trip at Daly City. Maya and ${partial.missedTrain - 1} others head south.`,
    ],
    [
      42,
      train.arrive,
      train.arrive,
      7,
      `Millbrae · ${clock(train.arrive)}`,
      `${before.stranded} → ${after.stranded} stranded`,
      receipt
        ? `The two holds total ${duration(holds[0].minutes + holds[1].minutes)}. None of the ${receipt.tested.toLocaleString('en-US')} schedules tested got everyone home with less.`
        : `Maya reaches Millbrae at ${clock(train.arrive)}.`,
    ],
  ]
}
