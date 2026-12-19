import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { Type } from 'typebox'

const story = name => new URL(`../story/${name}`, import.meta.url)
export const events = JSON.parse(readFileSync(story('events.json'), 'utf8'))
export const extraction = JSON.parse(readFileSync(story('extraction.json'), 'utf8'))
export const transcript = readFileSync(story('transcript.md'), 'utf8')
export const initialWorld = () => JSON.parse(readFileSync(story('world.json'), 'utf8'))
const fallbackFile = new URL('../recordings/crustdata-fallback.json', import.meta.url)

export function applyEvent(world, event) {
  for (const { op, path, value } of event.patch) {
    const keys = path.split('.').map(k => /^\d+$/.test(k) ? Number(k) : k)
    const last = keys.pop()
    const parent = keys.reduce((o, k) => o[k], world)
    if (op === 'set') parent[last] = structuredClone(value)
    else if (op === 'append') parent[last].push(structuredClone(value))
    else throw new Error(`Unknown patch op ${op}`)
  }
  world.day = event.day
  world.date = event.date
  return world
}

export function nextDueDay(assumption, checks) {
  const last = checks.findLast(c => c.assumption_id === assumption.id)
  return last ? last.day + assumption.cadence_days : 0
}
export const isDue = (assumption, checks, day) => day >= nextDueDay(assumption, checks)

const text = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }], details: {} })
const tool = (name, description, parameters, run) => ({ name, label: name, description, parameters, execute: (_id, args) => run(args) })
const Query = Type.Object({ query: Type.String({ minLength: 1, maxLength: 300 }) })
const NoArgs = Type.Object({})

function search(items, query, date, fields) {
  const dated = items.filter(i => i.date <= date)
  const terms = query.toLowerCase().split(/\W+/).filter(t => t.length > 2)
  const hits = dated.filter(i => terms.some(t => fields.map(f => i[f]).join(' ').toLowerCase().includes(t)))
  return { matches: hits, other_recent: dated.filter(i => !hits.includes(i)).slice(-3) }
}

const spendHistory = day => events.filter(e => e.day <= day).flatMap(e =>
  e.patch.filter(p => p.path === 'spend.daily_usd').map(p => ({ date: e.date, daily_usd: p.value })))

export async function crustdataSearch(query, world) {
  let results
  try {
    const response = await fetch('https://api.crustdata.com/web/search/live', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${process.env.CRUSTDATA_API_KEY}`, 'x-api-version': '2025-11-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    })
    if (!response.ok) throw new Error(`Crustdata ${response.status}`)
    results = (await response.json()).results
    if (!Array.isArray(results)) throw new Error('Crustdata returned no results')
    if (!existsSync(fallbackFile)) writeFileSync(fallbackFile, JSON.stringify({ query, results }, null, 2) + '\n')
  } catch {
    results = JSON.parse(readFileSync(fallbackFile, 'utf8')).results
  }
  const releases = world.model_releases.filter(r => r.date <= world.date)
    .map(r => ({ title: r.title, url: r.url, snippet: r.snippet, source: 'news', date: r.date }))
  return [...releases, ...results].slice(0, 8).map((r, i) => ({ ...r, position: i + 1 }))
}

export function worldTools(getWorld) {
  const w = () => getWorld()
  return [
    tool('get_rollout', 'Feature flag rollout for the proactive agent (PostHog): percent of users and audience.', NoArgs,
      () => text(w().rollout)),
    tool('get_spend', 'Model spend per day, budget, spend history, and the provider rate limit with current headroom.', NoArgs, () => {
      const { spend, day } = w()
      const { tokens_per_minute_limit: limit, peak_tokens_per_minute: peak } = spend.rate_limit
      return text({ ...spend, history: spendHistory(day), rate_limit_used_pct: Math.round(peak / limit * 100), rate_limit_headroom_pct: Math.round((1 - peak / limit) * 100), ...(peak / limit >= 0.85 && { rate_limit_warning: 'Peak traffic is within 15% of the provider rate limit. Requests may be throttled.' }) })
    }),
    tool('search_inbox', 'Search the company inbox (contracts, vendor deals). Returns emails dated on or before today.', Query,
      ({ query }) => text(search(w().inbox, query, w().date, ['from', 'subject', 'body']))),
    tool('search_slack', 'Search company Slack. Returns messages dated on or before today.', Query,
      ({ query }) => text(search(w().slack, query, w().date, ['channel', 'author', 'text']))),
    tool('get_vendors', 'Vendor agreements (DPA, discounts) and the production deploy config, including which provider key prod uses.', NoArgs,
      () => text({ vendors: w().vendors, deploy: w().deploy })),
    tool('get_evals', 'Our own eval results for candidate models on the proactive-agent suite: score and cost per 1,000 runs.', NoArgs,
      () => text(w().evals)),
    tool('crustdata_web_search', 'Search the web for news (model releases, pricing, vendor changes) with Crustdata.', Query,
      async ({ query }) => text({
        note: 'Web results are unverified claims about models we have not tested. Only models with a row in get_evals are verified for our workload.',
        results: await crustdataSearch(query, w())
      }))
  ]
}
