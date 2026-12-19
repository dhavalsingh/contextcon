import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { Type } from 'typebox'

const storyDir = new URL('../story/', import.meta.url)
const read = (id, name) => readFileSync(new URL(`${id}/${name}`, storyDir), 'utf8')
const fallbackFile = new URL('../recordings/crustdata-fallback.json', import.meta.url)

export const scenarioIds = readdirSync(storyDir).filter(id => existsSync(new URL(`${id}/scenario.json`, storyDir))).sort()

// A scenario folder: scenario.json, transcript.md, world.json, events.json and optionally extraction.json.
export function loadScenario(id) {
  if (!scenarioIds.includes(id)) throw new Error(`Unknown scenario ${id}`)
  const extraction = existsSync(new URL(`${id}/extraction.json`, storyDir)) ? JSON.parse(read(id, 'extraction.json')) : null
  return {
    ...JSON.parse(read(id, 'scenario.json')),
    transcript: read(id, 'transcript.md'),
    events: JSON.parse(read(id, 'events.json')),
    world: JSON.parse(read(id, 'world.json')),
    extraction: extraction && { decisions: extraction.decisions ?? [extraction.decision], assumptions: extraction.assumptions }
  }
}

// Applies set/append ops in place. Every path must already exist, and append needs an array.
export function applyPatch(world, patch) {
  for (const { op, path, value } of patch) {
    const keys = String(path).split('.').map(k => /^\d+$/.test(k) ? Number(k) : k)
    const last = keys.pop()
    const parent = keys.reduce((o, k) => o?.[k], world)
    if (parent === null || typeof parent !== 'object' || !(last in parent)) throw new Error(`No such path: ${path}`)
    if (op === 'set') parent[last] = structuredClone(value)
    else if (op === 'append' && Array.isArray(parent[last])) parent[last].push(structuredClone(value))
    else throw new Error(op === 'append' ? `Cannot append to ${path}: not a list` : `Unknown patch op ${op}`)
  }
  return world
}

// Returns an error message, or null when the patch applies cleanly to a copy of the world.
export function patchError(world, patch) {
  if (!Array.isArray(patch) || !patch.length) return 'The patch must have at least one op'
  try { applyPatch(structuredClone(world), patch) } catch (e) { return e.message }
  return null
}

export const applyEvent = (world, event) => Object.assign(applyPatch(world, event.patch), { day: event.day, date: event.date })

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

export function worldTools(getWorld, history = []) {
  const w = () => getWorld()
  return [
    tool('get_rollout', 'Feature flag rollout of the product: percent of users and audience.', NoArgs,
      () => text(w().rollout)),
    tool('get_spend', 'Model spend per day, budget, spend history, and the provider rate limit with current headroom.', NoArgs, () => {
      const { spend } = w()
      const { tokens_per_minute_limit: limit, peak_tokens_per_minute: peak } = spend.rate_limit
      return text({ ...spend, history, rate_limit_used_pct: Math.round(peak / limit * 100), rate_limit_headroom_pct: Math.round((1 - peak / limit) * 100), ...(peak / limit >= 0.85 && { rate_limit_warning: 'Peak traffic is within 15% of the provider rate limit. Requests may be throttled.' }) })
    }),
    tool('search_inbox', 'Search the company inbox (contracts, vendor deals). Returns emails dated on or before today.', Query,
      ({ query }) => text(search(w().inbox, query, w().date, ['from', 'subject', 'body']))),
    tool('search_slack', 'Search company Slack. Returns messages dated on or before today.', Query,
      ({ query }) => text(search(w().slack, query, w().date, ['channel', 'author', 'text']))),
    tool('get_vendors', 'Vendor agreements (DPA, discounts) and the production deploy config, including which provider key prod uses.', NoArgs,
      () => text({ vendors: w().vendors, deploy: w().deploy })),
    tool('get_evals', 'Our own eval results for candidate models on the product\'s eval suite: score and cost.', NoArgs,
      () => text(w().evals)),
    tool('crustdata_web_search', 'Search the web for news (model releases, pricing, vendor changes) with Crustdata.', Query,
      async ({ query }) => text({
        note: 'Web results are unverified claims about models we have not tested. Only models with a row in get_evals are verified for our workload.',
        results: await crustdataSearch(query, w())
      }))
  ]
}
