import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { ArrowUp, Clock, GlobeHemisphereWest, PencilSimpleLine, Stop, SpinnerGap, Check, WarningCircle } from '@phosphor-icons/react'
import './style.css'

const suggestions = [
  [GlobeHemisphereWest, 'What happened in space this week?', 'Search the web for three space exploration stories from the past week. Include dates and sources.'],
  [Clock, 'Is it a good time to call Tokyo?', 'Use the world time tool to check the current time in Tokyo. Is it within normal business hours there?'],
]
const toolLabels = { web_search: 'Web search', world_time: 'World time' }
const historyKey = 'contextcon.chat.v1'

function restore() {
  try { return JSON.parse(sessionStorage.getItem(historyKey)) || [] }
  catch { return [] }
}

async function streamChat(body, signal, onEvent) {
  const response = await fetch('/api/agent', {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal
  })
  if (!response.ok) {
    if (response.status === 429) throw new Error('Pi is busy. Please try again in a minute.')
    const data = await response.json().catch(() => null)
    throw new Error(data?.message || data?.error || 'Could not start the request. Please try again.')
  }
  let buffer = ''
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  while (true) {
    const {done, value: chunk} = await reader.read()
    if (done) break
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.type === 'done') return
      if (event.type === 'error') throw new Error(event.message)
      onEvent(event)
    }
  }
  if (buffer && JSON.parse(buffer).type === 'done') return
  throw new Error('The connection closed early. Please try again.')
}

function Mark() {
  return <svg viewBox="-24 -24 48 48" width="28" height="28" aria-hidden="true">
    {Array.from({length: 14}, (_, i) => <path key={i} transform={`rotate(${i * 360 / 14})`} d="M-1 -7 Q-5 -14 1 -21" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />)}
  </svg>
}

function Answer({entry, pending}) {
  return <article className="flex items-start gap-3">
    <span className="text-orange-600 dark:text-orange-400"><Mark /></span>
    <div className="min-w-0 flex-1">
      {entry.tools.map(({name, status, isError}, i) => {
        const Icon = isError ? WarningCircle : status === 'end' ? Check : pending ? SpinnerGap : Stop
        return <div key={i} className="flex items-center gap-2 text-sm text-muted py-1">
          <Icon className={Icon === SpinnerGap ? 'motion-safe:animate-spin' : ''} />
          {toolLabels[name] || name}{isError && ' failed'}
        </div>
      })}
      {pending && !entry.content && entry.tools.every(t => t.status === 'end') &&
        <div role="status" className="text-muted leading-7">Thinking…</div>}
      <div className="answer">
        <Markdown components={{
          img: () => null,
          a: ({href, children}) => /^https?:\/\//i.test(href) ?
            <a href={href} target="_blank" rel="noreferrer">{children}</a> : children,
        }}>{entry.content}</Markdown>
      </div>
      {entry.error && <p role="alert" className="text-sm text-muted mt-1">{entry.error}</p>}
    </div>
  </article>
}

function App() {
  const [messages, setMessages] = useState(restore)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(null)
  const input = useRef(null)
  const feed = useRef(null)
  const follow = useRef(true)
  const empty = messages.length === 0

  useEffect(() => {
    if (!busy) {
      try { sessionStorage.setItem(historyKey, JSON.stringify(messages.slice(-30))) } catch {}
    }
    if (follow.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [messages, busy])

  function reset() {
    request.current?.abort()
    request.current = null
    setBusy(false)
    setMessages([])
    setDraft('')
    input.current.focus()
  }

  async function send(text) {
    const message = text.trim()
    if (!message || request.current) return
    const controller = new AbortController()
    request.current = controller
    follow.current = true
    const history = messages.slice(-10).filter((m, i, list) => m.content && !m.error && !list[i+1]?.error)
      .map(({role, content}) => ({role, content: content.slice(0,8000)}))
    let answer = { role: 'assistant', content: '', tools: [] }
    const turns = [...messages, {role: 'user', content: message}]
    const render = () => {
      if (request.current === controller) setMessages([...turns, {...answer}])
    }
    setBusy(true)
    setDraft('')
    render()
    try {
      await streamChat({message, history}, controller.signal, event => {
        if (event.type === 'text') answer.content += event.text
        if (event.type === 'tool') {
          if (event.status === 'start') answer.tools = [...answer.tools, event]
          else {
            const i = answer.tools.findIndex(t => t.name === event.name && t.status === 'start')
            answer.tools = answer.tools.map((t, index) => index === i ? event : t)
          }
        }
        render()
      })
      if (!answer.content) throw new Error('No answer came back. Please try again.')
    } catch (error) {
      answer.error = controller.signal.aborted ? 'Stopped' : error.message
      render()
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  return <main className="flex flex-col h-dvh">
    <header className="flex justify-between items-center px-5 sm:px-8 py-4 min-h-18">
      <div className="flex gap-2 items-center font-semibold tracking-tight text-lg"><span className="text-orange-600 dark:text-orange-400"><Mark /></span>ContextCon</div>
      {!empty && <button className="flex gap-2 items-center text-sm px-3 h-10 rounded-xl hover:bg-soft" onClick={reset}>
        <PencilSimpleLine size={18} />New chat
      </button>}
    </header>
    {empty ? <section className="flex-1 flex flex-col items-center justify-end mb-7 text-center px-4">
      <h1 className="font-serif text-[clamp(2rem,5vw,3.4rem)] tracking-tight leading-tight">What are you curious about?</h1>
    </section> : <section ref={feed} aria-label="Conversation" className="overflow-y-auto flex-1"
      onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80 }}>
      <div className="column space-y-7 py-6">
        {messages.map((m,i) => m.role === 'user' ?
          <div key={i} className="bg-soft rounded-2xl px-4 py-3 ml-auto w-fit max-w-[85%] whitespace-pre-wrap">{m.content}</div> :
          <Answer key={i} entry={m} pending={busy && i === messages.length-1}/>)}
      </div>
    </section>}
    <div className="column py-3">
      <form onSubmit={e => {e.preventDefault(); send(draft)}} className="composer">
        <textarea ref={input} value={draft} rows={2} maxLength={4000} aria-label="Message Pi"
          placeholder={empty ? 'Ask Pi anything…' : 'Ask a follow-up…'}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send(draft)
            }
          }} />
        <div className="flex gap-3 items-center justify-between">
          <span className="text-sm text-muted">{draft.length >= 3800 ? draft.length + ' / 4000' : 'Powered by Pi'}</span>
          {busy ? <button key="stop" type="button" aria-label="Stop" title="Stop" className="action" onClick={() => request.current?.abort()}><Stop weight="fill" size={18}/></button> :
            <button key="send" disabled={!draft.trim()} className="action" title="Send" aria-label="Send"><ArrowUp weight="bold" size={20}/></button>}
        </div>
      </form>
    </div>
    {empty && <div className="flex-1 column flex flex-wrap content-start justify-center gap-x-2">
      {suggestions.map(([Icon, title, prompt]) =>
        <button key={title} className="flex items-center gap-2 text-muted hover:text-inherit hover:bg-soft px-3 py-2.5 rounded-xl text-sm text-left"
          onClick={() => send(prompt)}><Icon size={17} className="shrink-0"/>{title}</button>)}
    </div>}
  </main>
}

createRoot(document.getElementById('root')).render(<App/>)
