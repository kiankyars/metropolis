import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { createSdkMcpServer, createSession, OutputFormatType, tool } from '@factory/droid-sdk/node'
import { bestRepair, connections, tryHolds, verify } from './verify.mjs'

const reportSchema = z.object({
  headline: z.string().min(4).max(90),
  brief: z.string().min(20).max(420),
  caveat: z.string().min(8).max(230),
  holds: z.array(z.object({
    tripId: z.string().regex(/^\d{7}$/),
    at: z.enum(['24TH', 'DALY']),
    minutes: z.number().int().min(0).max(60)
  }).strict()).length(2)
}).strict()

function object(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}

const outputFormat = {
  type: OutputFormatType.JsonSchema,
  schema: object({
    headline: { type: 'string' }, brief: { type: 'string' }, caveat: { type: 'string' },
    holds: { type: 'array', items: object({
      tripId: { type: 'string' }, at: { type: 'string', enum: ['24TH', 'DALY'] }, minutes: { type: 'integer' }
    }) }
  })
}

export async function dispatch(network, event, { plain = false } = {}) {
  const data = connections(network, event)
  const trials = []
  const mcp = createSdkMcpServer({
    name: 'metropolis',
    tools: [tool('test_holds', 'Return minutes available for both transfers and the Millbrae arrival. First is 24th St, second is Daly City.', {
      busId: z.enum(data.buses.map(t => t.id)),
      busHold: z.number().int().min(0).max(60), trainHold: z.number().int().min(0).max(60)
    }, ({ busId, busHold, trainHold }) => {
      const result = tryHolds(data, busId, busHold, trainHold)
      trials.push(result)
      console.log('Droid tested', JSON.stringify(result))
      return JSON.stringify(result)
    }, { annotations: { readOnlyHint: true } })]
  })
  const options = process.env.DROID_MODEL ? { modelId: process.env.DROID_MODEL } : {}
  const session = await createSession({
    ...options, cwd: import.meta.dirname,
    ...(plain ? { restrictToolIds: ['TodoWrite'] } : {
      mcpServers: [mcp], preloadToolIds: ['mcp:metropolis/test_holds']
    })
  })
  try {
    if (!plain) {
      const tools = await session.listTools()
      const ids = tools.filter(t => t.id.includes('test_holds')).map(t => t.id)
      assert(ids.length === 1, 'Could not identify test_holds. Try --plain for direct structured inference.')
      await session.updateSettings({ restrictToolIds: ids })
    }
    const prompt = `You are planning the last connection during the BART bus bridge on Sunday 15 Nov 2026.
This is a simulation. A delayed train from Antioch arrives at 24th St Mission. Choose ONE of the two final
buses from 24th to Daly City, then connect to the final Millbrae train. All times are minutes after the
start of the service day, so 1500 is 1:00 AM the next day. Each transfer needs at least ${event.transfer}
minute(s) AFTER arrival, including the second one. A hold shifts ALL times of its vehicle equally.
Minimize the sum of both holds, each an integer 0–60. Break ties by earliest final arrival.
${JSON.stringify(data)}
${plain ? '' : 'Use test_holds to compare both alternatives with their minimum feasible holds before deciding.'}
Return holds in order, one for the bus at 24TH, then the train at DALY. Use the original numeric trip IDs as strings.
Write plain English for the dispatcher. Headline up to 75 characters. Brief under 350 characters with BOTH revised
departure times in local 12-hour AM format and why you rejected the other bus. Caveat under 180 characters
asking dispatch to verify the transfer window and vehicle availability. No markdown, URLs, or claims of live action.`
    let feedback = prompt
    for (let attempt = 0; attempt < 2; attempt++) {
      let result
      for await (const msg of session.stream(feedback, { outputFormat, abortSignal: AbortSignal.timeout(100_000) })) {
        if (msg.type === 'result') result = msg
      }
      if (!result?.success) throw new Error(result?.structuredOutputError?.message ?? result?.error?.message ?? 'Factory Droid did not finish')
      try {
        const report = reportSchema.parse(result.structuredOutput)
        const { checks } = verify(network, event, report)
        const failed = checks.filter(c => !c.ok)
        assert(!failed.length, `Rejected checks: ${JSON.stringify(failed)}`)
        return {
          report, factory: {
            sessionId: result.sessionId, model: session.settings.modelId, method: 'Droid SDK',
            durationMs: result.durationMs, rounds: attempt + 1, trials
          }
        }
      } catch (err) {
        if (attempt) throw err
        feedback = `The independent check rejected your result. Correct it and return the entire dispatch record. ${err.message}`
      }
    }
  } finally {
    await session.close()
  }
}

export async function dispatchCli(network, event) {
  const data = connections(network, event)
  const model = process.env.DROID_MODEL || 'claude-opus-5-5'
  const prompt = `Do only the following arithmetic and return one JSON object. No tools or additional text.
A BART planning simulation on 15 November 2026 needs to recover the final connection. An inbound train from Antioch
arrives at 24th Street Mission at the actual time below. Pick one of the two buses to Daly City, then take the last train to Millbrae.
Times are minutes from midnight, 1500 means 1:00 AM the next day. Hold each vehicle by a nonnegative whole number of minutes
up to 60. Holding a bus moves BOTH departure and arrival. The minimum transfer time at EACH connection is ${event.transfer} minutes.
Minimize combined bus and train hold time, breaking ties by earliest Millbrae arrival.
${JSON.stringify(data)}
Return exactly {"headline":"plain English under 70 characters","brief":"both new departure times in local AM format and why rejecting the other bus, under 320 characters","caveat":"ask dispatch to check transfer time and vehicle availability, under 155 characters","holds":[{"tripId":"chosen bus ID","at":"24TH","minutes":0},{"tripId":"final train ID","at":"DALY","minutes":0}],"alternatives":[{"busId":"bus ID","busHold":0,"trainHold":0},{"busId":"other bus ID","busHold":0,"trainHold":0}]} with all placeholders including the zeroes replaced by your calculated values. Use string trip IDs. Give each bus's own minimum feasible holds in alternatives. Omit an alternative if either hold would exceed 60 minutes. No markdown, URLs or claims of real service changes.`
  const cwd = await mkdtemp(join(tmpdir(), 'metropolis-dispatch-'))
  try {
    const { HOME, PATH, USER } = process.env
    const { stdout } = await promisify(execFile)('droid', [
      'exec', '--require-folder-trust', '--disable-builtin-skills', '--only-tools', 'ExitSpecMode',
      '--output-format', 'json', '--model', model, prompt
    ], { cwd, env: { HOME, PATH, USER }, timeout: 120_000 })
    const meta = JSON.parse(stdout)
    const answer = meta.result ?? meta.text ?? meta.output ?? meta.response
    const sessionId = meta.session_id ?? meta.sessionId
    assert(answer && sessionId, `Unexpected Droid fields: ${Object.keys(meta).join(', ')}`)
    const { alternatives, ...body } = typeof answer === 'string'
      ? JSON.parse(answer.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, '')) : answer
    const report = reportSchema.parse(body)
    const trials = alternatives.map(t => tryHolds(data, t.busId, t.busHold, t.trainHold))
    const possible = data.buses.filter(bus => {
      const earliest = Math.max(0, data.inbound.actual + data.transfer - bus.depart)
      return earliest <= 60 && tryHolds(data, bus.id, earliest, 60).feasible
    })
    assert.deepEqual(trials.map(t => t.busId).sort(), possible.map(t => t.id).sort())
    for (const bus of possible) {
      const { best } = bestRepair({ ...data, buses: [bus] })
      assert.deepEqual(trials.find(t => t.busId === bus.id), best)
    }
    assert(verify(network, event, report).checks.every(c => c.ok))
    return {
      report, factory: {
        sessionId, model, method: 'droid exec', durationMs: meta.duration_ms ?? meta.durationMs,
        rounds: 1, trials
      }
    }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
