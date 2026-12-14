const receiptHash = '04151baa8410452dfb885d7704b129d22ae30bbc57a13610aecd47a915acef3f'
const traceHash = '3a5990589d9c06846c153fa8a4145d07d28b525df084230f2aebab8a5f3da9c2'

async function digest(input) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyRailRecord(network, receipt, trace) {
  if (!globalThis.crypto?.subtle || !receipt) return null
  const { sha256, ...record } = receipt
  if (
    sha256 !== receiptHash ||
    (await digest(JSON.stringify(record))) !== receiptHash ||
    (await digest(JSON.stringify(network) + '\n')) !== record.networkSha256
  )
    return null
  const events =
    trace?.receiptSha256 === sha256 && (await digest(JSON.stringify(trace))) === traceHash ? trace : null
  return { record, events }
}

export async function loadRailRecord(network) {
  async function read(file) {
    try {
      const response = await fetch('/data/' + file + '.json', { signal: AbortSignal.timeout(5000) })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }
  const [receipt, trace] = await Promise.all([read('rail-check'), read('rail-trace')])
  return verifyRailRecord(network, receipt, trace).catch(() => null)
}

export function railProof(evidence, current, { checks, esc, btn, time, nice, ops }) {
  if (!evidence)
    return '<p>The saved network checks are unavailable. You can still run the simulation locally.</p>'
  const { record, events } = evidence
  const match =
    current &&
    record.results.find(
      (row) =>
        [row.a, row.b].includes(current.a) &&
        [row.a, row.b].includes(current.b) &&
        row.at === current.at &&
        row.duration === current.duration &&
        row.fleet === current.fleet &&
        current.seed === 42 &&
        current.transfer === 1,
    )
  const dayTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const tasks = record.board.tasks
    .map((task, i) => {
      const trace = events?.tasks.find((t) => t.id === task.id)
      const summary = [
        'Factory Droid chose four more test conditions and set limits for train spacing, bus turnaround and rider delays.',
        `An independent worker replayed ${record.tested} incidents in Vercel Sandbox. All five checks passed.`,
        'A dispatcher still needs to confirm crews, capacity and transfers.',
      ][i]
      const timeline =
        trace?.events
          .map(
            (e) =>
              `<div class="taskEvent"><time>${dayTime.format(new Date(e.at))}</time><span>${esc(e.type.replace('task.', ''))}</span><span>${esc(e.actor ?? '')}</span></div>`,
          )
          .join('') ?? ''
      return `<details class="taskRecord" ${i === 0 ? 'open' : ''}><summary>${esc(task.label)} <span>${esc(task.state)}</span></summary>
      <p>${summary}</p>${timeline}<code>${esc(task.id)}</code></details>`
    })
    .join('')
  const forLink = current
    ? record.results.filter((row) => [row.a, row.b].includes(current.a) && [row.a, row.b].includes(current.b))
    : []
  return `<section class="savedRail">
    <h3>Vercel Board · ${esc(record.board.channel)}</h3>
    <h2>${record.tested} tests across ${record.links} rail links</h2>
    <p>Saved run · December 13 · Pacific time${current ? (match ? ' · This case was tested.' : ' · The current settings were calculated locally.') : ''}</p>
    ${tasks}
    <details class="taskRecord"><summary>Sandbox results <span>${record.checks.length} passed</span></summary>${checks(record.checks)}
       <code>Factory · ${esc(record.factory.sessionId)}<br>Sandbox · ${esc(record.sandbox.id)}</code>
    </details>
    ${forLink.length ? `<h3>Replay this link</h3>${forLink.map((row) => btn('verifiedRun-' + record.results.indexOf(row), `${time(row.at)} · ${row.duration} min · ${row.fleet} buses <span>${nice(row.affected)} riders ↗</span>`, 'listLink')).join('')}` : ''}
    <div class="evidenceLinks"><a target="_blank" rel="noopener" href="/data/rail-check.json">Droid policy & results ↗</a>
    ${events ? '<a target="_blank" rel="noopener" href="/data/rail-trace.json">Board events ↗</a>' : ''}
    <a target="_blank" rel="noopener" href="https://github.com/kiankyars/metropolis/blob/main/docs/rail-check.md">Method ↗</a></div></section>`
}
