import { Download, ArrowRight, X, Radar, RotateCcw } from 'lucide'
import { stressCSV } from './stress.js'
import './sweep.css'

export function startSweep({ network, map, $, btn, iconBtn, svg, put, nice, esc, stop, transfer }) {
  const work = new Worker(new URL('./stress-worker.js', import.meta.url), { type: 'module' })
  const results = new Map()
  const count = network.stations.length
  const options = { type: 'closure', transfer }
  let order = 'before'
  let done = false

  put(
    'impact',
    `<div class="eyebrow city">${svg(Radar, 15)} Network stress test</div>
    <h1>Station closures</h1>
    <p id="closureImpact"></p>
    <div class="sweepKey"><i></i><span id="rankKey"></span></div>`,
  )
  put(
    'dock',
    `<div class="panel">
    <div class="sweepHead">
      <div class="bar"><div class="eyebrow">Riders stranded · Full day</div>${iconBtn('city', X, 'Exit stress test')}</div>
      <div class="switch">${btn('rank-before', 'Before shuttles', 'selected')}${btn('rank-after', 'After shuttles')}</div>
    </div>
    <div id="rankList" class="panelBody"></div>
    <div class="foot">${btn('stressCsv', svg(Download, 16) + 'Export station results', 'primary', '', 'disabled')}</div>
  </div>`,
  )
  put(
    'time',
    `${svg(Radar, 21)}<strong id="sweepTotal">0 / ${count}</strong><span id="sweepStatus" role="status">Preparing the timetable</span>
    <div class="progressLine"><i id="sweepProgress"></i></div>
    <small>${transfer} min transfer · 66,137 journeys</small>
    ${iconBtn('stress', RotateCcw, 'Restart stress test')}`,
  )
  put('mode', '')
  put('mapTools', '')
  map.scan(results, order)
  map.fit()

  function render() {
    const ranked = [...results.values()].sort(
      (a, b) => b[order] - a[order] || b.before - a.before || a.id.localeCompare(b.id),
    )
    const worst = ranked[0]
    const max = worst?.[order] || 1
    $('closureImpact').textContent = worst
      ? `Closing ${stop(worst.id)} strands ${nice(worst.before)} riders. Shuttles cut that to ${nice(worst.after)}.`
      : ''
    const withBus = order === 'after'
    for (const el of document.querySelectorAll('.sweepHead .switch button')) {
      const selected = el.dataset.do === 'rank-' + order
      el.classList.toggle('selected', selected)
      el.setAttribute('aria-pressed', String(selected))
    }
    $('rankKey').textContent = withBus ? 'Still stranded after shuttles' : 'Stranded before shuttles'
    $('app').classList.toggle('recovered', withBus)
    const list = $('rankList')
    const offset = list.scrollTop
    list.innerHTML = ranked
      .map((r) =>
        btn(
          'inspect-' + r.id,
          `<span>${esc(stop(r.id))}</span><b>${nice(r[order])}</b>${svg(ArrowRight, 14)}<i style="width:${(100 * r[order]) / max}%"></i>`,
          'rankRow',
          esc(stop(r.id)) + ' · ' + nice(r[order]) + ' stranded · Inspect plan',
        ),
      )
      .join('')
    list.scrollTop = offset
    $('sweepTotal').textContent = results.size + ' / ' + count
    $('sweepProgress').style.width = (100 * results.size) / count + '%'
    map.scan(results, order)
  }
  function fail() {
    $('sweepStatus').textContent = 'Run interrupted. Restart to retry.'
    work.terminate()
  }
  render()
  work.onerror = fail
  work.onmessage = ({ data }) => {
    if (data.kind === 'result') {
      const r = data.result
      if (!r.ok) {
        fail()
        return
      }
      results.set(r.id, r)
      $('sweepStatus').textContent = 'Checked ' + stop(r.id)
      render()
    } else if (data.kind === 'done' && results.size === count) {
      done = true
      $('sweepStatus').textContent = 'All closures checked'
      $('dock').querySelector('[data-do="stressCsv"]').disabled = false
      work.terminate()
    } else fail()
  }
  work.postMessage({ network, ...options })
  return {
    rank(key) {
      order = key
      render()
      $('rankList').scrollTop = 0
    },
    has(id) {
      return results.has(id)
    },
    csv() {
      if (!done) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(
        new Blob([stressCSV(network, [...results.values()], options)], { type: 'text/csv;charset=utf-8' }),
      )
      a.download = 'metropolis-station-closures.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    },
    end() {
      work.terminate()
      map.scan(null)
      $('app').classList.remove('sweeping', 'recovered')
    },
  }
}
