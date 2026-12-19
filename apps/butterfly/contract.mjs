// The contract between Butterfly's agents, server and UI.
// Agents end their turn by calling record_check (routines) or notify (decision agent).
// The server streams NDJSON events (STREAM_EVENTS below) to the UI, one JSON object per line.
import { Type } from 'typebox'

export const STATUSES = ['holding', 'drifting', 'at_risk', 'broken']
export const URGENCIES = ['none', 'note', 'alert', 'urgent']

export const Evidence = Type.Object({
  source: Type.String({ description: 'Where this came from, e.g. "PostHog flag", "Crustdata web search", "#eng Slack"' }),
  detail: Type.String({ description: 'The fact, in one sentence' }),
  url: Type.Optional(Type.String())
})

// Parameters of the record_check tool. The server adds assumption_id, day and id.
export const CheckParams = Type.Object({
  status: Type.Union(STATUSES.map(s => Type.Literal(s))),
  summary: Type.String({ description: 'One sentence: does the assumption still hold, and why' }),
  changed: Type.String({ description: 'What changed since the last check, or "nothing"' }),
  evidence: Type.Array(Evidence, { maxItems: 5 })
})

// Parameters of the notify tool. The server adds decision_id, day, id and to.
export const NotifyParams = Type.Object({
  urgency: Type.Union(URGENCIES.map(u => Type.Literal(u))),
  title: Type.String({ description: 'Short headline for H1' }),
  message: Type.String({ description: 'Two to four sentences: what changed, why it matters for the decision, combined risk' }),
  next_steps: Type.Array(Type.String(), { maxItems: 3 }),
  assumption_ids: Type.Array(Type.String(), { description: 'Assumptions that drove this notification' })
})

/**
 * Stream events, in order for one click. `agent` is 'extractor' | 'routine' | 'decision' | 'action' | 'world';
 * `id` is the assumption id for routines, the event id for the world agent, the decision id otherwise.
 *
 * {type:'event', event}                         the sim event that was applied (from story/events.json)
 * {type:'world', world}                         world object after the event
 * {type:'extraction', decision, assumptions}    extractor output (click 1, or "Add assumption")
 * {type:'agent_start', agent, id}
 * {type:'routine_skipped', id, next_due_day}    routine not due yet on this click
 * {type:'tool', agent, id, name, status:'start'|'end', isError, preview}   preview: short text of the result on 'end'
 * {type:'text', agent, id, text}                streamed model text (optional, for the activity view)
 * {type:'check', check}                         check = {id, assumption_id, day, ...CheckParams}
 * {type:'notification', notification}           notification = {id, decision_id, day, to, ...NotifyParams}
 * {type:'agent_end', agent, id, isError}
 * {type:'decision_update', decision, change}  after an action: decision has the new title and a growing
 *                                             `history` [{day, title}]; change = {id, decision_id, day, action, summary, patch}
 * {type:'done'} | {type:'error', message}
 *
 * Recorded lines (recordings/<eventId>.ndjson) also carry t: milliseconds since the click started, so replay keeps the timing.
 */
export const STREAM_EVENTS = ['event', 'world', 'extraction', 'decision_update', 'agent_start', 'routine_skipped', 'tool', 'text', 'check', 'notification', 'agent_end', 'done', 'error']

/**
 * HTTP API (same origin as the UI):
 * GET  /api/state                      {day, events_applied, decision, assumptions, checks, notifications, world, transcript}
 * POST /api/events/:eventId?mode=live|replay   applies the next event; streams NDJSON. Replay re-sends recordings/<eventId>.ndjson.
 * POST /api/assumptions {statement}    adds an assumption to D1 and runs its first check; streams NDJSON
 * POST /api/reset                      back to before event 1
 * POST /api/extract {transcript}       runs the extractor on any transcript (the "real session" view); streams NDJSON
 */

/**
 * Scenarios, decisions and acting (additions):
 * - A scenario is a folder in story/: scenario.json {id, title, summary}, transcript.md, world.json, events.json,
 *   and optionally extraction.json. Recordings live in recordings/<scenario>/<eventId>.ndjson.
 *   Without extraction.json, click 1 uses the live extractor's result, and its recording keeps that result.
 * - A scenario can have several decisions. Assumptions carry decision_id; checks carry assumption_id;
 *   notifications carry decision_id. Each click runs the due routines, then one decision agent per decision.
 * - A notification with urgency 'none' means the decision agent held it back: it was not sent to the owner.
 *   Its message is the reason. Every decision agent run ends in exactly one notification, sent or held back.
 * - Acting: the owner changes a decision, by clicking one of a notification's next_steps or typing a change.
 *   An action agent turns it into a world patch and a new decision title. The decision's routines and its
 *   decision agent then run once, right away. Later clicks always run live, and when they apply a scripted
 *   event, a world agent adjusts the event's patch for the actions taken so far (e.g. spend after a model switch).
 *
 * HTTP additions:
 * GET  /api/state  adds {scenario: {id, title, summary}, scenarios: [{id, title}], events: [{id, label, day, date, narrative}],
 *                  decisions: [...], changes: [...], live_only: boolean, spend_history: [{date, daily_usd, list_price_daily_usd?}]}.
 *                  `decision` stays as decisions[0] for older clients.
 * - After a change, a click with a scripted patch first runs the world agent: agent_start, a `text` line with its
 *   one-line summary, agent_end (agent 'world', id = event id), then the world line.
 * POST /api/assumptions {statement, decision_id?}  decision_id defaults to decisions[0]
 * POST /api/scenario {id}                     switch scenario and reset
 * POST /api/decisions/:id/act {action}        streams NDJSON: agent_start/tool/agent_end for agent 'action',
 *                                             decision_update, world, then checks and one notification
 */
