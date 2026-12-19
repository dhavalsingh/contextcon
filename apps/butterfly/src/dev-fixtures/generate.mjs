// Writes the mock streams for clicks 2 to 6 and the real-session view, in the same shape as
// recordings/hackathon.ndjson. Routines run in parallel, so their lines interleave.
// Run: node src/dev-fixtures/generate.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { applyPatch } from './world-patch.js'

const here = new URL('.', import.meta.url)
const story = name => JSON.parse(readFileSync(new URL(`../../story/${name}`, here)))
const events = story('events.json')

const tool = (name, preview) => ({ tool: name, preview })
const text = t => ({ text: t })
const ev = (source, detail, url) => url ? { source, detail, url } : { source, detail }

// Per click: routines that run (steps end with a check), routines skipped, and the decision's notify.
const clicks = {
  'ship-5': {
    skipped: { A3: 30 },
    routines: {
      A1: [tool('get_rollout', 'butterfly-proactive is at 5% of 40,000 users, external customers.'),
        tool('get_spend', '$19 a day, up from $12. Budget is $150 a day.'),
        { status: 'drifting', summary: 'Real customers use it now, so this is no longer a POC. Spend is still small.', changed: 'Rollout went from internal only to 5% of customers. Spend rose from $12 to $19 a day.',
          evidence: [ev('PostHog flag', 'butterfly-proactive is on for 5% of customers.'), ev('Billing', 'Model spend is $19 a day, up from $12.'), ev('#launches Slack', 'H1: "Butterfly proactive agent is live for 5% of customers!"')] }],
      A2: [tool('crustdata_web_search', 'No release this week beats Opus on reasoning.'),
        { status: 'holding', summary: 'Opus still leads our options on reasoning at its price.', changed: 'nothing',
          evidence: [ev('Crustdata web search', 'No new frontier model releases since day 0.')] }],
      A4: [tool('get_evals', 'claude-opus: 84 on butterfly-proactive-v1. No new runs.'),
        { status: 'holding', summary: 'Opus scores 84 on our proactive-agent evals.', changed: 'nothing',
          evidence: [ev('Evals', 'claude-opus: 84 on butterfly-proactive-v1.')] }],
      A5: [tool('get_vendors', 'OpenRouter has no DPA or BAA. Prod uses OPENROUTER_API_KEY (personal).'),
        tool('get_rollout', 'Live for 5% of customers.'),
        text('Customer data now reaches a vendor with no agreement. This is a compliance problem, not a cost one.'),
        { status: 'broken', summary: "Customer data now goes through H1's personal OpenRouter account, which has no DPA or BAA with us.", changed: 'Prod went live for 5% of customers on the personal OpenRouter key.',
          evidence: [ev('Vendors', 'OpenRouter: no DPA, no BAA, no enterprise terms.'), ev('Deploy config', 'production uses OPENROUTER_API_KEY (personal).'), ev('PostHog flag', 'butterfly-proactive is on for 5% of customers.')] }],
    },
    notify: { urgency: 'urgent', title: 'Customer data is going through a personal OpenRouter key',
      message: "Butterfly is live for 5% of customers, and prod still calls Opus through H1's personal OpenRouter key. OpenRouter has no DPA or BAA with Crustdata, so this is a compliance problem today. Cost also starts to matter now that this is no longer a POC.",
      next_steps: ['Move prod to the Anthropic enterprise key, which has a DPA', "Remove H1's OpenRouter key from the prod config", 'Set a daily spend budget for Butterfly'],
      assumption_ids: ['A5', 'A1'] },
  },
  'ramp-10': {
    skipped: { A3: 30 },
    routines: {
      A1: [tool('get_rollout', 'butterfly-proactive is at 10% of customers.'),
        tool('get_spend', '$38 a day, twice last week. Peak 150k of 400k tokens per minute.'),
        { status: 'at_risk', summary: 'Spend doubled to $38 a day as rollout reached 10%. Cost matters now.', changed: 'Rollout went from 5% to 10%. Spend rose from $19 to $38 a day.',
          evidence: [ev('PostHog flag', 'butterfly-proactive is on for 10% of customers.'), ev('Billing', 'Model spend is $38 a day.'), ev('#launches Slack', 'PM: "Ramping Butterfly to 10%."')] }],
      A2: [tool('crustdata_web_search', 'No new frontier model releases this week.'),
        { status: 'holding', summary: 'Nothing new beats Opus at its price.', changed: 'nothing', evidence: [ev('Crustdata web search', 'No new frontier model releases.')] }],
      A4: [tool('get_evals', 'claude-opus: 84. No complaints about notifications.'),
        { status: 'holding', summary: 'Opus still scores 84 on our evals.', changed: 'nothing', evidence: [ev('Evals', 'claude-opus: 84 on butterfly-proactive-v1.')] }],
      A5: [tool('get_vendors', 'Prod still uses OPENROUTER_API_KEY (personal).'),
        { status: 'broken', summary: 'Customer data still goes through the personal OpenRouter key.', changed: 'Nothing since day 7. Still not fixed.',
          evidence: [ev('Deploy config', 'production uses OPENROUTER_API_KEY (personal).')] }],
    },
    notify: { urgency: 'note', title: 'Spend doubled at 10% rollout',
      message: "Spend is $38 a day at 10% rollout, twice last week's. That is still well under the $150 budget, so no action yet. The OpenRouter key from day 7 is still in prod.",
      next_steps: ['Fix the OpenRouter key before the next ramp', 'Estimate spend at 50% rollout'],
      assumption_ids: ['A1', 'A5'] },
  },
  'new-model': {
    skipped: { A3: 30, A4: 21, A5: 21 },
    routines: {
      A1: [tool('get_spend', 'Still 10% rollout, $38 a day.'),
        { status: 'at_risk', summary: 'Spend holds at $38 a day at 10% rollout.', changed: 'nothing', evidence: [ev('Billing', 'Model spend is $38 a day.')] }],
      A2: [tool('crustdata_web_search', 'Zhipu releases GLM-9.5: claims 10x the reasoning of Opus at 100x lower cost.'),
        text('Big claims. Running our own evals before reporting anything.'),
        tool('run_evals', 'glm-9.5: 82 at $62 per 1k runs. claude-opus: 84 at $310.'),
        { status: 'at_risk', summary: "GLM-9.5 scores 82 against Opus's 84 on our evals, at a fifth of the cost.", changed: 'GLM-9.5 launched claiming 100x cheaper and 10x smarter. Our evals: 5x cheaper, 2 points lower.',
          evidence: [ev('Crustdata web search', 'Zhipu releases GLM-9.5: frontier reasoning at 1/100th the price.', 'https://example.com/glm-9-5-launch'), ev('Evals', 'glm-9.5: 82 at $62 per 1,000 runs.'), ev('Evals', 'claude-opus: 84 at $310 per 1,000 runs.')] }],
    },
    notify: { urgency: 'alert', title: 'GLM-9.5 is 5x cheaper and nearly as good',
      message: "A new model, GLM-9.5, launched claiming to be 100x cheaper and 10x smarter than Opus. On our own evals it scores 82 against Opus's 84, at $62 against $310 per 1,000 runs. With spend already doubling, that gap is worth a look.",
      next_steps: ['Try GLM-9.5 on 1% of Butterfly traffic', 'Read the graded transcripts where GLM-9.5 lost points'],
      assumption_ids: ['A2', 'A1'] },
  },
  'ramp-20': {
    skipped: { A3: 30 },
    routines: {
      A1: [tool('get_rollout', 'butterfly-proactive is at 20% of customers.'),
        tool('get_spend', '$76 a day, 4x the 5% level. Peak 360k of 400k tokens per minute.'),
        tool('search_slack', '#eng-alerts: p95 latency up 3x at peak, occasional 429s.'),
        { status: 'broken', summary: 'At 20% rollout spend is $76 a day and peak traffic uses 90% of the Anthropic rate limit.', changed: 'Rollout went from 10% to 20%. Spend rose from $38 to $76 a day. Rate limit headroom fell to 10%.',
          evidence: [ev('Billing', 'Model spend is $76 a day.'), ev('Billing', 'Peak 360k of 400k tokens per minute.'), ev('#eng-alerts Slack', 'p95 latency up 3x at peak, occasional 429s from the provider.')] }],
      A2: [tool('crustdata_web_search', 'No releases since GLM-9.5.'),
        { status: 'at_risk', summary: 'GLM-9.5 is still 5x cheaper at 82 against 84.', changed: 'nothing', evidence: [ev('Evals', 'glm-9.5: 82 at $62 per 1,000 runs.')] }],
      A4: [tool('get_evals', 'claude-opus: 84. The 429s are capacity, not quality.'),
        { status: 'holding', summary: 'Opus still scores 84. The errors come from rate limits, not quality.', changed: 'nothing', evidence: [ev('Evals', 'claude-opus: 84 on butterfly-proactive-v1.')] }],
      A5: [tool('get_vendors', 'Prod still uses OPENROUTER_API_KEY (personal).'),
        { status: 'broken', summary: 'Customer data still goes through the personal OpenRouter key, now for 20% of customers.', changed: 'Four times as many customers are affected as on day 7.',
          evidence: [ev('Deploy config', 'production uses OPENROUTER_API_KEY (personal).')] }],
    },
    text: 'A1, A2 and A5 point the same way. Cost, a cheaper model and compliance all argue against D1 as it stands.',
    notify: { urgency: 'urgent', title: 'D1 needs revisiting',
      message: 'Three assumptions behind D1 have stopped holding together. Butterfly is a production feature spending $76 a day (A1), a model 5x cheaper scores within 2 points (A2), and customer data still goes through a personal OpenRouter key (A5). Peak traffic is at 90% of the rate limit, so the next ramp will fail.',
      next_steps: ['Move to the Anthropic enterprise key with a higher rate limit', 'Use GLM-9.5 for routine checks and keep Opus for decisions', 'Hold the rollout at 20% until both are done'],
      assumption_ids: ['A1', 'A2', 'A5'] },
  },
  'month-end': {
    skipped: {},
    routines: {
      A1: [tool('get_spend', '$76 a day at 20% rollout.'),
        { status: 'broken', summary: 'Spend holds at $76 a day, near the rate limit.', changed: 'nothing', evidence: [ev('Billing', 'Model spend is $76 a day.')] }],
      A2: [tool('crustdata_web_search', 'No new releases this week.'),
        { status: 'at_risk', summary: 'GLM-9.5 is still 5x cheaper at nearly the same score.', changed: 'nothing', evidence: [ev('Evals', 'glm-9.5: 82 at $62 per 1,000 runs.')] }],
      A3: [tool('search_inbox', 'OpenAI countersigned: 40% off gpt-6.1 and premium models, with a DPA.'),
        tool('search_slack', '#leadership: "We signed with OpenAI, 40% off their premium models."'),
        text('The OpenAI deal changes the price comparison. Running evals on gpt-6.1, which we skipped at list price.'),
        tool('run_evals', 'gpt-6.1: 86 at $168 per 1k runs with the discount. claude-opus: 84 at $310.'),
        { status: 'at_risk', summary: 'With our new OpenAI deal, gpt-6.1 is cheaper than Opus and scores 2 points higher.', changed: 'OpenAI deal signed: 40% off premium models. gpt-6.1 now costs $168 per 1,000 runs against $310 for Opus.',
          evidence: [ev('Inbox', 'OpenAI: "Your agreement includes 40% off gpt-6.1 and other premium models."'), ev('#leadership Slack', 'CEO: "Teams should re-check model choices."'), ev('Evals', 'gpt-6.1: 86 at $168 per 1,000 runs.')] }],
      A4: [tool('get_evals', 'claude-opus: 84.'),
        { status: 'holding', summary: 'Opus still scores 84 on our evals.', changed: 'nothing', evidence: [ev('Evals', 'claude-opus: 84 on butterfly-proactive-v1.')] }],
      A5: [tool('get_vendors', 'Prod still uses OPENROUTER_API_KEY (personal). OpenAI now has a DPA.'),
        { status: 'broken', summary: 'Customer data still goes through the personal OpenRouter key.', changed: 'nothing', evidence: [ev('Deploy config', 'production uses OPENROUTER_API_KEY (personal).')] }],
    },
    notify: { urgency: 'alert', title: 'gpt-6.1 now beats Opus on price and score',
      message: "The new OpenAI deal gives 40% off premium models. gpt-6.1 scores 86 on our evals against Opus's 84, at $168 against $310 per 1,000 runs, and it comes with a DPA. With spend, GLM-9.5 and the OpenRouter key, D1 should be revisited this week.",
      next_steps: ['Compare gpt-6.1 and GLM-9.5 on a 5% canary', 'Move off the personal OpenRouter key in the same change'],
      assumption_ids: ['A3', 'A1', 'A2', 'A5'] },
  },
}

// Lay out one click as timed lines. Each routine starts a little after the previous one and
// takes ~700ms per step, so their lines interleave like the server's parallel run.
function click(eventIndex, world) {
  const event = events[eventIndex]
  const spec = clicks[event.id]
  const lines = []
  const at = (t, line) => lines.push({ ...line, t })
  const { patch, ...eventLine } = event
  world = applyPatch(world, patch)
  world.day = event.day; world.date = event.date
  at(0, { type: 'event', event: eventLine })
  at(300, { type: 'world', world })
  let end = 600
  for (const [id, next_due_day] of Object.entries(spec.skipped)) at(600, { type: 'routine_skipped', id, next_due_day })
  Object.entries(spec.routines).forEach(([id, steps], r) => {
    let t = 800 + r * 450
    at(t, { type: 'agent_start', agent: 'routine', id })
    for (const step of steps) {
      t += 500
      if (step.tool) {
        at(t, { type: 'tool', agent: 'routine', id, name: step.tool, status: 'start', isError: false })
        t += 900 + (step.tool === 'run_evals' ? 1400 : 0)
        at(t, { type: 'tool', agent: 'routine', id, name: step.tool, status: 'end', isError: false, preview: step.preview })
      } else if (step.text) {
        for (const word of step.text.match(/\S+\s*/g)) { t += 45; at(t, { type: 'text', agent: 'routine', id, text: word }) }
      } else {
        at(t, { type: 'check', check: { id: `${id}-${event.day}`, assumption_id: id, day: event.day, ...step } })
      }
    }
    t += 350
    at(t, { type: 'agent_end', agent: 'routine', id, isError: false })
    end = Math.max(end, t)
  })
  let t = end + 400
  at(t, { type: 'agent_start', agent: 'decision', id: 'D1' })
  if (spec.text) for (const word of spec.text.match(/\S+\s*/g)) { t += 45; at(t, { type: 'text', agent: 'decision', id: 'D1', text: word }) }
  t += 1200
  at(t, { type: 'notification', notification: { id: `N-${event.day}`, decision_id: 'D1', day: event.day, to: 'H1', ...spec.notify } })
  at(t + 350, { type: 'agent_end', agent: 'decision', id: 'D1', isError: false })
  at(t + 700, { type: 'done' })
  lines.sort((a, b) => a.t - b.t)
  return { id: event.id, lines, world }
}

let world = story('world.json')
for (let i = 1; i < events.length; i++) {
  const out = click(i, world)
  world = out.world
  writeFileSync(new URL(`${out.id}.ndjson`, here), out.lines.map(l => JSON.stringify(l)).join('\n') + '\n')
}

// The real-session view: decisions found in a made-up coding session about building Butterfly.
const real = [
  { decision: { id: 'R1', title: 'Stream agent runs to the browser as NDJSON', owner: 'H1', made_on_day: 0, source: 'real session' },
    assumptions: [
      { id: 'R1-A1', statement: 'One run per click is short enough to keep a request open', cadence_days: 7, quote: "A click takes maybe twenty seconds, just keep the response open.", watch_for: 'Runs taking longer than a minute or proxies cutting the connection.' },
      { id: 'R1-A2', statement: 'Only one person drives the demo at a time', cadence_days: 30, quote: "It's one laptop on stage, no need for multi-user.", watch_for: 'A second viewer or a hosted link.' }] },
  { decision: { id: 'R2', title: 'Replay recorded streams on stage by default', owner: 'H1', made_on_day: 0, source: 'real session' },
    assumptions: [
      { id: 'R2-A1', statement: 'Recordings stay in step with the current story data', cadence_days: 1, quote: "We'll re-record whenever the story changes.", watch_for: 'Edits to story/ after the last recording.' },
      { id: 'R2-A2', statement: 'The venue Wi-Fi is too unreliable for live runs', cadence_days: 30, quote: "Conference Wi-Fi always dies, so replay is the safe default.", watch_for: 'A wired connection or a successful live rehearsal.' }] },
  { decision: { id: 'R3', title: 'Draw the graph by hand in SVG', owner: 'H1', made_on_day: 0, source: 'real session' },
    assumptions: [
      { id: 'R3-A1', statement: 'One decision with a handful of assumptions fits a fixed radial layout', cadence_days: 7, quote: "It's one decision and five nodes, a circle is fine.", watch_for: 'More than one decision or more than eight assumptions.' }] },
]
const lines = [{ type: 'agent_start', agent: 'extractor', id: 'session', t: 0 }]
let t = 300
for (const word of 'Reading the session. Looking for choices that were made and what they rest on.'.match(/\S+\s*/g)) lines.push({ type: 'text', agent: 'extractor', id: 'session', text: word, t: t += 45 })
for (const found of real) lines.push({ type: 'extraction', ...found, t: t += 1600 })
lines.push({ type: 'agent_end', agent: 'extractor', id: 'session', isError: false, t: t += 300 }, { type: 'done', t: t + 200 })
writeFileSync(new URL('real-session.ndjson', here), lines.map(l => JSON.stringify(l)).join('\n') + '\n')
