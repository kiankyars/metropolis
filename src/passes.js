import QRCode from 'qrcode'
import { passengers } from './crowd-pass.js'
import { linkFor, readLink } from './links.js'

const escape = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const clock = (m) =>
  (Math.floor(m / 60) % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (m % 1440 < 720 ? ' AM' : ' PM')
const sheetSize = 4

function dateOf(date, minute) {
  const start = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6), 0, minute)
  return new Date(start).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

// A four-module quiet zone and vector runs keep the code scannable on paper.
function qrCode(url) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
  let path = ''
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue
      const start = x
      while (x + 1 < modules.size && modules.get(y, x + 1)) x++
      path += `M${start + 4} ${y + 4.5}h${x - start + 1}`
    }
  }
  const size = modules.size + 8
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true">
    <rect width="100%" height="100%" fill="white"/><path d="${path}" stroke="black"/></svg>`
}

function card(rider, url, stations, date, holds) {
  const { after } = rider
  const start = after[0].depart
  const end = after.at(-1).arrive
  const nextDay = Math.floor(end / 1440) > Math.floor(start / 1440)
  const stop = (id, time, detail) => `<li>
    <time>${clock(time)}${Math.floor(time / 1440) > Math.floor(start / 1440) ? '<sup>+1</sup>' : ''}</time>
    <div><strong>${escape(stations.get(id))}</strong><small>${detail}</small></div></li>`
  const calls = after.map((leg, i) => {
    const mode = leg.mode === 'train' ? 'Train' : leg.stops.length === 2 ? 'Express bus' : 'Local bus'
    const hold = holds.find((h) => h.tripId === leg.tripId)?.minutes
    const arrival = after[i - 1]?.arrive
    const transfer = i ? `Arrive ${clock(arrival)} · ${leg.depart - arrival} min transfer<br>` : ''
    return stop(
      leg.from,
      leg.depart,
      `${transfer}${mode} ${escape(leg.tripId)}${hold ? ' · +' + hold + ' min hold' : ''}`,
    )
  })
  calls.push(stop(rider.to, end, 'Arrive · ' + (end - start) + ' min total'))
  return `<article data-rider="${escape(rider.id)}">
    <header><b>Metropolis</b><span>${escape(rider.pass === 0 ? `${rider.name} · Rider ${rider.id.slice(6)}` : rider.name)}</span></header>
    <h2>${escape(rider.from)} <span>→</span> ${escape(rider.to)}</h2>
    <p>${dateOf(date, start)} · Pacific time${nextDay ? ' · +1 next day' : ''}</p>
    <ol>${calls.join('')}</ol>
    <footer>
      <a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${qrCode(url)}
        <span><b>Open rider pass ↗</b>Scan or tap to compare both itineraries.
          <small>Simulation only · No fare value</small></span></a>
    </footer>
  </article>`
}

const styles = `
*{box-sizing:border-box}
body{margin:0;background:#eee;color:black;font:10pt/1.25 Arial,Helvetica,sans-serif}
nav,main{max-width:7.68in;margin:auto}
nav,header,h2,a{display:flex;align-items:center;justify-content:space-between}
nav{padding:20px 0;gap:12px}
h1{font-size:15pt;letter-spacing:-.04em}
button{background:black;color:white;border:0;border-radius:5px;padding:10px 16px;font:inherit;font-weight:bold;cursor:pointer}
section{display:grid;grid-template-columns:repeat(2,1fr);gap:.16in;margin-bottom:.16in}
article{display:flex;flex-direction:column;height:5in;background:white;padding:.18in .2in .12in;border:1px solid #aaa;break-inside:avoid}
header{border-top:3pt solid;padding-top:6pt;font-size:9.5pt}
header b,footer small{text-transform:uppercase;font-size:8pt;letter-spacing:.1em}
h2{font-size:27pt;letter-spacing:-.05em;line-height:1;margin:12pt 0 4pt}
h2 span{font-weight:normal;font-size:23pt}
p{margin:0;font-size:9pt}
ol{padding:0;margin:auto 0;list-style:none}
li{display:grid;grid-template-columns:66pt 1fr;position:relative}
time{font-size:10pt;font-weight:bold;font-variant-numeric:tabular-nums}
sup{vertical-align:top;font-size:7pt}
li div{padding:0 0 8pt 11.5pt}
li:last-child div{padding-bottom:0}
li:not(:last-child)::before{content:"";position:absolute;top:6pt;bottom:-6pt;left:66pt;border-left:1.5pt solid}
li::after{content:"";position:absolute;top:2pt;left:63pt;width:5pt;height:5pt;border:1.5pt solid;border-radius:50%;background:white;print-color-adjust:exact}
li:last-child::after{background:black}
strong{display:block;font-size:10pt;letter-spacing:-.018em}
small{display:block;font-size:8.5pt;margin-top:1.5pt}
footer{border-top:1px dashed #999;padding-top:4pt}
a{justify-content:flex-start;gap:8pt;color:inherit;text-decoration:none}
a span{font-size:9pt}
a b{display:block;margin-bottom:4pt;font-size:11pt}
svg{display:block;flex:none;width:1.16in;height:1.16in;margin-left:-.08in}
footer small{margin-top:10pt;letter-spacing:.03em;font-size:7.5pt}
@media screen and (max-width:770px){
  nav,main{max-width:4in;padding-inline:8px}
  section{grid-template-columns:1fr}
  article{height:auto;min-height:5in;padding-inline:4%}
  button{white-space:nowrap}
}
@page{size:letter;margin:.4in}
@media print{
  body{background:white}
  nav{display:none}
  section{break-inside:avoid;margin:0}
  section+section{break-before:page}
}`

export function renderPasses(
  network,
  plan,
  origin = globalThis.location?.origin ?? 'https://metropolis-night-shift.vercel.app',
) {
  const { scenario } = plan
  if (scenario.type !== 'delay' || !plan.checks.every((c) => c.ok)) return null
  const replay = readLink(new URL(linkFor(origin, scenario)).search, network).scenario
  if (scenario.transfer !== replay.transfer || scenario.delay !== replay.delay) return null
  const stations = new Map(network.stations.map((s) => [s.id, s.name]))
  const cards = passengers(network, plan).map((r) =>
    card(r, linkFor(origin, scenario, r.pass ?? r.id), stations, network.date, plan.holds),
  )
  const sheets = []
  for (let i = 0; i < cards.length; i += sheetSize)
    sheets.push('<section>' + cards.slice(i, i + sheetSize).join('') + '</section>')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Metropolis · Rider passes</title><style>${styles}</style></head>
<body><nav><h1>${cards.length} rider passes</h1><button type="button" onclick="window.print()">Print passes</button></nav>
<main>${sheets.join('\n')}</main></body></html>`
}
