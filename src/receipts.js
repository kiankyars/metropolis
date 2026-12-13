// Each digest pins a reviewed run independently of the JSON served from /data.
const records = [
  { file: 'evidence.json', sha256: 'e3c96038a5ce6267bd9de99d743e027d66e4330bd6b36e6f2a13795ec355e75b' },
  { file: 'evidence-slow-walk.json', sha256: '4752c196baf9fc5389c415d40a40d29e00bc5d70208dac458df34b2ed2e2f99d' }
]

async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyReceipt(evidence, network, scenario) {
  if (!evidence || !globalThis.crypto?.subtle || scenario?.type !== 'delay') return false
  try {
    const { sha256, ...record } = evidence
    if (!records.some(r => r.sha256 === sha256)) return false
    if (['type', 'station', 'delay', 'transfer'].some(k => scenario[k] !== record.scenario[k])) return false
    if (record.source !== network.sources.gtfsSha256 || record.sandbox.exitCode !== 0 ||
        !record.factory.sessionId || !record.checks.length || !record.checks.every(c => c.ok === true) ||
        record.board.tasks.map(t => t.state).join(',') !== 'completed,completed,blocked') return false
    if (await digest(JSON.stringify(record)) !== sha256) return false
    // scripts/transit.py writes the compact network followed by a newline.
    return await digest(JSON.stringify(network) + '\n') === record.networkSha256
  } catch {
    return false
  }
}

export async function loadReceipts(network) {
  const entries = await Promise.all(records.map(async ({ file, sha256 }) => {
    try {
      const response = await fetch('/data/' + file, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) return null
      const record = await response.json()
      if (record?.sha256 !== sha256 || !await verifyReceipt(record, network, record.scenario)) return null
      return record
    } catch {
      return null
    }
  }))
  return entries.filter(Boolean)
}

const traceSha256 = '7b4c1d1a56b9b97db27538b32c83cb3b81c893e79d03a822d85b6b1696927688'

export async function verifiedTraces(trace, receipts) {
  if (!trace || !globalThis.crypto?.subtle || !Array.isArray(receipts)) return []
  try {
    if (await digest(JSON.stringify(trace)) !== traceSha256) return []
    const valid = new Set()
    for (const { sha256, ...record } of receipts) {
      if (records.some(r => r.sha256 === sha256) && await digest(JSON.stringify(record)) === sha256) valid.add(sha256)
    }
    return trace.runs.filter(run => valid.has(run.receiptSha256))
  } catch {
    return []
  }
}

export async function loadTraces(receipts) {
  if (!receipts?.length) return []
  try {
    const res = await fetch('/data/trace.json', { signal: AbortSignal.timeout(5000) })
    return res.ok ? await verifiedTraces(await res.json(), receipts) : []
  } catch {
    return []
  }
}
