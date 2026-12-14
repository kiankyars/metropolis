import { searchHolds } from './frontier.js'

const colors = ['#6fdbb2', '#f4bc69', '#ed785f']
const coordinate = (value) => Math.min(60, Math.max(0, value))
const unit = (n) => (100 * (n + 0.5)) / 61 + '%'

function plot(node, route, plan) {
  const canvas = node.querySelector('canvas')
  const cursor = node.querySelector('i')
  const output = node.querySelector('output')
  const ctx = canvas.getContext('2d')
  const total = plan.before.total
  for (let y = 0; y <= 60; y++)
    for (let x = 0; x <= 60; x++) {
      const stranded = route.cells[y * 61 + x]
      ctx.fillStyle = colors[stranded === 0 ? 0 : stranded === total ? 2 : 1]
      ctx.fillRect(x * 6, (60 - y) * 6, 5, 5)
    }
  let bus, train
  function inspect(x, y) {
    bus = coordinate(x)
    train = coordinate(y)
    const count = route.cells[train * 61 + bus]
    cursor.style.left = unit(bus)
    cursor.style.top = unit(60 - train)
    output.textContent = `Bus +${bus} · Train +${train} · ${count} stranded`
    output.style.color = colors[count === 0 ? 0 : count === total ? 2 : 1]
  }
  const reset = () => inspect(route.best.bus, route.best.train)
  reset()
  const point = (e) => {
    const rect = canvas.getBoundingClientRect()
    inspect(
      Math.floor(((e.clientX - rect.left) * 61) / rect.width),
      60 - Math.floor(((e.clientY - rect.top) * 61) / rect.height),
    )
  }
  canvas.onpointermove = canvas.onpointerdown = point
  canvas.onpointerleave = canvas.onblur = reset
  canvas.onkeydown = (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!move) return
    e.preventDefault()
    inspect(bus + move[0], train + move[1])
  }
}

export function showSearch(container, plan) {
  const results = searchHolds(plan)
  const all = plan.before.total
  const transfer = [...plan.journeys()].filter((g) => g.to !== 'DALY').reduce((n, g) => n + g.count, 0)
  container.innerHTML = `<div class="holdCharts">${results
    .map(
      ({ name, best }) => `
    <figure>
      <figcaption>${name} bus <b>${best.bus + best.train} min</b></figcaption>
      <div class="matrix">
        <canvas tabindex="0" width="366" height="366" aria-label="${name} bus. Move the pointer or use arrow keys to test holds from 0 to 60 minutes."></canvas>
        <i></i><span class="yAxis">Train hold ↑</span><span class="xAxis">Bus hold →</span><span class="min">0</span><span class="trainMax">60</span><span class="busMax">60</span>
      </div>
      <output aria-live="polite"></output>
    </figure>`,
    )
    .join('')}</div>
    <div class="matrixKey">${[0, transfer, all].map((n, i) => `<span><i style="background:${colors[i]}"></i>${n} stranded</span>`).join('')}</div>`
  container.querySelectorAll('figure').forEach((fig, i) => plot(fig, results[i], plan))
}
