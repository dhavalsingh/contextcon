import { createContext, useContext, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { ArrowRight, ArrowSquareOut, BellSlash, Check, Clock, Info, PaperPlaneTilt, Quotes, SpinnerGap, Warning, WarningCircle, WarningOctagon } from '@phosphor-icons/react'
import { StatusDot } from './graph.jsx'
import { assumptionsOf, cadenceLabel, decisionTone, isSent, outcomeOf, reportsOf, statusOf, STATUS_LABEL, toneOfUrgency, URGENCY_LABEL, worstUrgency } from './state.js'

// The scenario's events, so a sim day can show its date.
export const EventsContext = createContext([])
export const formatDate = date => new Date(date + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
function useDayLabel() {
  const events = useContext(EventsContext)
  return day => {
    const date = events.find(e => e.day === day)?.date
    return date ? `Day ${day} · ${formatDate(date)}` : `Day ${day}`
  }
}
// Items already on screen when a list mounts stay still; only ones that arrive later animate in.
function useArrived(ids) {
  const initial = useRef(null)
  initial.current ??= new Set(ids)
  return id => initial.current.has(id) ? '' : 'arrive'
}
const quiet = changed => !changed || /^(nothing|first check)$/i.test(changed.trim())
const unquote = text => text.replace(/^["“”']+|["“”']+$/g, '')

function Kicker({ children }) {
  return <p className="text-xs font-medium uppercase tracking-wide text-muted">{children}</p>
}

function Section({ title, children }) {
  return <section className="mt-8">
    <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted">{title}</h3>
    {children}
  </section>
}

function StatusTag({ status, label = STATUS_LABEL[status] }) {
  return <span className="inline-flex items-center gap-1.5 text-sm font-medium"><StatusDot status={status} />{label}</span>
}

export function Panel({ state, decision, selected, onSelect, onAct }) {
  const assumption = state.assumptions.find(a => a.id === selected)
  if (assumption) return <AssumptionPanel key={assumption.id} state={state} assumption={assumption} owner={decision?.owner} />
  if (decision && selected === decision.id) return <DecisionPanel state={state} decision={decision} onSelect={onSelect} onAct={onAct} />
  return <TranscriptPanel state={state} />
}

function AssumptionPanel({ state, assumption, owner }) {
  const status = statusOf(state, assumption.id)
  const checks = state.checks.filter(c => c.assumption_id === assumption.id).reverse()
  const nextDue = state.skipped[assumption.id]
  const arrived = useArrived(checks.map(c => c.id))
  return <div>
    <div className="flex items-center justify-between gap-3">
      <Kicker>Assumption {assumption.id}</Kicker>
      <StatusTag status={status} />
    </div>
    <h2 className="mt-2 text-lg font-semibold leading-snug text-balance">{assumption.statement}</h2>
    {assumption.quote && <figure className="mt-4 flex gap-2.5 text-sm">
      <Quotes weight="fill" className="mt-0.5 shrink-0 text-muted" size={14} aria-hidden="true" />
      <div><blockquote className="italic leading-relaxed">{unquote(assumption.quote)}</blockquote>
        {owner && <figcaption className="mt-1 text-xs text-muted">{owner}, in the session</figcaption>}</div>
    </figure>}
    <p className="mt-4 flex items-center gap-2 text-sm text-muted">
      <Clock size={15} aria-hidden="true" />{cadenceLabel(assumption.cadence_days)}
      {nextDue !== undefined && <span>· next on day {nextDue}</span>}
    </p>
    {assumption.watch_for && <p className="mt-2 text-sm leading-relaxed text-muted">Watching for: {assumption.watch_for}</p>}
    <Activity state={state} node={assumption.id} title="Checking now" />
    <Section title="History">
      {checks.length ? <ol>{checks.map((check, i) => <CheckEntry key={check.id} check={check} last={i === checks.length - 1} className={arrived(check.id)} />)}</ol>
        : <p className="text-sm text-muted">Not checked yet.</p>}
    </Section>
  </div>
}

// One check, drawn like a commit in a git log: a dot on a rail, newest first.
function CheckEntry({ check, last, className }) {
  const dayLabel = useDayLabel()
  return <li className={`${className} relative flex gap-3 pb-6`}>
    {!last && <span aria-hidden="true" className="absolute left-[4.5px] top-4 bottom-0 w-px bg-line" />}
    <span className="mt-1.5 flex"><StatusDot status={check.status} size={10} /></span>
    <div className="min-w-0 flex-1">
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
        <span>{dayLabel(check.day)}</span><span className="font-medium text-ink">{STATUS_LABEL[check.status]}</span>
      </p>
      <p className="mt-1 text-sm leading-relaxed">{check.summary}</p>
      {!quiet(check.changed) && <p className="mt-1.5 text-sm leading-relaxed text-muted">Changed: {check.changed}</p>}
      {check.evidence?.length > 0 && <ul className="mt-2 space-y-1">
        {check.evidence.map((e, i) => <li key={i} className="text-xs leading-relaxed text-muted">
          <span className="font-medium text-ink">{e.source}</span> {e.detail}
          {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-0.5 text-ink underline underline-offset-2">Link<ArrowSquareOut size={11} aria-hidden="true" /></a>}
        </li>)}
      </ul>}
    </div>
  </li>
}

// What the node's agent is doing now: tool calls starting and ending, and its streamed text.
function Activity({ state, node, title }) {
  const running = state.running[node]
  const items = state.activity[node]
  if (!running || !items) return null
  return <Section title={title}>
    <ul className="space-y-2.5 text-sm">
      {items.map((item, i) => item.kind === 'text'
        ? <li key={i} className="leading-relaxed text-muted">{item.text}</li>
        : <li key={i} className="flex gap-2.5">
          {item.isError ? <WarningCircle className="mt-0.5 shrink-0 text-broken" />
            : item.status === 'end' ? <Check className="mt-0.5 shrink-0 text-muted" />
              : <SpinnerGap className="mt-0.5 shrink-0 text-muted motion-safe:animate-spin" />}
          <div className="min-w-0"><code className="text-[13px]">{item.name}</code>
            {item.preview && <p className="mt-0.5 leading-relaxed text-muted">{item.preview}</p>}</div>
        </li>)}
      {items.every(i => i.kind !== 'tool' || i.status === 'end') && <li className="flex items-center gap-2.5 text-muted">
        <SpinnerGap className="shrink-0 motion-safe:animate-spin" />Thinking</li>}
    </ul>
  </Section>
}

// The latest day's reports into the decision: one per assumption that was checked, then what the
// decision agent did with them. Routines still running show their latest step.
function Reports({ state, decision, onSelect }) {
  const dayLabel = useDayLabel()
  const assumptions = assumptionsOf(state, decision.id)
  const reports = reportsOf(state, decision.id)
  const arrived = useArrived(reports.map(c => c.id))
  const working = assumptions.filter(a => state.running[a.id])
  const resting = assumptions.filter(a => state.skipped[a.id] !== undefined)
  const outcome = outcomeOf(state, decision.id)
  const deciding = state.running[decision.id] === 'decision'
  if (state.day === null || (!reports.length && !working.length && !outcome && !deciding)) return null
  const row = 'flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised'
  return <Section title={`Reports · ${dayLabel(state.day)}`}>
    <ul className="-mx-2">
      {reports.map(c => !state.running[c.assumption_id] && <li key={c.id} className={arrived(c.id)}>
        <button onClick={() => onSelect(c.assumption_id)} className={row}>
          <span className="mt-1.5 flex"><StatusDot status={c.status} /></span>
          <span className="w-6 shrink-0 font-medium">{c.assumption_id}</span>
          <span className="min-w-0"><span className="font-medium">{STATUS_LABEL[c.status]}</span>
            <span title={c.summary} className="line-clamp-2 leading-relaxed text-muted">{c.summary}</span></span>
        </button>
      </li>)}
      {working.map(a => {
        const step = state.activity[a.id]?.findLast(i => i.kind === 'tool')
        return <li key={a.id}><button onClick={() => onSelect(a.id)} className={row}>
          <SpinnerGap className="mt-0.5 shrink-0 text-muted motion-safe:animate-spin" aria-hidden="true" />
          <span className="w-6 shrink-0 font-medium">{a.id}</span>
          <span className="min-w-0 text-muted">{step ? <code className="text-[13px]">{step.name}</code> : 'Starting'}
            {step?.preview && <span className="block leading-relaxed">{step.preview}</span>}</span>
        </button></li>
      })}
      {resting.map(a => <li key={a.id} className="flex items-start gap-2.5 px-2 py-1.5 text-sm text-muted">
        <span className="mt-1.5 flex"><StatusDot status="unknown" /></span>
        <span className="w-6 shrink-0 font-medium">{a.id}</span>
        <span>Not due until day {state.skipped[a.id]}</span>
      </li>)}
    </ul>
    {outcome && !deciding && <div className="mt-3"><Outcome key={outcome.id} notification={outcome} owner={decision.owner} /></div>}
  </Section>
}

function Outcome({ notification: n, owner }) {
  if (!isSent(n)) return <div className="arrive rounded-lg px-3 py-2.5 text-sm text-muted outline outline-1 -outline-offset-1 outline-line">
    <p className="flex items-center gap-1.5 font-medium"><BellSlash size={15} aria-hidden="true" />Held back</p>
    <p className="mt-1 leading-relaxed">{n.message}</p>
  </div>
  const tone = toneOfUrgency(n.urgency)
  return <div className={`arrive rounded-lg px-3 py-2.5 text-sm tint-${tone}`}>
    <p className="flex items-center gap-1.5 font-medium"><PaperPlaneTilt size={15} weight="fill" style={{ color: `var(--${tone})` }} aria-hidden="true" />
      Sent to {owner}<span className="font-normal text-muted">· {URGENCY_LABEL[n.urgency]}</span></p>
    <p className="mt-1 leading-relaxed">{n.title}</p>
  </div>
}

function DecisionPanel({ state, decision, onSelect, onAct }) {
  const dayLabel = useDayLabel()
  const worst = worstUrgency(state, decision.id)
  const assumptions = assumptionsOf(state, decision.id)
  const versions = decision.history?.length > 1 ? [...decision.history].reverse() : null
  const changes = state.changes.filter(c => c.decision_id === decision.id)
  return <div>
    <div className="flex items-center justify-between gap-3">
      <Kicker>Decision {decision.id}</Kicker>
      {worst && <StatusTag status={decisionTone(state, decision.id)} label={worst === 'none' ? 'Holding' : URGENCY_LABEL[worst]} />}
    </div>
    <h2 key={decision.title} className="arrive mt-2 text-lg font-semibold leading-snug text-balance">{decision.title}</h2>
    <p className="mt-2 text-sm text-muted">Made by {decision.owner} on day {decision.made_on_day}{changes.length > 0 && `, changed on day ${changes.at(-1).day}`}</p>
    <Activity state={state} node={`${decision.id}:action`} title="Changing the decision" />
    <Reports state={state} decision={decision} onSelect={onSelect} />
    <Activity state={state} node={decision.id} title="Deciding" />
    <Section title="Rests on">
      <ul className="-mx-2">
        {assumptions.map(a => <li key={a.id}>
          <button onClick={() => onSelect(a.id)} className="flex w-full gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised">
            <span className="mt-1.5 flex"><StatusDot status={statusOf(state, a.id)} /></span>
            <span className="w-6 shrink-0 font-medium">{a.id}</span><span className="leading-relaxed">{a.statement}</span>
          </button>
        </li>)}
      </ul>
    </Section>
    <Section title="Change this decision">
      <ChangeDecision decision={decision} onAct={onAct} disabled={state.streaming} />
    </Section>
    {versions && <Section title="Versions">
      <ol>{versions.map((v, i) => {
        const change = changes[versions.length - 2 - i] // version k came from change k-1; the first had none
        return <li key={i} className="relative flex gap-3 pb-5">
          {i < versions.length - 1 && <span aria-hidden="true" className="absolute left-[4.5px] top-4 bottom-0 w-px bg-line" />}
          <span className={`mt-1.5 inline-block size-2.5 shrink-0 rounded-full ${i === 0 ? 'bg-ink' : 'bg-line'}`} aria-hidden="true" />
          <div className="min-w-0 text-sm">
            <p className="text-xs text-muted">{dayLabel(v.day)}{i === 0 && ' · Current'}</p>
            <p className={`mt-1 leading-relaxed ${i === 0 ? 'font-medium' : 'text-muted'}`}>{v.title}</p>
            {change && <p className="mt-1 text-xs leading-relaxed text-muted">{change.summary}</p>}
          </div>
        </li>
      })}</ol>
    </Section>}
  </div>
}

function ChangeDecision({ decision, onAct, disabled }) {
  const [draft, setDraft] = useState('')
  function submit(e) {
    e.preventDefault()
    if (!draft.trim() || disabled) return
    onAct(decision.id, draft.trim())
    setDraft('')
  }
  return <form onSubmit={submit} className="flex items-center gap-2 rounded-lg border border-line bg-canvas p-1 pl-3 focus-within:border-ink">
    <label htmlFor="change-decision" className="sr-only">How should {decision.id} change?</label>
    <input id="change-decision" value={draft} onChange={e => setDraft(e.target.value)} autoComplete="off"
      placeholder={`What should ${decision.owner} do instead?`}
      className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none focus-visible:outline-none placeholder:text-muted" />
    <button disabled={disabled || !draft.trim()} className="rounded-md bg-raised px-3 py-1.5 text-sm font-medium hover:bg-line disabled:text-muted disabled:hover:bg-raised">Change</button>
  </form>
}

function TranscriptPanel({ state }) {
  return <div>
    <Kicker>Source</Kicker>
    <Activity state={state} node="source" title="Reading" />
    <div className="prose-transcript mt-3 text-sm">
      <Markdown>{state.transcript}</Markdown>
    </div>
  </div>
}

const urgencyIcon = { note: Info, alert: Warning, urgent: WarningOctagon }

// The decision agents' messages, newest first. Held-back ones stay quiet: they were not sent.
// With onAct, each next step of a sent message is a button that changes the decision.
export function Notifications({ notifications, when, label, empty, onAct, acted = () => false, disabled }) {
  const dayLabel = useDayLabel()
  when ??= n => dayLabel(n.day)
  const arrived = useArrived(notifications.map(n => n.id))
  if (!notifications.length) return <p className="text-sm text-muted">{empty}</p>
  return <ol className="space-y-3">
    {[...notifications].reverse().map(n => {
      const meta = [label?.(n), when(n)].filter(Boolean).join(' · ')
      if (!isSent(n)) return <li key={n.id} className={`${arrived(n.id)} rounded-lg px-4 py-3 text-muted outline outline-1 -outline-offset-1 outline-line`}>
        <p className="flex items-center gap-1.5 text-xs">
          <BellSlash size={15} aria-hidden="true" /><span className="font-semibold">Held back</span><span>· {meta}</span>
        </p>
        <p className="mt-1.5 text-sm leading-relaxed">{n.message}</p>
      </li>
      const tone = toneOfUrgency(n.urgency)
      const Icon = urgencyIcon[n.urgency]
      const loud = n.urgency === 'urgent' || n.urgency === 'alert'
      return <li key={n.id} className={`${arrived(n.id)} rounded-lg p-4 ${loud ? `tint-${tone}` : 'bg-raised'}`}>
        <p className="flex items-center gap-1.5 text-xs">
          <Icon weight="fill" size={15} style={{ color: `var(--${tone})` }} aria-hidden="true" />
          <span className="font-semibold">{URGENCY_LABEL[n.urgency]}</span>
          <span className="text-muted">· {meta}</span>
        </p>
        <h3 className="mt-2 font-semibold leading-snug">{n.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed">{n.message}</p>
        {n.next_steps?.length > 0 && (onAct
          ? <ul className="-mx-2 mt-3 space-y-0.5 text-sm">
            {n.next_steps.map((step, i) => {
              const done = acted(n.decision_id, step)
              return <li key={i}><button onClick={() => onAct(n.decision_id, step)} disabled={disabled || done}
                className="group flex w-full items-start gap-2 rounded-md px-2 py-1 text-left leading-relaxed hover:bg-canvas/70 disabled:hover:bg-transparent">
                {done ? <Check size={14} weight="bold" className="mt-1 shrink-0" aria-label="Done" />
                  : <ArrowRight size={14} className="mt-1 shrink-0 opacity-60 group-hover:opacity-100 group-disabled:opacity-60" aria-hidden="true" />}
                <span className={done ? 'text-muted' : ''}>{step}</span>
              </button></li>
            })}
          </ul>
          : <ul className="mt-3 space-y-1 text-sm">
            {n.next_steps.map((step, i) => <li key={i} className="flex gap-2 leading-relaxed">
              <span aria-hidden="true" className="mt-2.5 h-px w-2.5 shrink-0 bg-current opacity-60" />{step}</li>)}
          </ul>)}
      </li>
    })}
  </ol>
}
