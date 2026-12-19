// Tools for checking assumptions against the real world: live web search, public pages, and this repo.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { Type } from 'typebox'

const run = promisify(execFile)
const repo = fileURLToPath(new URL('../../..', import.meta.url))
const text = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }], details: {} })
const tool = (name, description, parameters, execute) => ({ name, label: name, description, parameters, execute: (_id, args) => execute(args) })

async function crustdata(query) {
  const response = await fetch('https://api.crustdata.com/web/search/live', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${process.env.CRUSTDATA_API_KEY}`, 'x-api-version': '2025-11-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query })
  })
  if (!response.ok) throw new Error(`Crustdata search failed (HTTP ${response.status})`)
  return (await response.json()).results ?? []
}

async function fetchPage(url) {
  if (!/^https:\/\//.test(url)) throw new Error('Only https URLs')
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'follow', headers: { 'User-Agent': 'Butterfly/1.0' } })
  const body = await response.text()
  const plain = body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  return { url: response.url, status: response.status, text: plain.slice(0, 6000) }
}

export function realTools() {
  return [
    tool('crustdata_web_search', 'Search the live web with Crustdata: model releases, pricing, vendor and product changes, outages, news.',
      Type.Object({ query: Type.String({ minLength: 1, maxLength: 300 }) }),
      async ({ query }) => text({ note: 'Live results. Prefer official sources (vendor docs, pricing, release notes) over blogs.', results: await crustdata(query) })),
    tool('fetch_page', 'Read a public https page as plain text, such as a pricing page, release notes or docs found by search.',
      Type.Object({ url: Type.String() }), async ({ url }) => text(await fetchPage(url))),
    tool('repo_search', 'Search the tracked files of the repo this session built (git grep, case-insensitive). Shows what the code does today.',
      Type.Object({ pattern: Type.String({ minLength: 2, maxLength: 120 }) }), async ({ pattern }) => {
        const { stdout } = await run('git', ['grep', '-n', '-i', '-I', '--max-count=5', '-e', pattern, '--', '.', ':!*.ndjson', ':!*lock.json'], { cwd: repo }).catch(e => ({ stdout: e.stdout || '' }))
        const lines = stdout.split('\n').filter(Boolean)
        return text(lines.length ? lines.slice(0, 40).map(l => l.slice(0, 240)).join('\n') : 'No matches')
      }),
    tool('repo_log', 'Recent commits of the repo this session built, newest first, with the files they changed.', Type.Object({}),
      async () => text((await run('git', ['log', '-15', '--date=short', '--format=%h %ad %s', '--stat=100'], { cwd: repo })).stdout.slice(0, 6000)))
  ]
}
