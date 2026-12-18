import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { Hono } from 'hono'
import { basicAuth } from 'hono/basic-auth'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { createDemoAgent } from './agent.mjs'

mkdirSync('.local', { recursive: true, mode: 0o700 })
const file = '.local/password'
if (!existsSync(file)) writeFileSync(file, randomBytes(18).toString('base64url'), { flag: 'wx', mode: 0o600 })
const password = readFileSync(file, 'utf8').trim()
if (password.length < 16) throw new Error('Invalid demo password file')
const app = new Hono()
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store, no-transform')
  c.header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  c.header('Referrer-Policy', 'no-referrer')
  await next()
})
app.use('*', basicAuth({ username: 'demo', password, realm: 'ContextCon' }))
app.get('/api/health', c => c.json({ service: 'contextcon-demo' }))
let active = 0
let starts = []
app.post('/api/agent', bodyLimit({ maxSize: 400000 }), async c => {
  if (c.req.header('content-type')?.split(';')[0] !== 'application/json') return c.text('JSON required', 415)
  const body = await c.req.json().catch(() => null)
  const { message, history = [] } = body ?? {}
  if (typeof message !== 'string' || !message.trim() || message.length > 4000 ||
      !Array.isArray(history) || history.some(m => !['user','assistant'].includes(m?.role) || typeof m.content !== 'string'))
    return c.text('Invalid chat message', 400)
  starts = starts.filter(t => t > Date.now() - 60000)
  if (active >= 3 || starts.length >= 20) return c.text('Busy, try again shortly', 429)
  const agent = createDemoAgent(history.slice(-10))
  active++
  starts.push(Date.now())
  c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
  return stream(c, async output => {
    const send = data => output.write(JSON.stringify(data) + '\n')
    output.onAbort(() => agent.abort())
    const timeout = setTimeout(() => agent.abort(), 90000)
    let turns = 0
    agent.subscribe(e => {
      if (e.type === 'turn_start' && ++turns > 6) agent.abort()
      if (e.type === 'message_update' && e.assistantMessageEvent.type === 'text_delta')
        return send({ type: 'text', text: e.assistantMessageEvent.delta })
      if (e.type === 'tool_execution_start' || e.type === 'tool_execution_end')
        return send({ type: 'tool', name: e.toolName, status: e.type.endsWith('start') ? 'start' : 'end', isError: e.isError })
    })
    try {
      await agent.prompt(message)
      const last = agent.state.messages.at(-1)
      if (agent.state.errorMessage || last?.stopReason !== 'stop') throw new Error('Incomplete turn')
      await send({ type: 'done' })
    } catch {
      await send({ type: 'error', message: 'The agent could not finish. Try a shorter question.' })
    } finally {
      clearTimeout(timeout)
      active--
    }
  })
})
app.get('*', serveStatic({ root: './dist' }))
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 3000 }, () => {
  console.log('http://127.0.0.1:3000  •  user demo  •  copy password with npm run copy-password')
})
