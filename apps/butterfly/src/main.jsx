import { createRoot } from 'react-dom/client'
import { useEffect, useReducer, useState } from 'react'
import { ArrowCounterClockwise, Butterfly, Check, Lightning, SpinnerGap, WarningCircle, Plus } from '@phosphor-icons/react'
import * as api from './api.js'
import { apply, emptyState, hydrate, cadenceLabel, decisionTone, STATUS_LABEL } from './state.js'
import { Graph, Legend, StatusDot } from './graph.jsx'
import { Panel, Notifications, EventsContext, formatDate } from './panel.jsx'
import './style.css'

const reducer = (state, action) => action.type === 'hydrate' ? { ...hydrate(action.state), error: state.error } : apply(state, action)
const modeKey = 'butterfly.mode'
const readMode = () => { try { return localStorage.getItem(modeKey) || 'replay' } catch { return 'replay' } }

function App() {
  const [tab, setTab] = useState('demo')
  const [state, dispatch] = useReducer(reducer, emptyState)
  const [decisionId, setDecisionId] = useState(null)
  const [selected, setSelected] = useState(null)
  const [savedMode, setMode] = useState(readMode)
  const [pending, setPending] = useState(null)

  const load = () => api.getState().then(s => dispatch({ type: 'hydrate', state: s }), e => dispatch({ type: 'error', message: e.message }))
  useEffect(() => { load() }, [])
  useEffect(() => { try { localStorage.setItem(modeKey, savedMode) } catch {} }, [savedMode])

  const { decisions, events } = state
  const decision = decisions.find(d => d.id === decisionId) || decisions[0]
  const ofDecision = id => id === 'source' || id === decision?.id || state.assumptions.some(a => a.id === id && a.decision_id === decision?.id)
  const focus = selected && ofDecision(selected) ? selected : decision?.id || 'source'
  // Once a decision has changed, the recordings no longer match, so every later click runs live.
  const mode = state.live_only ? 'live' : savedMode
  const owners = [...new Set(decisions.map(d => d.owner))].join(' and ')

  // After a failed stream, take the server's state again so the next click lines up.
  function run(start, onEvent = () => {}) {
    dispatch({ type: 'stream_start' })
    start(ev => {
      onEvent(ev); dispatch(ev)
      if (ev.type === 'error') load()
    })
  }
  const running = state.streaming ? pending : null
  const next = events.find(e => e.id !== running && !state.events_applied.includes(e.id))
  const runNext = () => { setPending(next.id); run(on => api.runEvent(next.id, mode, on)) }
  const add = statement => setPending(null) || run(on => api.addAssumption(statement, decision.id, on), ev => ev.type === 'extraction' && setSelected(ev.assumptions.at(-1).id))
  function act(id, action) {
    setPending(null); setDecisionId(id); setSelected(id)
    run(on => api.act(id, action, on))
  }
  const acted = (id, action) => state.changes.some(c => c.decision_id === id && c.action === action)
  function pickDecision(id) { setDecisionId(id); setSelected(id) }
  async function restart(change = () => {}) {
    try { await change(); await api.getState().then(s => dispatch({ type: 'hydrate', state: s })); setSelected(null); setDecisionId(null) }
    catch (e) { dispatch({ type: 'error', message: e.message }) }
  }

  return <EventsContext.Provider value={events}>
    <div className="flex min-h-dvh flex-col xl:h-dvh" data-streaming={state.streaming || undefined}>
      <Header tab={tab} setTab={setTab} state={state} onScenario={id => restart(() => api.switchScenario(id))} />
      {tab === 'demo' ? <>
        <main className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[20rem_minmax(0,1fr)_24rem]">
          <section className="relative flex min-h-[30rem] flex-col md:col-start-1 xl:col-start-2 xl:row-start-1">
            {decisions.length > 1 && <DecisionSwitch state={state} current={decision} onPick={pickDecision} />}
            <div className="relative min-h-0 flex-1"><Graph state={state} decision={decision} selected={focus} onSelect={setSelected} /></div>
            <div className="flex flex-col gap-3 px-4 pb-4 sm:px-6">
              {decision && <AddAssumption decision={decision} onAdd={add} disabled={state.streaming} />}
              <Legend />
            </div>
          </section>
          <aside aria-label="Details" className="min-h-0 overflow-y-auto bg-side px-4 py-6 sm:px-6 md:row-span-2 xl:col-start-3 xl:row-span-1 xl:row-start-1">
            <Panel state={state} decision={decision} selected={focus} onSelect={setSelected} onAct={act} />
          </aside>
          <aside aria-label="Messages" className="min-h-0 overflow-y-auto bg-side px-4 py-6 sm:px-6 xl:col-start-1 xl:row-start-1">
            <h2 className="mb-4 text-xs font-medium uppercase tracking-wide text-muted">{owners ? `To ${owners}` : 'Messages'}</h2>
            <Notifications notifications={state.notifications} onAct={act} acted={acted} disabled={state.streaming}
              label={decisions.length > 1 ? n => n.decision_id : undefined}
              empty={`What the decision agents tell ${owners || 'the decision owner'} shows up here.`} />
          </aside>
        </main>
        <Timeline state={state} next={next} running={running} onNext={runNext} mode={mode} setMode={setMode} onReset={() => restart(api.reset)} />
      </> : <RealSession />}
    </div>
  </EventsContext.Provider>
}

function Header({ tab, setTab, state, onScenario }) {
  const { day, events, scenarios, scenario, world } = state
  const event = state.events_applied.length > 0 && events.findLast(e => e.day <= day)
  return <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-4 py-3 sm:px-6">
    <h1 className="flex items-center gap-2 font-semibold"><Butterfly size={22} weight="duotone" aria-hidden="true" />Butterfly</h1>
    <Segmented label="View" value={tab} onChange={setTab} options={[['demo', 'Demo'], ['real', 'Real session']]} />
    {tab === 'demo' && scenarios.length > 1 && <Segmented label="Scenario" value={scenario?.id} onChange={onScenario} disabled={state.streaming}
      options={scenarios.map(s => [s.id, s.title])} />}
    <p className="ml-auto text-sm text-muted tabular-nums">
      {api.isMock && <span className="mr-3 rounded bg-raised px-1.5 py-0.5 text-xs">Mock data</span>}
      {tab === 'demo' && (event ? `${world?.team ? `${world.team} · ` : ''}Day ${day} · ${formatDate(event.date)}` : world?.company ? `${world.company}, before day 0` : '')}
    </p>
  </header>
}

function Segmented({ label, value, onChange, options, disabled }) {
  return <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-raised p-0.5 text-sm">
    {options.map(([id, text]) => <button key={id} role="radio" aria-checked={value === id} disabled={disabled} onClick={() => value !== id && onChange(id)}
      className={`whitespace-nowrap rounded-md px-3 py-1 transition-colors ${value === id ? 'bg-canvas font-medium shadow-sm' : 'text-muted hover:text-ink disabled:hover:text-muted'}`}>{text}</button>)}
  </div>
}

// One tab per decision in the scenario, coloured like its node.
function DecisionSwitch({ state, current, onPick }) {
  return <div role="tablist" aria-label="Decisions" className="flex gap-1 overflow-x-auto px-4 pt-4 sm:px-6">
    {state.decisions.map(d => {
      const on = d.id === current?.id
      return <button key={d.id} role="tab" aria-selected={on} onClick={() => onPick(d.id)} title={d.title}
        className={`flex min-w-0 max-w-80 shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition-colors ${on ? 'bg-raised' : 'text-muted hover:bg-raised/60 hover:text-ink'}`}>
        <StatusDot status={decisionTone(state, d.id)} />
        <span className="shrink-0 font-medium">{d.id}</span>
        <span className="min-w-0 truncate">{d.title}</span>
      </button>
    })}
  </div>
}

function Timeline({ state, next, running, onNext, mode, setMode, onReset }) {
  const { events } = state
  const current = events.findLast(e => state.events_applied.includes(e.id))
  const first = events[0]
  return <footer className="border-t border-line bg-side px-4 py-4 sm:px-6">
    <div className="mb-3 flex min-h-5 items-center gap-2 text-sm">
      {state.error ? <p role="alert" className="flex items-center gap-1.5 text-broken"><WarningCircle size={16} aria-hidden="true" />{state.error}</p>
        : current ? <p className="text-muted"><span className="font-medium text-ink">{current.label}.</span> {current.narrative}</p>
          : first && <p className="text-muted"><span className="font-medium text-ink">First, {first.label.toLowerCase()}.</span> {first.narrative}</p>}
    </div>
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <ol className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
        {events.map(e => {
          const busy = e.id === running
          const done = !busy && state.events_applied.includes(e.id)
          const isNext = busy || (!running && e === next)
          return <li key={e.id}>
            <button onClick={onNext} disabled={!isNext || state.streaming} aria-current={isNext ? 'step' : undefined}
              className={`flex h-full w-full flex-col items-start rounded-lg px-3 py-2 text-left transition-colors ${busy || done ? 'bg-raised'
                : isNext ? 'bg-ink text-canvas hover:opacity-90' : 'text-muted'}`}>
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {done && <Check size={14} weight="bold" aria-label="Done" />}
                {busy && <SpinnerGap size={14} className="motion-safe:animate-spin" aria-label="Running" />}
                {e.label}
              </span>
              <span className={`text-xs tabular-nums ${isNext && !busy ? 'opacity-70' : 'text-muted'}`}>Day {e.day} · {formatDate(e.date)}</span>
            </button>
          </li>
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        {state.live_only && <p className="flex w-full items-start lg:w-auto lg:max-w-56 gap-1.5 text-xs leading-snug text-muted lg:mr-1">
          <Lightning size={14} weight="fill" className="mt-px shrink-0" aria-hidden="true" />Live from here: the recordings don't have your change.</p>}
        <Segmented label="Run mode" value={mode} onChange={setMode} disabled={state.streaming || state.live_only} options={[['replay', 'Replay'], ['live', 'Live']]} />
        <button onClick={onReset} disabled={state.streaming} title="Start the scenario over" aria-label="Reset"
          className="grid size-8 place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink disabled:opacity-50">
          <ArrowCounterClockwise size={17} />
        </button>
      </div>
    </div>
  </footer>
}

function AddAssumption({ decision, onAdd, disabled }) {
  const [draft, setDraft] = useState('')
  function submit(e) {
    e.preventDefault()
    if (!draft.trim() || disabled) return
    onAdd(draft.trim())
    setDraft('')
  }
  return <form onSubmit={submit} className="flex items-center gap-2 rounded-lg border border-line bg-canvas p-1 pl-3 focus-within:border-ink">
    <label htmlFor="new-assumption" className="sr-only">New assumption behind {decision.id}</label>
    <input id="new-assumption" value={draft} onChange={e => setDraft(e.target.value)} autoComplete="off"
      placeholder={`Add an assumption behind ${decision.id}`}
      className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none focus-visible:outline-none placeholder:text-muted" />
    <button disabled={disabled || !draft.trim()} className="flex items-center gap-1 rounded-md bg-raised px-3 py-1.5 text-sm font-medium hover:bg-line disabled:text-muted disabled:hover:bg-raised">
      <Plus size={14} weight="bold" aria-hidden="true" />Add
    </button>
  </form>
}

function RealSession() {
  const [state, dispatch] = useReducer(apply, emptyState)
  const [phase, setPhase] = useState(null) // 'extract' | 'check' while a stream runs
  const found = state.extractions.length > 0
  const checked = state.checks.length > 0
  const text = state.activity.source?.filter(i => i.kind === 'text').map(i => i.text).join('')
  function go(kind) {
    setPhase(kind)
    dispatch({ type: 'stream_start', fresh: kind === 'extract' })
    const start = kind === 'check' ? api.runRealChecks : api.extractRealSession
    start(ev => { dispatch(ev); if (ev.type === 'done' || ev.type === 'error') setPhase(null) })
  }
  const button = (kind, label, busy, primary) => <button onClick={() => go(kind)} disabled={state.streaming}
    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-70 ${primary ? 'bg-ink text-canvas hover:opacity-90' : 'bg-raised hover:text-ink'}`}>
    {phase === kind && <SpinnerGap size={15} className="motion-safe:animate-spin" aria-hidden="true" />}
    {phase === kind ? busy : label}
  </button>
  return <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 className="text-lg font-semibold">Our own coding session</h2>
        <p className="mt-1 text-sm text-muted">Find the decisions in the session where we built Butterfly, then check each assumption against the real world.</p>
      </div>
      <div className="flex gap-2">
        {button('extract', found ? 'Find again' : 'Find decisions', 'Reading', !found)}
        {found && button('check', checked ? 'Check again' : 'Run checks', 'Checking', true)}
      </div>
    </div>
    {state.error && <p role="alert" className="mt-6 flex items-center gap-1.5 text-sm text-broken"><WarningCircle size={16} aria-hidden="true" />{state.error}</p>}
    {text && !found && <p className="mt-6 text-sm leading-relaxed text-muted">{text}</p>}
    <ol className="mt-6 space-y-4">
      {state.extractions.map(({ decision, assumptions }) => {
        const notes = state.notifications.filter(n => n.decision_id === decision.id)
        return <li key={decision.id} className="arrive rounded-lg bg-side p-5">
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted">
            Decision {decision.id}
            {state.running[decision.id] && <SpinnerGap size={13} className="motion-safe:animate-spin" aria-label="Deciding" />}
          </p>
          <h3 className="mt-1 font-semibold leading-snug">{decision.title}</h3>
          <ul className="mt-4 space-y-5">
            {assumptions.map(a => <RealAssumption key={a.id} state={state} assumption={a} />)}
          </ul>
          {notes.length > 0 && <div className="mt-5"><Notifications notifications={notes} when={n => n.urgency === 'none' ? formatDate(n.date) : `To ${n.to}, ${formatDate(n.date)}`} /></div>}
        </li>
      })}
    </ol>
  </main>
}

const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

function RealAssumption({ state, assumption: a }) {
  const check = state.checks.findLast(c => c.assumption_id === a.id)
  const running = state.running[a.id]
  const step = state.activity[a.id]?.findLast(i => i.kind === 'tool')
  return <li className="flex gap-3 text-sm">
    <span className="mt-1.5"><StatusDot status={check?.status || 'unknown'} size={10} /></span>
    <span className="w-7 shrink-0 font-medium text-muted">{a.id}</span>
    <div className="min-w-0 flex-1">
      <p className="leading-relaxed">{a.statement}</p>
      {a.quote && <p className="mt-1 italic leading-relaxed text-muted">“{a.quote.replace(/^["“”']+|["“”']+$/g, '')}”</p>}
      <p className="mt-1 text-xs text-muted">
        {cadenceLabel(a.cadence_days)}{check && `, next on ${formatDate(addDays(check.date, a.cadence_days))}`}
      </p>
      {running && <p className="mt-2 flex items-start gap-2 text-muted">
        <SpinnerGap className="mt-0.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        <span>{step ? <><code className="text-[13px]">{step.name}</code>{step.preview && <span className="block text-xs leading-relaxed">{step.preview}</span>}</> : 'Starting'}</span>
      </p>}
      {check && !running && <div className="mt-2 rounded-md bg-canvas p-3">
        <p className="text-xs font-medium">{STATUS_LABEL[check.status]}</p>
        <p className="mt-1 leading-relaxed">{check.summary}</p>
        {check.evidence?.length > 0 && <ul className="mt-2 space-y-1">
          {check.evidence.map((e, i) => <li key={i} className="text-xs leading-relaxed text-muted">
            <span className="font-medium text-ink">{e.source}</span> {e.detail}
            {e.url && <> <a href={e.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">link</a></>}
          </li>)}
        </ul>}
      </div>}
    </div>
  </li>
}

createRoot(document.getElementById('root')).render(<App />)
