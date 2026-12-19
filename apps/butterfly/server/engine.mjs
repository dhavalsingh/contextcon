import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { scenarioIds, loadScenario, applyPatch, isDue, nextDueDay } from './world.mjs'
import { extract, extractAssumption, routine, decide, act, adjustEvent, toPatch, simContext, realContext } from './agents.mjs'

export const recordingFile = (scenarioId, eventId) => new URL(`../recordings/${scenarioId}/${eventId}.ndjson`, import.meta.url)
export const realSessionFile = new URL('../.local/real-session.md', import.meta.url)
export const scenarios = scenarioIds.map(id => ({ id, title: loadScenario(id).title }))

let scenario
export let state
export function reset(id = scenario?.id ?? 'butterfly') {
  scenario = loadScenario(id)
  state = {
    scenario: { id, title: scenario.title, summary: scenario.summary },
    scenarios,
    events: scenario.events.map(({ patch, ...shown }) => shown),
    day: 0, events_applied: [],
    decisions: [],
    get decision() { return this.decisions[0] ?? null },
    assumptions: [], checks: [], notifications: [], changes: [], live_only: false,
    world: scenario.world, spend_history: [], transcript: scenario.transcript
  }
}
reset()

export const nextEvent = () => scenario.events[state.events_applied.length]
const ctx = () => simContext(state.world, state.spend_history)
const decisionOf = id => state.decisions.find(d => d.id === id)
const assumptionsOf = decision => state.assumptions.filter(a => a.decision_id === decision.id)
const changesOf = decision => state.changes.filter(c => c.decision_id === decision.id)
const upsert = (list, item) => { const i = list.findIndex(x => x.id === item.id); i < 0 ? list.push(item) : list[i] = item }
const spendPoint = ({ date, spend }) => ({ date, daily_usd: spend.daily_usd, ...('list_price_daily_usd' in spend && { list_price_daily_usd: spend.list_price_daily_usd }) })

// Every state change comes from a stream line, so live runs and replays end in the same state.
export function applyLine(line) {
  if (line.type === 'event') {
    state.day = line.event.day
    state.events_applied.push(line.event.id)
  }
  if (line.type === 'world') {
    state.world = structuredClone(line.world)
    const point = spendPoint(line.world)
    state.spend_history = [...state.spend_history.filter(p => p.date !== point.date), point]
  }
  if (line.type === 'extraction') {
    upsert(state.decisions, line.decision)
    for (const a of line.assumptions)
      if (!state.assumptions.some(b => b.id === a.id)) state.assumptions.push({ decision_id: line.decision.id, ...a })
  }
  if (line.type === 'decision_update') {
    upsert(state.decisions, line.decision)
    state.changes.push(line.change)
    state.live_only = true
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
  const decision = decisionOf(assumption.decision_id)
  send({ type: 'agent_start', agent: 'routine', id: assumption.id })
  const prior = state.checks.filter(c => c.assumption_id === assumption.id)
  let args = null
  try {
    args = await routine({ decision, assumption, others: assumptionsOf(decision).filter(a => a !== assumption), checks: prior, changes: changesOf(decision), send, ctx: ctx() })
  } catch (e) { console.error(`routine ${assumption.id}:`, e.message) }
  const check = args ?? {
    status: prior.at(-1)?.status ?? 'holding',
    summary: 'The routine could not finish this check. The status is carried over from the last check.',
    changed: 'unknown', evidence: [], error: true
  }
  send({ type: 'check', check: { id: `${assumption.id}-${prior.length}`, assumption_id: assumption.id, day: state.day, ...check } })
  send({ type: 'agent_end', agent: 'routine', id: assumption.id, isError: !args })
}

// Urgency 'none' means held back: the message says why it was not sent.
const failedDecision = { urgency: 'none', title: 'Nothing sent', message: 'The decision agent could not finish this run, so nothing was sent.', next_steps: [], assumption_ids: [] }

async function runDecision(decision, send) {
  send({ type: 'agent_start', agent: 'decision', id: decision.id })
  const assumptions = assumptionsOf(decision)
  const ids = new Set(assumptions.map(a => a.id))
  let args = null
  try {
    args = await decide({
      decision, assumptions, checks: state.checks.filter(c => ids.has(c.assumption_id)),
      notifications: state.notifications.filter(n => n.decision_id === decision.id), changes: changesOf(decision), send, ctx: ctx()
    })
  } catch (e) { console.error(`decision ${decision.id}:`, e.message) }
  send({ type: 'notification', notification: { id: `${decision.id}-N-${state.day}-${state.notifications.length}-${Date.now().toString(36)}`, decision_id: decision.id, day: state.day, to: decision.owner, ...(args ?? failedDecision) } })
  send({ type: 'agent_end', agent: 'decision', id: decision.id, isError: !args })
}

const shortExtraction = result => `Live extraction: ${result.decisions.map(d => d.title).join('; ')}. ` +
  `Assumptions: ${result.assumptions.map(a => `${a.id} ${a.statement} (every ${a.cadence_days}d)`).join('; ')}.`

// Live extractor ids, renumbered so assumption ids are unique across decisions.
function numbered({ decisions, assumptions }) {
  const renamed = new Map(decisions.map((d, i) => [d.id, `D${i + 1}`]))
  return {
    decisions: decisions.map((d, i) => ({ ...d, id: `D${i + 1}`, made_on_day: 0, source: `story/${scenario.id}/transcript.md` })),
    assumptions: assumptions.map((a, i) => ({ ...a, id: `A${i + 1}`, decision_id: renamed.get(a.decision_id) ?? 'D1' }))
  }
}

async function extractDecisions(send) {
  send({ type: 'agent_start', agent: 'extractor', id: 'D1' })
  let live = null
  try { live = await extract({ text: scenario.transcript, world: state.world, send, ctx: ctx() }) } catch (e) { console.error('extractor:', e.message) }
  const result = scenario.extraction ?? (live && numbered(live))
  if (live && scenario.extraction) send({ type: 'text', agent: 'extractor', id: 'D1', text: shortExtraction(live) })
  for (const decision of result?.decisions ?? [])
    send({ type: 'extraction', decision, assumptions: result.assumptions.filter(a => (a.decision_id ?? decision.id) === decision.id) })
  send({ type: 'agent_end', agent: 'extractor', id: 'D1', isError: !live })
  return Boolean(result)
}

// After the owner changed a decision, the world agent fits the scripted event to those changes.
async function eventPatch(event, send) {
  if (!state.changes.length || !event.patch.length) return event.patch
  send({ type: 'agent_start', agent: 'world', id: event.id })
  let args = null
  try {
    args = await adjustEvent({ event, changes: state.changes, world: state.world, send, ctx: simContext({ ...state.world, day: event.day, date: event.date }, state.spend_history) })
  } catch (e) { console.error('world agent:', e.message) }
  send({ type: 'text', agent: 'world', id: event.id, text: args?.summary ?? 'The world agent could not finish, so the event applies as scripted.' })
  send({ type: 'agent_end', agent: 'world', id: event.id, isError: !args })
  return args ? toPatch(args.patch) : event.patch
}

export async function runClickLive(event, output) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is missing from the repo root .env')
  const record = !state.live_only
  const { send, lines } = emitter(output)
  const { patch, ...shown } = event
  send({ type: 'event', event: shown })
  const world = applyPatch(structuredClone(state.world), await eventPatch(event, send))
  send({ type: 'world', world: { ...world, day: event.day, date: event.date } })
  if (event.id === scenario.events[0].id && !await extractDecisions(send)) {
    reset(scenario.id)
    throw new Error('The extractor could not finish, so there are no decisions to watch. Try the click again.')
  }
  const due = state.assumptions.filter(a => isDue(a, state.checks, state.day))
  for (const a of state.assumptions.filter(a => !due.includes(a)))
    send({ type: 'routine_skipped', id: a.id, next_due_day: nextDueDay(a, state.checks) })
  await Promise.all(due.map(a => runRoutine(a, send)))
  await Promise.all(state.decisions.map(d => runDecision(d, send)))
  send({ type: 'done' })
  if (!record) return
  if (lines.some(l => l.type === 'agent_end' && l.isError && l.agent !== 'extractor'))
    return console.error(`${event.id}: an agent failed, so the existing recording was kept`)
  const file = recordingFile(scenario.id, event.id)
  mkdirSync(new URL('.', file), { recursive: true })
  writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n')
}

export async function runClickReplay(event, output, speed = 1, isOpen = () => true) {
  const lines = readFileSync(recordingFile(scenario.id, event.id), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const start = Date.now()
  for (const line of lines) {
    const wait = line.t / speed - (Date.now() - start)
    if (wait > 0 && speed < Infinity && isOpen()) await sleep(wait)
    applyLine(line)
    output(line)
  }
}

export const hasRecording = id => existsSync(recordingFile(scenario.id, id))

export async function addAssumption(statement, decision, output) {
  const { send } = emitter(output)
  const assumptions = assumptionsOf(decision)
  send({ type: 'agent_start', agent: 'extractor', id: decision.id })
  let args = null
  try { args = await extractAssumption({ statement, decision, assumptions, send, ctx: ctx() }) } catch {}
  const id = `A${Math.max(0, ...state.assumptions.map(a => Number(a.id.slice(1)) || 0)) + 1}`
  const assumption = {
    id, decision_id: decision.id, quote: statement, ...(args ?? {
      statement, cadence_days: 7, watch_for: 'Any change in the world that would make this statement false.'
    })
  }
  send({ type: 'extraction', decision, assumptions: [...assumptions, assumption] })
  send({ type: 'agent_end', agent: 'extractor', id: decision.id, isError: !args })
  await runRoutine(assumption, send)
  await runDecision(decision, send)
  send({ type: 'done' })
}

// The owner changes a decision: the action agent patches the world, then the decision's routines and agent run once.
export async function actOn(decision, action, output) {
  const { send } = emitter(output)
  send({ type: 'agent_start', agent: 'action', id: decision.id })
  let args = null
  try { args = await act({ decision, action, world: state.world, send, ctx: ctx() }) } catch (e) { console.error('action agent:', e.message) }
  send({ type: 'agent_end', agent: 'action', id: decision.id, isError: !args })
  if (!args) return send({ type: 'error', message: 'The action agent could not turn that into a change, so nothing changed.' })
  const patch = toPatch(args.patch)
  const change = { id: `C${state.changes.length + 1}`, decision_id: decision.id, day: state.day, action, summary: args.summary, patch }
  const history = decision.history ?? [{ day: decision.made_on_day ?? 0, title: decision.title }]
  send({ type: 'decision_update', decision: { ...decision, title: args.title, history: [...history, { day: state.day, title: args.title }] }, change })
  send({ type: 'world', world: applyPatch(structuredClone(state.world), patch) })
  const updated = decisionOf(decision.id)
  await Promise.all(assumptionsOf(updated).map(a => runRoutine(a, send)))
  await runDecision(updated, send)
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
    const notification = { id: `${decision.id}-N-${real.notifications.length}`, decision_id: decision.id, day: 0, date: ctx.date, to: decision.owner, ...(args ?? failedDecision) }
    real.notifications.push(notification)
    send({ type: 'notification', notification })
    send({ type: 'agent_end', agent: 'decision', id: decision.id, isError: !args })
  }))
  send({ type: 'done' })
}
