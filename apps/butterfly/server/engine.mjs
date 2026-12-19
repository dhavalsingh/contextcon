import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { events, extraction, transcript, initialWorld, applyEvent, isDue, nextDueDay } from './world.mjs'
import { extract, extractAssumption, routine, decide, realContext } from './agents.mjs'

export const recordingFile = id => new URL(`../recordings/${id}.ndjson`, import.meta.url)
export const realSessionFile = new URL('../.local/real-session.md', import.meta.url)

export let state
export function reset() {
  state = { day: 0, events_applied: [], decision: null, assumptions: [], checks: [], notifications: [], world: initialWorld(), transcript }
}
reset()

export const nextEvent = () => events[state.events_applied.length]

// Every state change on a click comes from a stream line, so live runs and replays end in the same state.
export function applyLine(line) {
  if (line.type === 'event') {
    const event = events.find(e => e.id === line.event.id)
    applyEvent(state.world, event)
    state.day = event.day
    state.events_applied.push(event.id)
  }
  if (line.type === 'world') state.world = structuredClone(line.world)
  if (line.type === 'extraction') {
    state.decision = line.decision
    for (const a of line.assumptions) if (!state.assumptions.some(b => b.id === a.id)) state.assumptions.push(a)
  }
  if (line.type === 'check') state.checks.push(line.check)
  if (line.type === 'notification') state.notifications.push(line.notification)
}

function emitter(output) {
  const start = Date.now()
  const lines = []
  const send = line => {
    applyLine(line)
    const timed = { ...line, t: Date.now() - start }
    lines.push(timed)
    output(timed)
  }
  return { send, lines }
}

async function runRoutine(assumption, send) {
  const { decision, world, checks } = state
  send({ type: 'agent_start', agent: 'routine', id: assumption.id })
  const prior = checks.filter(c => c.assumption_id === assumption.id)
  let args = null
  try { args = await routine({ decision, assumption, others: state.assumptions.filter(a => a !== assumption), checks: prior, world, send }) } catch (e) { console.error(`routine ${assumption.id}:`, e.message) }
  const check = args ?? {
    status: prior.at(-1)?.status ?? 'holding',
    summary: 'The routine could not finish this check. The status is carried over from the last check.',
    changed: 'unknown', evidence: [], error: true
  }
  send({ type: 'check', check: { id: `${assumption.id}-${prior.length}`, assumption_id: assumption.id, day: state.day, ...check } })
  send({ type: 'agent_end', agent: 'routine', id: assumption.id, isError: !args })
}

async function runDecision(send) {
  const { decision } = state
  send({ type: 'agent_start', agent: 'decision', id: decision.id })
  let args = null
  try { args = await decide({ ...state, send }) } catch (e) { console.error('decision:', e.message) }
  if (args) send({ type: 'notification', notification: { id: `N-${state.day}-${state.notifications.length}-${Date.now().toString(36)}`, decision_id: decision.id, day: state.day, to: decision.owner, ...args } })
  send({ type: 'agent_end', agent: 'decision', id: decision.id, isError: !args })
}

const shortExtraction = result => `Live extraction: ${result.decisions.map(d => d.title).join('; ')}. ` +
  `Assumptions: ${result.assumptions.map(a => `${a.id} ${a.statement} (every ${a.cadence_days}d)`).join('; ')}.`

export async function runClickLive(event, output) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is missing from the repo root .env')
  const { send, lines } = emitter(output)
  const { patch, ...shown } = event
  send({ type: 'event', event: shown })
  send({ type: 'world', world: state.world })
  if (event.id === events[0].id) {
    send({ type: 'agent_start', agent: 'extractor', id: extraction.decision.id })
    let live = null
    try { live = await extract({ text: transcript, world: state.world, send }) } catch {}
    if (live) send({ type: 'text', agent: 'extractor', id: extraction.decision.id, text: shortExtraction(live) })
    send({ type: 'extraction', decision: extraction.decision, assumptions: extraction.assumptions })
    send({ type: 'agent_end', agent: 'extractor', id: extraction.decision.id, isError: !live })
  }
  const due = state.assumptions.filter(a => isDue(a, state.checks, state.day))
  for (const a of state.assumptions.filter(a => !due.includes(a)))
    send({ type: 'routine_skipped', id: a.id, next_due_day: nextDueDay(a, state.checks) })
  await Promise.all(due.map(a => runRoutine(a, send)))
  await runDecision(send)
  send({ type: 'done' })
  if (lines.some(l => l.type === 'agent_end' && l.isError && l.agent !== 'extractor'))
    console.error(`${event.id}: an agent failed, so the existing recording was kept`)
  else writeFileSync(recordingFile(event.id), lines.map(l => JSON.stringify(l)).join('\n') + '\n')
}

export async function runClickReplay(event, output, speed = 1, isOpen = () => true) {
  const lines = readFileSync(recordingFile(event.id), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const start = Date.now()
  for (const line of lines) {
    const wait = line.t / speed - (Date.now() - start)
    if (wait > 0 && speed < Infinity && isOpen()) await sleep(wait)
    applyLine(line)
    output(line)
  }
}

export const hasRecording = id => existsSync(recordingFile(id))

export async function addAssumption(statement, output) {
  const { send } = emitter(output)
  const { decision, assumptions, world } = state
  send({ type: 'agent_start', agent: 'extractor', id: decision.id })
  let args = null
  try { args = await extractAssumption({ statement, decision, assumptions, world, send }) } catch {}
  const id = `A${Math.max(0, ...assumptions.map(a => Number(a.id.slice(1)) || 0)) + 1}`
  const assumption = {
    id, decision_id: decision.id, quote: statement, ...(args ?? {
      statement, cadence_days: 7, watch_for: 'Any change in the world that would make this statement false.'
    })
  }
  send({ type: 'extraction', decision, assumptions: [...assumptions, assumption] })
  send({ type: 'agent_end', agent: 'extractor', id: decision.id, isError: !args })
  await runRoutine(assumption, send)
  await runDecision(send)
  send({ type: 'done' })
}

// The last extraction of a transcript, which "Run checks" then checks against the real world.
export let real = { decisions: [], assumptions: [], checks: [], notifications: [] }

export async function extractTranscript(text, send) {
  send({ type: 'agent_start', agent: 'extractor', id: 'D1' })
  let result = null
  try { result = await extract({ text, world: state.world, send, ctx: realContext() }) } catch {}
  if (result) real = { ...result, checks: [], notifications: [] }
  for (const decision of result?.decisions || [])
    send({ type: 'extraction', decision, assumptions: result.assumptions.filter(a => a.decision_id === decision.id) })
  send({ type: 'agent_end', agent: 'extractor', id: 'D1', isError: !result })
  send(result ? { type: 'done' } : { type: 'error', message: 'The extractor could not finish.' })
}

// One run of every routine and decision agent from the last extraction, with live tools.
export async function runRealChecks(send) {
  const ctx = realContext()
  await Promise.all(real.decisions.map(async decision => {
    const assumptions = real.assumptions.filter(a => a.decision_id === decision.id)
    await Promise.all(assumptions.map(async assumption => {
      send({ type: 'agent_start', agent: 'routine', id: assumption.id })
      const prior = real.checks.filter(c => c.assumption_id === assumption.id)
      let args = null
      try { args = await routine({ decision, assumption, others: assumptions.filter(a => a !== assumption), checks: prior, send, ctx }) } catch (e) { console.error(`real routine ${assumption.id}:`, e.message) }
      const check = { id: `${assumption.id}-${prior.length}`, assumption_id: assumption.id, day: 0, date: ctx.date,
        ...(args ?? { status: prior.at(-1)?.status ?? 'holding', summary: 'The routine could not finish this check.', changed: 'unknown', evidence: [], error: true }) }
      real.checks.push(check)
      send({ type: 'check', check })
      send({ type: 'agent_end', agent: 'routine', id: assumption.id, isError: !args })
    }))
    send({ type: 'agent_start', agent: 'decision', id: decision.id })
    let args = null
    try { args = await decide({ decision, assumptions, checks: real.checks, notifications: real.notifications.filter(n => n.decision_id === decision.id), send, ctx }) } catch (e) { console.error(`real decision ${decision.id}:`, e.message) }
    if (args) {
      const notification = { id: `${decision.id}-N-${real.notifications.length}`, decision_id: decision.id, day: 0, date: ctx.date, to: decision.owner, ...args }
      real.notifications.push(notification)
      send({ type: 'notification', notification })
    }
    send({ type: 'agent_end', agent: 'decision', id: decision.id, isError: !args })
  }))
  send({ type: 'done' })
}
