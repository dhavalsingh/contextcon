// Butterfly's UI state and the one reducer every stream goes through (live, replay, mock).
// The persisted part has the shape of GET /api/state. The rest describes the run in progress.

export const emptyState = {
  scenario: null, scenarios: [], events: [], live_only: false,
  day: null, events_applied: [], decisions: [], changes: [], assumptions: [], checks: [], notifications: [],
  world: null, transcript: '',
  extractions: [], // every extraction event, for the real session view (it can find several decisions)
  running: {},     // node id -> agent kind, while that agent runs
  activity: {},    // node id -> [{kind:'tool', name, status, preview, isError} | {kind:'text', text}] of its latest run
  skipped: {},     // assumption id -> next due day, when its routine was not due on the last click
  arrived: [],     // ids of checks that arrived in the current stream, so the graph pulses only those
  streaming: false,
  error: null,
}

// Older servers send one `decision` and assumptions without decision_id; both read as decisions[0].
export function hydrate(server) {
  const decisions = server.decisions ?? (server.decision ? [server.decision] : [])
  return { ...emptyState, ...server, decisions, assumptions: (server.assumptions || []).map(a => ({ decision_id: decisions[0]?.id, ...a })) }
}

// Graph node id for an agent: routines sit on their assumption, the extractor on the transcript,
// and the action agent beside the decision agent so their activity doesn't overwrite each other.
export const nodeOf = (agent, id) => agent === 'extractor' ? 'source' : agent === 'action' ? `${id}:action` : id

const upsert = (list, item) => list.some(x => x.id === item.id) ? list.map(x => x.id === item.id ? item : x) : [...list, item]

export function apply(state, ev) {
  switch (ev.type) {
    case 'stream_start':
      return { ...state, streaming: true, error: null, running: {}, arrived: [], ...(ev.fresh && { extractions: [], decisions: [], assumptions: [], checks: [], notifications: [] }) }
    case 'event':
      return {
        ...state, day: ev.event.day,
        events_applied: state.events_applied.includes(ev.event.id) ? state.events_applied : [...state.events_applied, ev.event.id],
        skipped: {},
      }
    case 'world':
      return { ...state, world: ev.world }
    case 'extraction': {
      const known = new Map(state.assumptions.map(a => [a.id, a]))
      for (const a of ev.assumptions) known.set(a.id, { decision_id: ev.decision.id, ...a })
      return {
        ...state,
        decisions: upsert(state.decisions, { ...state.decisions.find(d => d.id === ev.decision.id), ...ev.decision }),
        assumptions: [...known.values()],
        extractions: [...state.extractions, { decision: ev.decision, assumptions: ev.assumptions }],
      }
    }
    case 'decision_update':
      return { ...state, decisions: upsert(state.decisions, ev.decision), changes: [...state.changes, ev.change], live_only: true }
    case 'agent_start': {
      const node = nodeOf(ev.agent, ev.id)
      const { [node]: _, ...skipped } = state.skipped
      return { ...state, skipped, running: { ...state.running, [node]: ev.agent }, activity: { ...state.activity, [node]: [] } }
    }
    case 'routine_skipped':
      return { ...state, skipped: { ...state.skipped, [ev.id]: ev.next_due_day } }
    case 'tool': {
      const node = nodeOf(ev.agent, ev.id)
      const items = state.activity[node] || []
      const entry = { kind: 'tool', name: ev.name, status: ev.status, preview: ev.preview, isError: ev.isError }
      const open = ev.status === 'end' ? items.findLastIndex(i => i.kind === 'tool' && i.name === ev.name && i.status === 'start') : -1
      const next = open >= 0 ? items.with(open, entry) : [...items, entry]
      return { ...state, activity: { ...state.activity, [node]: next } }
    }
    case 'text': {
      const node = nodeOf(ev.agent, ev.id)
      const items = state.activity[node] || []
      const last = items.at(-1)
      const next = last?.kind === 'text' ? items.with(-1, { kind: 'text', text: last.text + ev.text }) : [...items, { kind: 'text', text: ev.text }]
      return { ...state, activity: { ...state.activity, [node]: next } }
    }
    case 'check':
      return { ...state, checks: [...state.checks, ev.check], arrived: [...state.arrived, ev.check.id] }
    case 'notification':
      return { ...state, notifications: [...state.notifications, ev.notification] }
    case 'agent_end': {
      const node = nodeOf(ev.agent, ev.id)
      const { [node]: _, ...running } = state.running
      return { ...state, running }
    }
    case 'done':
      return { ...state, running: {}, streaming: false }
    case 'error':
      return { ...state, running: {}, streaming: false, error: ev.message }
    default:
      return state
  }
}

// Derived views. Latest means last in arrival order: an added assumption is checked on a day that already has checks.

export const assumptionsOf = (state, decisionId) => state.assumptions.filter(a => a.decision_id === decisionId)
export const notificationsOf = (state, decisionId) => state.notifications.filter(n => n.decision_id === decisionId)

export function latestCheck(state, assumptionId) {
  return state.checks.findLast(c => c.assumption_id === assumptionId)
}

export function statusOf(state, assumptionId) {
  return latestCheck(state, assumptionId)?.status || 'unknown'
}

// What the decision agent heard on the latest day: each assumption's newest check from that day.
export function reportsOf(state, decisionId) {
  return assumptionsOf(state, decisionId).map(a => state.checks.findLast(c => c.assumption_id === a.id && c.day === state.day)).filter(Boolean)
}

// The decision agent's latest word on the latest day, sent or held back.
export function outcomeOf(state, decisionId) {
  return state.notifications.findLast(n => n.decision_id === decisionId && n.day === state.day)
}

export const isSent = n => n.urgency !== 'none'

const urgencyTone = { none: 'holding', note: 'drifting', alert: 'at_risk', urgent: 'broken' }
const urgencyRank = ['none', 'note', 'alert', 'urgent']
// A decision stays as serious as the worst thing it has been told, until someone changes it.
// After a change, the count starts again from its latest notification up to the change.
export function worstUrgency(state, decisionId) {
  const all = notificationsOf(state, decisionId)
  const changed = state.changes.findLast(c => c.decision_id === decisionId)
  const counted = changed ? all.slice(Math.max(0, all.findLastIndex(n => n.day <= changed.day))) : all
  if (!counted.length) return null
  return urgencyRank[Math.max(...counted.map(n => urgencyRank.indexOf(n.urgency)))]
}
export function decisionTone(state, decisionId) {
  const worst = worstUrgency(state, decisionId)
  return worst ? urgencyTone[worst] : 'unknown'
}

export const STATUS_LABEL = { holding: 'Holding', drifting: 'Drifting', at_risk: 'At risk', broken: 'Broken', unknown: 'Not checked' }
export const URGENCY_LABEL = { none: 'Held back', note: 'Note', alert: 'Alert', urgent: 'Urgent' }
export const toneOfUrgency = u => urgencyTone[u]

export function cadenceLabel(days) {
  if (days === 1) return 'Checked daily'
  if (days === 7) return 'Checked weekly'
  if (days === 30) return 'Checked monthly'
  return `Checked every ${days} days`
}
