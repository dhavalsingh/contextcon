// The UI's only door to the server. With ?mock in the URL, the same calls are answered from
// the story files and recorded streams in the browser, so the UI runs without a server.

const params = new URLSearchParams(location.search)
export const isMock = params.has('mock')
const mock = isMock ? import('./mock.js').then(m => m.createMock({ speed: Number(params.get('speed')) || 1 })) : null

export async function getState() {
  if (mock) return (await mock).state()
  const response = await fetch('/api/state')
  if (!response.ok) throw new Error(`Could not load the state (${response.status}).`)
  return response.json()
}

export async function reset() {
  if (mock) return (await mock).reset()
  const response = await fetch('/api/reset', { method: 'POST' })
  if (!response.ok) throw new Error(`Could not reset (${response.status}).`)
}

// Switches scenario and resets. Take the new state with getState() afterwards.
export async function switchScenario(id) {
  if (mock) return (await mock).scenario(id)
  const response = await fetch('/api/scenario', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
  if (!response.ok) throw new Error(`Could not switch scenario (${response.status}).`)
}

const speed = Number(params.get('speed')) || 1
export const runEvent = (eventId, mode, onEvent) => stream(`/api/events/${eventId}?mode=${mode}&speed=${speed}`, undefined, onEvent)
export const addAssumption = (statement, decisionId, onEvent) => stream('/api/assumptions', { statement, decision_id: decisionId }, onEvent)
export const act = (decisionId, action, onEvent) => stream(`/api/decisions/${decisionId}/act`, { action }, onEvent)
export const extractRealSession = onEvent => stream('/api/extract', { source: 'real' }, onEvent)
export const runRealChecks = onEvent => stream('/api/real/check', undefined, onEvent)

// POSTs and hands each NDJSON line to onEvent, ending with a done or error event either way.
async function stream(path, body, onEvent) {
  try {
    if (mock) return await (await mock).stream(path, body, onEvent)
    const response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      let data = null
      try { data = JSON.parse(text) } catch {}
      throw new Error(data?.message || data?.error || text || `The server answered ${response.status}.`)
    }
    let buffer = ''
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (buffer + value).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line)
        onEvent(event)
        if (event.type === 'done' || event.type === 'error') return
      }
    }
    if (buffer.trim()) {
      const event = JSON.parse(buffer)
      onEvent(event)
      if (event.type === 'done' || event.type === 'error') return
    }
    throw new Error('The stream closed before it finished.')
  } catch (error) {
    onEvent({ type: 'error', message: error.message })
  }
}
