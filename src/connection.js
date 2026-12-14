import {
  ArrowRight,
  BusFront,
  TrainFront,
  Minus,
  Plus,
  RotateCcw,
  QrCode,
  ChevronRight,
  X,
  FileClock,
} from 'lucide'
import { replayHolds } from './trial.js'

export function connectionState(plan, bus = 0, train = 0) {
  const preview = replayHolds(plan, bus, train)
  const { times, after, riders } = preview
  const { missedBus, missedTrain, busDep, busArr, trainDep, arrives } = times
  const inbound = riders[0].before[0]
  const place = missedBus ? 0 : missedTrain ? 1 : 2
  const verified = plan.holds.every((hold, i) => hold.minutes === preview.holds[i].minutes)
  const transfer = plan.scenario.transfer
  const needTrain = Math.max(0, busArr + transfer - (trainDep - train))
  const action = missedBus
    ? ['bus', plan.holds[0].minutes]
    : missedTrain && needTrain <= 60
      ? ['train', needTrain]
      : null
  const from = [inbound.depart, busDep, trainDep][place]
  const at = [inbound.arrive, busArr, arrives][place]
  const destinations = new Map()
  for (const group of preview.journeys()) {
    if (!destinations.has(group.to)) destinations.set(group.to, { to: group.to, count: 0, served: 0 })
    const dest = destinations.get(group.to)
    dest.count += group.count
    if (group.afterServed) dest.served += group.count
  }
  const stops = ['DALY', 'COLM', 'SSAN', 'SBRN', 'MLBR'].map((id) => destinations.get(id)).filter(Boolean)
  return {
    preview,
    place,
    verified,
    from,
    at,
    inbound,
    bus,
    train,
    action,
    stops,
    transfer,
    stranded: after.stranded,
  }
}

export function drawConnection(state, evidence, { manifest, put, time, stop, btn, primary, iconBtn, svg }) {
  const { preview, verified, inbound, bus, train, action, stops, place, transfer, stranded } = state
  const { busDep, busArr, trainDep, arrives, served } = preview.times
  const { total } = preview.after
  const clock = (t) => time(t, true)
  const title = ['24th St / Mission', 'Daly City', 'Millbrae'][place]
  const short = (id) => ({ SSAN: 'South San Francisco', SBRN: 'San Bruno' })[id] || stop(id)
  const rows = stops
    .map(({ to, count, served }) => {
      const dots = manifest
        .map((p, index) => ({ p, index }))
        .filter(({ p }) => p.to === to)
        .map(({ p, index }, i) => {
          const dot = `<i class="${i < served ? 'made' : ''}"></i>`
          return verified
            ? btn(
                'issue-' + index,
                dot,
                'riderDot',
                `${p.name} · ${short(p.from)} → ${short(to)} · ${time(p.after.at(-1).arrive)}`,
              )
            : dot
        })
        .join('')
      return `<div class="destination"><span>${short(to)}</span><div>${dots}</div><b>${count}</b></div>`
    })
    .join('')
  const note =
    place === 0
      ? `Maya’s train arrives at ${time(inbound.arrive)}. The bus ${busDep < inbound.arrive ? 'left' : 'leaves'} at ${clock(busDep)}.`
      : place === 1
        ? `${served} riders finish here. Maya and ${stranded - 1} others miss the last train.`
        : `All ${total} can get home. Maya arrives at ${time(arrives)}.`
  put(
    'impact',
    `<div class="dispatchPlace">${title}</div><h1 class="${stranded ? 'bad' : 'good'}"><span>${stranded}</span> stranded</h1><p>${note}</p><div class="destinations">${rows}${verified ? '<small>Select a rider for their itinerary.</small>' : ''}</div>`,
  )
  const stepper = (kind, n) =>
    `<div class="stepper">${btn('hold-' + kind + '-less', svg(Minus, 15), '', 'Reduce ' + kind + ' hold by one minute', n === 0 ? 'disabled' : '')}<output>${n} min</output>${btn('hold-' + kind + '-more', svg(Plus, 15), '', 'Extend ' + kind + ' hold by one minute', n === 60 ? 'disabled' : '')}</div>`
  const call = (kind, icon, station, description, arrival, departure, hold, index) => {
    const gap = departure - arrival
    const miss = gap < transfer
    const label =
      gap < 0 ? `${-gap} min too soon` : gap === 0 ? 'No time to transfer' : `${gap} min to transfer`
    return `<div class="calling ${place < index ? 'downline' : ''}">
     <div class="callHead"><strong>${station}</strong><span class="${miss ? 'tooEarly' : 'enough'}">${label}</span></div>
     <div class="arrDep"><span>Arrive</span><time>${clock(arrival)}</time><span>Depart</span><time>${hold ? `<s>${clock(departure - hold)}</s>` : ''}${clock(departure)}</time></div>
     <div class="holdControl">${svg(icon, 16)} ${description} ${stepper(kind, hold)}</div></div>`
  }
  const cta = action
    ? primary(`Hold the ${action[0]} for ${action[1]} min`, 'suggest-' + action[0], ArrowRight)
    : verified
      ? primary(`Open ${total} rider passes`, 'issue', QrCode)
      : primary('Use proposed times', 'suggest-plan', ArrowRight)
  put(
    'dock',
    `<div class="panel dispatcher">
    <div class="panelBody">
    <div class="bar"><h2>Last train to Millbrae</h2>${iconBtn('city', X, 'Back to city')}</div>
    <div class="conditions">${btn('edit', `Train ${preview.scenario.delay} min late · ${transfer} min transfer ${svg(ChevronRight, 14)}`, '', 'Edit delay and transfer time')}</div>
    <div class="stops">
    ${call('bus', BusFront, '24th St / Mission', 'Express bus', inbound.arrive, busDep, bus, 0)}
    ${call('train', TrainFront, 'Daly City', 'Last train', busArr, trainDep, train, 1)}
    <div class="callHead finalStop"><strong>Millbrae</strong><span>${place === 2 ? time(arrives) : 'No connection'}</span></div>
    </div></div>
    <div class="foot">
    ${cta}
    <div class="dispatchActions">${btn(evidence ? 'proof' : 'checks', svg(FileClock, 15) + (evidence ? 'Factory run' : 'Plan checks'), 'back')}${btn('hold-reset', svg(RotateCcw, 14) + 'Reset', 'back')}</div>
    </div></div>`,
  )
}
