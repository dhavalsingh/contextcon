// ?mock: answers the API in the browser from the story files and recorded streams, keeping
// their original timing (divided by ?speed). Lets the UI run before, or without, the server.
// Streams come from recordings/<scenario>/, or from dev-fixtures/<scenario>/ until a scenario is recorded.
import { apply, emptyState } from './state.js'

const files = import.meta.glob('../story/*/*.json', { import: 'default', eager: true })
const transcripts = import.meta.glob('../story/*/transcript.md', { query: '?raw', import: 'default', eager: true })
const raw = import.meta.glob(['./dev-fixtures/*/*.ndjson', '../recordings/*/*.ndjson', './dev-fixtures/real-session.ndjson'], { query: '?raw', import: 'default', eager: true })
// 'butterfly/ship-5' -> its lines. Recordings come after dev-fixtures in the glob, so they win.
const streams = Object.fromEntries(Object.entries(raw).map(([path, text]) => [path.replace(/^(\.\.\/recordings|\.\/dev-fixtures)\/|\.ndjson$/g, ''), text]))
const story = (scenario, name) => files[`../story/${scenario}/${name}.json`]
const scenarios = Object.keys(files).filter(p => p.endsWith('/scenario.json')).map(p => files[p])
const parse = text => text.split('\n').filter(Boolean).map(line => JSON.parse(line))
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function patchWorld(world, ops) {
  const next = structuredClone(world)
  for (const { op, path, value } of ops) {
    const keys = path.split('.')
    const last = keys.pop()
    const parent = keys.reduce((o, k) => o[k], next)
    if (op === 'append') parent[last].push(value)
    else parent[last] = value
  }
  return next
}

export function createMock({ speed }) {
  const initial = id => ({
    scenario: scenarios.find(s => s.id === id), live_only: false,
    day: null, events_applied: [], decisions: [], changes: [], assumptions: [], checks: [], notifications: [],
    world: story(id, 'world'), transcript: transcripts[`../story/${id}/transcript.md`],
  })
  let server = initial('butterfly')
  let acted = [] // names of the action fixtures played, to pick the matching stream for the next click
  const id = () => server.scenario.id

  async function play(lines, onEvent, persist = true) {
    const started = performance.now()
    for (const { t = 0, ...line } of lines) {
      await sleep(t / speed - (performance.now() - started))
      if (persist) server = pick(apply({ ...emptyState, ...server }, line))
      onEvent(line)
    }
  }

  return {
    state: () => structuredClone({
      ...server,
      scenarios: scenarios.map(({ id, title }) => ({ id, title })),
      events: story(id(), 'events').map(({ patch, ...event }) => event),
    }),
    reset: () => { server = initial(id()); acted = [] },
    scenario: next => { server = initial(next); acted = [] },
    stream(path, body, onEvent) {
      const eventId = path.match(/^\/api\/events\/([\w-]+)/)?.[1]
      if (eventId) return play(clickLines(eventId), onEvent)
      const decisionId = path.match(/^\/api\/decisions\/([\w-]+)\/act$/)?.[1]
      if (decisionId) return play(actLines(decisionId, body.action), onEvent)
      if (path === '/api/assumptions') return play(addAssumption(body.statement, body.decision_id), onEvent)
      if (path === '/api/extract') return play(parse(streams['real-session']), onEvent, false)
      return play([{ type: 'error', message: `Mock has no ${path}.` }], onEvent)
    },
  }

  // After an action, clicks run "live": a stream written for that action if there is one,
  // otherwise the recording with the actions' patches laid over its world.
  function clickLines(eventId) {
    const after = streams[`${id()}/${eventId}.after-${acted.join('.')}`]
    if (server.live_only && after) return parse(after)
    const recorded = streams[`${id()}/${eventId}`]
    if (!recorded) return [{ type: 'error', message: `No mock stream for ${eventId}.` }]
    const patches = server.changes.flatMap(c => c.patch || [])
    return parse(recorded).map(line => line.type === 'world' && patches.length ? { ...line, world: patchWorld(line.world, patches) } : line)
  }

  // The hand-written action stream when the action and day match it, otherwise a made-up one:
  // the decision takes the action as its title, its routines re-check, and the agent holds back.
  function actLines(decisionId, action) {
    const name = `act-${decisionId}`
    const fixture = streams[`${id()}/${name}`] && parse(streams[`${id()}/${name}`])
    const change = fixture?.find(l => l.type === 'decision_update')?.change
    if (change?.action === action && change.day === server.day && !acted.includes(name)) {
      acted.push(name)
      return fixture
    }
    acted.push('typed')
    const decision = server.decisions.find(d => d.id === decisionId)
    const day = server.day ?? 0
    const n = server.changes.length + 1
    const title = action.trim().replace(/\.$/, '')
    const history = [...(decision.history || [{ day: decision.made_on_day, title: decision.title }]), { day, title }]
    const owned = server.assumptions.filter(a => a.decision_id === decisionId)
    const lines = [
      { type: 'agent_start', agent: 'action', id: decisionId, t: 0 },
      { type: 'tool', agent: 'action', id: decisionId, name: 'change_decision', status: 'start', isError: false, t: 500 },
      { type: 'tool', agent: 'action', id: decisionId, name: 'change_decision', status: 'end', isError: false, preview: title, t: 1600 },
      { type: 'agent_end', agent: 'action', id: decisionId, isError: false, t: 1700 },
      { type: 'decision_update', decision: { ...decision, title, history },
        change: { id: `C${n}`, decision_id: decisionId, day, action, summary: `${decision.owner} changed the decision: ${title}.`, patch: [] }, t: 1750 },
      { type: 'world', world: server.world, t: 1800 },
    ]
    owned.forEach((a, i) => {
      const last = server.checks.findLast(c => c.assumption_id === a.id)
      lines.push(
        { type: 'agent_start', agent: 'routine', id: a.id, t: 1900 },
        { type: 'check', check: { id: `${a.id}-${day}-C${n}`, assumption_id: a.id, day, status: last?.status || 'holding',
          summary: last?.summary || 'Checked after the change.', changed: `The decision changed to "${title}".`, evidence: last?.evidence || [] }, t: 2600 + i * 250 },
        { type: 'agent_end', agent: 'routine', id: a.id, isError: false, t: 2620 + i * 250 })
    })
    const t = 2800 + owned.length * 250
    const open = owned.filter(a => !['holding', undefined].includes(server.checks.findLast(c => c.assumption_id === a.id)?.status)).map(a => a.id)
    const notification = open.length
      ? { urgency: 'note', title: `The change leaves ${open.join(' and ')} where they were`, message: `${decision.owner} changed the decision, but ${open.join(' and ')} still read the same on the re-check.`, next_steps: [], assumption_ids: open }
      : { urgency: 'none', title: 'Nothing new after the change', message: `The assumptions read the same after the change, so there is nothing new to tell ${decision.owner}.`, next_steps: [], assumption_ids: [] }
    lines.push(
      { type: 'agent_start', agent: 'decision', id: decisionId, t },
      { type: 'notification', notification: { id: `N-${day}-${decisionId}-C${n}`, decision_id: decisionId, day, to: decision.owner, ...notification }, t: t + 1200 },
      { type: 'agent_end', agent: 'decision', id: decisionId, isError: false, t: t + 1220 },
      { type: 'done', t: t + 1250 })
    return lines.sort((a, b) => a.t - b.t)
  }

  // A made-up first check for a new assumption, from today's world.
  function addAssumption(statement, decisionId = server.decisions[0]?.id) {
    const id = `A${Math.max(0, ...server.assumptions.map(a => Number(a.id.slice(1)) || 0)) + 1}`
    const day = server.day ?? 0
    const w = server.world
    const rate = w.spend.rate_limit
    const headroom = Math.round(100 - 100 * rate.peak_tokens_per_minute / rate.tokens_per_minute_limit)
    const status = headroom < 20 ? 'at_risk' : w.rollout.percent > 0 ? 'drifting' : 'holding'
    return [
      { type: 'extraction', decision: server.decisions.find(d => d.id === decisionId), assumptions: [{ id, decision_id: decisionId, statement, cadence_days: 7, watch_for: 'Changes in rollout, spend or rate limits that bear on this.', quote: null }], t: 0 },
      { type: 'agent_start', agent: 'routine', id, t: 300 },
      { type: 'tool', agent: 'routine', id, name: 'get_rollout', status: 'start', isError: false, t: 600 },
      { type: 'tool', agent: 'routine', id, name: 'get_rollout', status: 'end', isError: false, preview: `${w.rollout.flag} is at ${w.rollout.percent}%, ${w.rollout.audience}.`, t: 1400 },
      { type: 'tool', agent: 'routine', id, name: 'get_spend', status: 'start', isError: false, t: 1700 },
      { type: 'tool', agent: 'routine', id, name: 'get_spend', status: 'end', isError: false, preview: `$${w.spend.daily_usd} a day. ${headroom}% rate limit headroom.`, t: 2500 },
      { type: 'check', check: { id: `${id}-${day}`, assumption_id: id, day, status,
        summary: status === 'holding' ? 'Nothing in rollout or spend argues against it today.' : `At ${w.rollout.percent}% rollout with ${headroom}% rate limit headroom, this needs watching.`,
        changed: 'First check',
        evidence: [{ source: 'PostHog flag', detail: `${w.rollout.flag} is at ${w.rollout.percent}%.` }, { source: 'Billing', detail: `$${w.spend.daily_usd} a day, peak ${rate.peak_tokens_per_minute / 1000}k of ${rate.tokens_per_minute_limit / 1000}k tokens per minute.` }] }, t: 3000 },
      { type: 'agent_end', agent: 'routine', id, isError: false, t: 3300 },
      { type: 'done', t: 3400 },
    ]
  }
}

const pick = ({ scenario, live_only, day, events_applied, decisions, changes, assumptions, checks, notifications, world, transcript }) =>
  ({ scenario, live_only, day, events_applied, decisions, changes, assumptions, checks, notifications, world, transcript })
