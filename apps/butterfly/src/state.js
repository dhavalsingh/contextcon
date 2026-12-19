// Butterfly's UI state and the one reducer every stream goes through (live, replay, mock).
// The persisted part has the shape of GET /api/state. The rest describes the run in progress.

export const emptyState = {
  day: null, events_applied: [], decision: null, assumptions: [], checks: [], notifications: [],
  world: null, transcript: '',
  extractions: [], // every extraction event, for the real session view (it can find several decisions)
  running: {},     // node id -> agent kind, while that agent runs
  activity: {},    // node id -> [{kind:'tool', name, status, preview, isError} | {kind:'text', text}] of its latest run
  skipped: {},     // assumption id -> next due day, when its routine was not due on the last click
  streaming: false,
  error: null,
}

// events_applied is a list of event ids; a count from the server becomes the first n ids.
export function hydrate(serverState, eventIds = []) {
  const applied = serverState.events_applied
  return { ...emptyState, ...serverState, events_applied: typeof applied === 'number' ? eventIds.slice(0, applied) : applied || [] }
}

// Graph node id for an agent: routines sit on their assumption, the extractor on the transcript.
export const nodeOf = (agent, id) => agent === 'extractor' ? 'source' : id

export function apply(state, ev) {
  switch (ev.type) {
    case 'stream_start':
      return { ...state, streaming: true, error: null, running: {} }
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
      for (const a of ev.assumptions) known.set(a.id, a)
      return {
        ...state, decision: state.decision?.id && state.decision.id !== ev.decision.id ? state.decision : ev.decision,
        assumptions: [...known.values()],
        extractions: [...state.extractions, { decision: ev.decision, assumptions: ev.assumptions }],
      }
    }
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
      return { ...state, checks: [...state.checks, ev.check] }
    case 'notification':
      return { ...state, notifications: [...state.notifications, ev.notification] }
    case 'agent_end': {
      const node = nodeOf(ev.agent, ev.id)
      const { [node]: _, ...running } = state.running
      return { ...state, running, error: ev.isError ? `The ${ev.agent} agent for ${ev.id} failed.` : state.error }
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

export function latestCheck(state, assumptionId) {
  return state.checks.findLast(c => c.assumption_id === assumptionId)
}

export function statusOf(state, assumptionId) {
  return latestCheck(state, assumptionId)?.status || 'unknown'
}

export function latestNotification(state) {
  return state.notifications.at(-1)
}

const urgencyTone = { none: 'holding', note: 'drifting', alert: 'at_risk', urgent: 'broken' }
export function decisionTone(state) {
  const n = latestNotification(state)
  return n ? urgencyTone[n.urgency] : 'unknown'
}

export const STATUS_LABEL = { holding: 'Holding', drifting: 'Drifting', at_risk: 'At risk', broken: 'Broken', unknown: 'Not checked' }
export const URGENCY_LABEL = { none: 'All clear', note: 'Note', alert: 'Alert', urgent: 'Urgent' }
export const toneOfUrgency = u => urgencyTone[u]

export function cadenceLabel(days) {
  if (days === 1) return 'Checked daily'
  if (days === 7) return 'Checked weekly'
  if (days === 30) return 'Checked monthly'
  return `Checked every ${days} days`
}
