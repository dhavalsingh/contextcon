import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import * as engine from './engine.mjs'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
let busy = false

// Runs one job at a time and streams its lines as NDJSON. The job finishes even if the client leaves.
function exclusive(c, job) {
  if (busy) return c.text('Busy with another run, try again shortly', 429)
  busy = true
  c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
  return stream(c, async output => {
    let open = true
    output.onAbort(() => { open = false })
    const send = line => { if (open) output.write(JSON.stringify(line) + '\n').catch(() => { open = false }) }
    try {
      await job(send, () => open)
    } catch (error) {
      send({ type: 'error', message: error.message })
    } finally {
      busy = false
    }
  })
}

const json = async c => (c.req.header('content-type') ?? '').startsWith('application/json') ? c.req.json().catch(() => null) : null

export const app = new Hono()
app.use('/api/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next() })

app.get('/api/state', c => c.json(engine.state))

app.post('/api/reset', c => {
  if (busy) return c.text('Busy with another run, try again shortly', 429)
  engine.reset()
  return c.json(engine.state)
})

app.post('/api/events/:eventId', c => {
  const event = engine.nextEvent()
  if (!event || event.id !== c.req.param('eventId'))
    return c.json({ error: event ? `The next event is ${event.id}` : 'All events are applied', next: event?.id ?? null }, 409)
  const live = c.req.query('mode') === 'live' || !engine.hasRecording(event.id)
  const speed = Number(c.req.query('speed')) || 1
  return exclusive(c, (send, isOpen) => live ? engine.runClickLive(event, send) : engine.runClickReplay(event, send, speed, isOpen))
})

app.post('/api/assumptions', bodyLimit({ maxSize: 4000 }), async c => {
  const statement = (await json(c))?.statement
  if (typeof statement !== 'string' || !statement.trim() || statement.length > 400) return c.text('statement must be one sentence', 400)
  if (!engine.state.decision) return c.json({ error: 'Run the hackathon event first' }, 409)
  return exclusive(c, send => engine.addAssumption(statement.trim(), send))
})

app.post('/api/extract', bodyLimit({ maxSize: 400000 }), async c => {
  const body = await json(c)
  let text = body?.transcript
  if (body?.source === 'real') {
    if (!existsSync(engine.realSessionFile)) return c.text('No real session yet. Run node server/real-session.mjs <session.jsonl> first.', 404)
    text = readFileSync(engine.realSessionFile, 'utf8')
  }
  if (typeof text !== 'string' || !text.trim()) return c.text('Send {transcript} or {source:"real"}', 400)
  return exclusive(c, send => engine.extractTranscript(text, send))
})

app.post('/api/real/check', c => {
  if (!engine.real.decisions.length) return c.text('Find decisions in the real session first.', 409)
  return exclusive(c, send => engine.runRealChecks(send))
})

app.get('*', serveStatic({ root: dist }))
app.get('*', c => existsSync(`${dist}/index.html`)
  ? c.html(readFileSync(`${dist}/index.html`, 'utf8'))
  : c.html('<!doctype html><title>Butterfly</title><p>Butterfly API is running. The UI is not built yet. See <a href="/api/state">/api/state</a>.</p>'))

if (process.argv[1] === fileURLToPath(import.meta.url))
  serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 3100 }, () => console.log('Butterfly on http://127.0.0.1:3100'))
