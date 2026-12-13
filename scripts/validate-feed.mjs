import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { unzipSync } from 'fflate'
import network from '../public/data/transit.json' with { type: 'json' }
import { simulate } from '../src/engine.js'
import { exportPack } from '../src/pack.js'

if (!process.argv[2] || !process.argv[3]) {
  console.error('Usage: node scripts/validate-feed.mjs /path/to/gtfs-validator-9.0.1-cli.jar /path/to/reports')
  process.exit(1)
}
const sha = data => createHash('sha256').update(data).digest('hex')
const jar = resolve(process.argv[2]), root = resolve(process.argv[3])
const digest = sha(readFileSync(jar))
if (digest !== '59616efa88ea0abe83feb00bc961f925e7ac6ea5629bf5e0ca8a1cc6cc4e2ccb') {
  throw new Error('Expected the official MobilityData v9.0.1 CLI release. Check the JAR digest.')
}
mkdirSync(root, { recursive: true })
const results = []
for (const scenario of [
  { type: 'delay', station: '24TH', delay: 12, transfer: 1 },
  { type: 'fleet', cut: 20 },
  { type: 'closure', station: '24TH' },
  { type: 'elevator', station: 'MCAR' }
]) {
  const plan = simulate(network, scenario)
  const pack = unzipSync(await exportPack(network, scenario, plan))
  const bytes = pack['replay.gtfs.zip']
  const input = join(root, scenario.type + '.zip')
  const report = join(root, scenario.type)
  writeFileSync(input, bytes)
  execFileSync(process.env.JAVA || 'java', ['-jar', jar, '-i', input, '-o', report, '-c', 'us', '-svu'])
  const { summary, notices } = JSON.parse(readFileSync(join(report, 'report.json')))
  const byLevel = level => notices.filter(n => n.severity === level).reduce((sum, n) => sum + n.totalNotices, 0)
  const errors = byLevel('ERROR')
  const warnings = byLevel('WARNING')
  if (errors || byLevel('CRITICAL') || JSON.parse(readFileSync(join(report, 'system_errors.json'))).notices?.length) {
    process.exitCode = 1
  }
  console.log(scenario.type, summary.counts.Trips, 'trips,', errors, 'errors,', warnings, 'warnings')
  results.push({ scenario: plan.scenario, sha256: sha(bytes), version: summary.validatorVersion,
    date: summary.validatedAt, counts: summary.counts, errors, warnings, notices })
}
writeFileSync(join(root, 'summary.json'), JSON.stringify({ validatorSha256: digest, results }, null, 2) + '\n')
