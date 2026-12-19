import { Agent } from '@earendil-works/pi-agent-core'
import { createModels } from '@earendil-works/pi-ai'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { Type } from 'typebox'
import { CheckParams, NotifyParams, STATUSES } from '../contract.mjs'
import { worldTools } from './world.mjs'
import { realTools } from './real-tools.mjs'

try { process.loadEnvFile(new URL('../../../.env', import.meta.url)) } catch {}
const models = createModels()
models.setProvider(openaiProvider())
// GPT-6.2 Sol is newer than Pi's bundled catalog, so it reuses the catalog entry of a model on the same API.
const model = { ...models.getModel('openai', 'gpt-5.4-mini'), id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' }
const MAX_TOOL_CALLS = 8
const TIMEOUT_MS = 120000

const simulation = world => `You run inside Butterfly's demo simulation. The sim date is ${world.date} (day ${world.day} since the decision was made). Tools return the simulated world of Crustdata, an AI-first company, as of that date. Treat what they return as the truth for this run.`

const SIM_VALUE_RULES = `Web search is noisy and full of vendor claims. For assumptions about which model is best, cheapest or best value, including deals and discounts, the status comes from our own evals: call get_evals and report our numbers, not the vendor's. A competitor counts only if get_evals has a row for it. A verified model within about 3 points of the current model's score at less than half its cost means the current choice is no longer a fair price: at_risk. A verified model that scores higher and costs less: broken. With no such row, the assumption is holding: unverified claims never move a status, they only go in the summary as something to verify.`

// Where an agent runs: the demo's simulated world, or the real one with live tools.
export const simContext = world => ({ preamble: simulation(world), tools: worldTools(() => world), date: world.date, day: world.day, rules: SIM_VALUE_RULES })
export const realContext = () => {
  const date = new Date().toISOString().slice(0, 10)
  return {
    date, day: 0, tools: realTools(),
    preamble: `You run against the real world. Today is ${date}. The decision came from a real coding session in which a person and coding agents built a hackathon project in the repo github.com/dhavalsingh/contextcon. Your tools are live: Crustdata web search, public web pages, and the repo's tracked files and commits.`,
    rules: 'Web results are noisy. Move a status only on evidence from a credible source: official docs, pricing pages, release notes, or the repo itself. Use repo_search or repo_log to see what the code does today when the assumption is about the project. Unverified claims go in the summary as something to verify, and do not change the status.'
  }
}

const resultText = result => result?.content?.filter(c => c.type === 'text').map(c => c.text).join('\n') ?? ''
const preview = s => s.replace(/\s+/g, ' ').slice(0, 240)

// Runs one agent until it calls `final`. Returns the final tool's args, or null.
async function runAgent({ kind, id, systemPrompt, prompt, tools, final, send, thinkingLevel = 'medium' }) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is missing from the repo root .env')
  let args = null
  let calls = 0
  const finalTool = {
    name: final.name, label: final.name, description: final.description, parameters: final.parameters,
    execute: async (_id, a) => {
      args ??= a
      return { content: [{ type: 'text', text: 'Recorded.' }], details: {}, terminate: true }
    }
  }
  const agent = new Agent({
    initialState: { model, systemPrompt, thinkingLevel, messages: [], tools: [...tools, finalTool] },
    getApiKey: () => process.env.OPENAI_API_KEY,
    streamFn: (m, context, options) => models.streamSimple(m, context, { ...options, maxTokens: 4000 }),
    beforeToolCall: async ({ toolCall }) => toolCall.name !== final.name && ++calls > MAX_TOOL_CALLS
      ? { block: true, reason: `Tool limit reached. Call ${final.name} now with what you have.` } : undefined
  })
  agent.subscribe(e => {
    if (e.type === 'tool_execution_start' && e.toolName !== final.name)
      send({ type: 'tool', agent: kind, id, name: e.toolName, status: 'start', isError: false })
    if (e.type === 'tool_execution_end' && e.toolName !== final.name)
      send({ type: 'tool', agent: kind, id, name: e.toolName, status: 'end', isError: e.isError, preview: preview(resultText(e.result)) })
    if (e.type === 'message_end' && e.message.role === 'assistant') {
      const said = e.message.content.filter(c => c.type === 'text').map(c => c.text).join('').trim()
      if (said) send({ type: 'text', agent: kind, id, text: said })
    }
  })
  const timeout = setTimeout(() => agent.abort(), TIMEOUT_MS)
  try {
    await agent.prompt(prompt)
    if (!args && !agent.state.errorMessage)
      await agent.prompt(`You ended without calling ${final.name}. Call ${final.name} now. It is the only way to finish.`)
  } catch (e) { console.error(`${kind} ${id}:`, e.message) } finally {
    clearTimeout(timeout)
  }
  return args
}

const Assumption = Type.Object({
  id: Type.String({ description: 'A1, A2, ... in order' }),
  decision_id: Type.String({ description: 'The decision this assumption sits under, e.g. D1' }),
  statement: Type.String({ description: 'The assumption in one short sentence, as a claim that can stop being true' }),
  cadence_days: Type.Integer({ minimum: 1, maximum: 30, description: 'How often to re-check it, in days' }),
  watch_for: Type.String({ description: 'What change in the world would make it stop holding, and where to look' }),
  quote: Type.String({ description: 'The exact words from the transcript that show the assumption' })
})
const Extraction = Type.Object({
  decisions: Type.Array(Type.Object({
    id: Type.String({ description: 'D1, D2, ... in order' }),
    title: Type.String({ description: 'The decision in a short imperative sentence' }),
    owner: Type.String({ description: 'Who made it, as named in the transcript' })
  }), { minItems: 1, maxItems: 6 }),
  assumptions: Type.Array(Assumption, { minItems: 1, maxItems: 20 })
})
const cadenceGuide = 'Pick cadence_days by how fast the underlying fact can change: 1 for usage, rollout and spend; 3 for fast-moving markets such as model releases and prices; 7 for quality, vendor terms and deploy config; 30 for contracts and commercial deals.'

export async function extract({ text, world, send, ctx = simContext(world) }) {
  return runAgent({
    kind: 'extractor', id: 'D1', send, tools: [],
    final: { name: 'record_extraction', description: 'Record the decisions and the assumptions behind them.', parameters: Extraction },
    systemPrompt: `${ctx.preamble}

You are Butterfly's extractor. You read a transcript of a person working with a coding agent. Find the decisions they made that a later change in the world could make wrong, such as choices of model, vendor, provider key, hosting or architecture. Skip small coding steps. For each decision, list the assumptions it rests on: things the person took as true, said out loud or implied. ${cadenceGuide} Quote the transcript exactly. Then call record_extraction once.`,
    prompt: `Transcript:\n\n${text}`
  })
}

export async function extractAssumption({ statement, decision, assumptions, world, send }) {
  const AddParams = Type.Object({
    statement: Type.String({ description: 'The assumption, cleaned up into one short sentence' }),
    cadence_days: Assumption.properties.cadence_days,
    watch_for: Assumption.properties.watch_for
  })
  return runAgent({
    kind: 'extractor', id: decision.id, send, tools: [],
    final: { name: 'record_assumption', description: 'Record the new assumption and its routine.', parameters: AddParams },
    systemPrompt: `${simulation(world)}

You are Butterfly's extractor. A person adds an assumption to a decision by typing one sentence. Turn it into an assumption record with a routine. ${cadenceGuide} Call record_assumption once.`,
    prompt: `Decision ${decision.id}: ${decision.title}
Existing assumptions:
${assumptions.map(a => `- ${a.id}: ${a.statement}`).join('\n')}

New assumption, as typed: ${statement}`
  })
}

const STATUS_GUIDE = `Statuses:
- holding: still true.
- drifting: the conditions it relies on have started to change, but nothing is going wrong yet. Worth watching.
- at_risk: largely false now, or likely to cause real harm (cost, compliance, reliability) soon, or, for assumptions about price or value, a verified option (one in our evals) now beats the choice on score or on cost. Someone should look.
- broken: no longer true, or already causing harm, such as customer data going through a vendor without terms, failing requests, or limits nearly hit. The decision is exposed.`

const checkLines = checks => checks.length
  ? checks.map(c => `- day ${c.day}: ${c.status}. ${c.summary} Changed: ${c.changed}`).join('\n')
  : '- none yet, this is the first check'

export async function routine({ decision, assumption, others, checks, world, send, ctx = simContext(world) }) {
  return runAgent({
    kind: 'routine', id: assumption.id, send, tools: ctx.tools,
    final: { name: 'record_check', description: 'Record the result of this check. Call it once, at the end.', parameters: CheckParams },
    systemPrompt: `${ctx.preamble}

You are an assumption routine in Butterfly. You check whether one assumption behind a decision still holds today.
Use the tools that fit what the assumption says to watch for, usually two to five calls. Read numbers carefully and compare them with earlier checks. If nothing relevant changed since your last check, keep its status.
${ctx.rules}
${STATUS_GUIDE}
Judge only this assumption. The other assumptions under the decision have their own routines, so problems that belong to them do not change this status. Give concrete evidence with numbers and sources, and links when a tool gave one. If you searched the web, include the most relevant search result as evidence with source "Crustdata web search" and its link, even when the status comes from our evals. Then call record_check once.`,
    prompt: `Decision ${decision.id}: ${decision.title} (owner ${decision.owner}, made on day ${decision.made_on_day ?? 0})
Assumption ${assumption.id}: ${assumption.statement}
Said as: "${assumption.quote}"
Watch for: ${assumption.watch_for}
Re-checked every ${assumption.cadence_days} day(s).
Other assumptions, checked separately: ${others.map(a => `${a.id} ${a.statement}`).join('; ')}

Earlier checks:
${checkLines(checks.slice(-2))}

Check it now, as of ${ctx.date}.`
  })
}

const RANK = Object.fromEntries(STATUSES.map((s, i) => [s, i]))
const trend = (latest, previous) => !previous ? 'first check' : RANK[latest.status] > RANK[previous.status] ? 'worse' : RANK[latest.status] < RANK[previous.status] ? 'better' : 'same'

export async function decide({ decision, assumptions, checks, notifications, world, send, ctx = simContext(world) }) {
  const lines = assumptions.map(a => {
    const [previous, latest] = [-2, -1].map(i => checks.filter(c => c.assumption_id === a.id).at(i))
    if (!latest) return `${a.id}: ${a.statement}\n  no check yet`
    const reported = notifications.filter(n => n.assumption_ids.includes(a.id)).at(-1)
    return `${a.id}: ${a.statement}
  latest (day ${latest.day}): ${latest.status}. ${latest.summary}
  previous: ${previous ? `day ${previous.day}, ${previous.status}` : 'none'}. Trend: ${trend(latest, previous)}.
  last reported to ${decision.owner}: ${reported ? `day ${reported.day} (${reported.urgency})` : 'never'}
  evidence: ${latest.evidence.map(e => `${e.source}: ${e.detail}${e.url ? ` (${e.url})` : ''}`).join('; ') || 'none'}`
  })
  const sent = notifications.length
    ? notifications.map(n => `- day ${n.day}, ${n.urgency}, about ${n.assumption_ids.join(', ')}: ${n.title}. ${n.message}`).join('\n')
    : '- none yet'
  return runAgent({
    kind: 'decision', id: decision.id, send, tools: [],
    final: { name: 'notify', description: `Tell ${decision.owner} what they need to know about this decision. Call it once.`, parameters: NotifyParams },
    systemPrompt: `${ctx.preamble}

You are the decision agent for one decision in Butterfly. Routines have checked each assumption behind it. You decide whether ${decision.owner} needs to hear about it, how urgently, and what to say.
${STATUS_GUIDE}
Urgency is about what is new since your last notification, not the overall state. New means an assumption whose trend is worse, or evidence that changes the options. An assumption with trend same that was already reported is not new, even if its numbers grew: mention it as still open, in a note at most.
- none: nothing changed that needs attention. If every assumption is holding, urgency is none.
- urgent: act now. A newly broken assumption about customers, compliance or reliability (data going through a vendor without terms, failing requests, rate limits), or that kind of break combined with other failing assumptions.
- alert: ${decision.owner} should look at it this week. A verified cheaper or better option, a newly broken cost assumption, or a new at_risk assumption about compliance or reliability. Better options are alert at most, even when several value assumptions break together.
- note: a quiet update. Anything else that got worse, such as drifting assumptions or cost growing, or known problems still open whose numbers grew.
Reason about combinations. Assumptions interact: a drifting cost assumption is a note on its own, but together with a broken vendor or compliance assumption it is urgent the first time they combine. After that, growth in problems already sent is a note, unless an assumption newly breaks. When two or more assumptions are at_risk or broken at once, say plainly whether the decision itself needs revisiting and give concrete options. If it does and no earlier notification said so, the title says "${decision.id} needs revisiting". Otherwise the title says what is new.
Do not repeat a notification you already sent. If a problem was already reported and nothing new happened, mention it as still open and keep the urgency low.
Write plainly with numbers. assumption_ids lists the assumptions that drove this notification. Then call notify once.`,
    prompt: `Decision ${decision.id}: ${decision.title} (owner ${decision.owner})

Assumptions and their checks:
${lines.join('\n')}

Notifications you sent earlier:
${sent}

It is ${ctx.date}, day ${ctx.day}. Decide what to tell ${decision.owner}.`
  })
}
