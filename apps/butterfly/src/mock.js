// ?mock: answers the API in the browser from the story files and recorded streams, keeping
// their original timing (divided by ?speed). Lets the UI run before, or without, the server.
import world from '../story/world.json'
import transcript from '../story/transcript.md?raw'
import hackathon from '../recordings/hackathon.ndjson?raw'
import { apply, emptyState } from './state.js'

const fixtures = import.meta.glob('./dev-fixtures/*.ndjson', { query: '?raw', import: 'default', eager: true })
const streams = { hackathon, ...Object.fromEntries(Object.entries(fixtures).map(([path, raw]) => [path.match(/([\w-]+)\.ndjson$/)[1], raw])) }
const parse = raw => raw.split('\n').filter(Boolean).map(line => JSON.parse(line))
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function createMock({ speed }) {
  const initial = () => ({ day: null, events_applied: [], decision: null, assumptions: [], checks: [], notifications: [], world, transcript })
  let server = initial()

  async function play(lines, onEvent, persist = true) {
    const started = performance.now()
    for (const { t = 0, ...line } of lines) {
      await sleep(t / speed - (performance.now() - started))
      if (persist) server = pick(apply({ ...emptyState, ...server }, line))
      onEvent(line)
    }
  }

  return {
    state: () => structuredClone(server),
    reset: () => { server = initial() },
    stream(path, body, onEvent) {
      const eventId = path.match(/^\/api\/events\/([\w-]+)/)?.[1]
      if (eventId) {
        if (!streams[eventId]) return play([{ type: 'error', message: `No mock stream for ${eventId}.` }], onEvent)
        return play(parse(streams[eventId]), onEvent)
      }
      if (path === '/api/assumptions') return play(addAssumption(body.statement), onEvent)
      if (path === '/api/extract') return play(parse(streams['real-session']), onEvent, false)
      return play([{ type: 'error', message: `Mock has no ${path}.` }], onEvent)
    },
  }

  // A made-up first check for a new assumption, from today's world.
  function addAssumption(statement) {
    const id = `A${server.assumptions.length + 1}`
    const day = server.day ?? 0
    const w = server.world
    const rate = w.spend.rate_limit
    const headroom = Math.round(100 - 100 * rate.peak_tokens_per_minute / rate.tokens_per_minute_limit)
    const status = headroom < 20 ? 'at_risk' : w.rollout.percent > 0 ? 'drifting' : 'holding'
    return [
      { type: 'extraction', decision: server.decision, assumptions: [{ id, statement, cadence_days: 7, watch_for: 'Changes in rollout, spend or rate limits that bear on this.', quote: null }], t: 0 },
      { type: 'agent_start', agent: 'routine', id, t: 300 },
      { type: 'tool', agent: 'routine', id, name: 'get_rollout', status: 'start', isError: false, t: 600 },
      { type: 'tool', agent: 'routine', id, name: 'get_rollout', status: 'end', isError: false, preview: `butterfly-proactive is at ${w.rollout.percent}%, ${w.rollout.audience}.`, t: 1400 },
      { type: 'tool', agent: 'routine', id, name: 'get_spend', status: 'start', isError: false, t: 1700 },
      { type: 'tool', agent: 'routine', id, name: 'get_spend', status: 'end', isError: false, preview: `$${w.spend.daily_usd} a day. ${headroom}% rate limit headroom.`, t: 2500 },
      { type: 'check', check: { id: `${id}-${day}`, assumption_id: id, day, status,
        summary: status === 'holding' ? 'Nothing in rollout or spend argues against it today.' : `At ${w.rollout.percent}% rollout with ${headroom}% rate limit headroom, this needs watching.`,
        changed: 'First check',
        evidence: [{ source: 'PostHog flag', detail: `butterfly-proactive is at ${w.rollout.percent}%.` }, { source: 'Billing', detail: `$${w.spend.daily_usd} a day, peak ${rate.peak_tokens_per_minute / 1000}k of ${rate.tokens_per_minute_limit / 1000}k tokens per minute.` }] }, t: 3000 },
      { type: 'agent_end', agent: 'routine', id, isError: false, t: 3300 },
      { type: 'done', t: 3400 },
    ]
  }
}

const pick = ({ day, events_applied, decision, assumptions, checks, notifications, world, transcript }) =>
  ({ day, events_applied, decision, assumptions, checks, notifications, world, transcript })
