import { useRef } from 'react'
import Markdown from 'react-markdown'
import { ArrowSquareOut, CheckCircle, Info, Warning, WarningOctagon, SpinnerGap, Check, WarningCircle, Clock, Quotes } from '@phosphor-icons/react'
import { StatusDot } from './graph.jsx'
import { cadenceLabel, decisionTone, statusOf, STATUS_LABEL, toneOfUrgency, URGENCY_LABEL, worstUrgency } from './state.js'
import events from '../story/events.json'

const dateOfDay = Object.fromEntries(events.map(e => [e.day, e.date]))
export const formatDate = date => new Date(date + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const dayLabel = day => dateOfDay[day] ? `Day ${day} · ${formatDate(dateOfDay[day])}` : `Day ${day}`
// Items already on screen when a list mounts stay still; only ones that arrive later animate in.
function useArrived(ids) {
  const initial = useRef(null)
  initial.current ??= new Set(ids)
  return id => initial.current.has(id) ? '' : 'arrive'
}
const quiet = changed => !changed || /^(nothing|first check)$/i.test(changed.trim())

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

export function Panel({ state, selected, onSelect }) {
  const assumption = state.assumptions.find(a => a.id === selected)
  if (assumption) return <AssumptionPanel key={assumption.id} state={state} assumption={assumption} />
  if (state.decision && selected === state.decision.id) return <DecisionPanel state={state} onSelect={onSelect} />
  return <TranscriptPanel state={state} />
}

function AssumptionPanel({ state, assumption }) {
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
      <div><blockquote className="italic leading-relaxed">{assumption.quote.replace(/^["“”']+|["“”']+$/g, '')}</blockquote>
        <figcaption className="mt-1 text-xs text-muted">H1, in the HLD session</figcaption></div>
    </figure>}
    <p className="mt-4 flex items-center gap-2 text-sm text-muted">
      <Clock size={15} aria-hidden="true" />{cadenceLabel(assumption.cadence_days)}
      {nextDue !== undefined && <span>· next on day {nextDue}</span>}
    </p>
    {assumption.watch_for && <p className="mt-2 text-sm leading-relaxed text-muted">Watching for: {assumption.watch_for}</p>}
    <Activity state={state} node={assumption.id} />
    <Section title="History">
      {checks.length ? <ol>{checks.map((check, i) => <CheckEntry key={check.id} check={check} last={i === checks.length - 1} className={arrived(check.id)} />)}</ol>
        : <p className="text-sm text-muted">Not checked yet.</p>}
    </Section>
  </div>
}

// One check, drawn like a commit in a git log: a dot on a rail, newest first.
function CheckEntry({ check, last, className }) {
  return <li className={`${className} relative flex gap-3 pb-6`}>
    {!last && <span aria-hidden="true" className="absolute left-[4.5px] top-4 bottom-0 w-px bg-line" />}
    <span className="mt-1.5"><StatusDot status={check.status} size={10} /></span>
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
function Activity({ state, node }) {
  const running = state.running[node]
  const items = state.activity[node]
  if (!running || !items) return null
  return <Section title="Checking now">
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

// While a click runs, the latest step of every assumption routine, so the work is visible from the decision.
function RoutinesNow({ state, onSelect }) {
  const ids = Object.keys(state.running).filter(id => state.running[id] === 'routine')
  if (!ids.length) return null
  return <Section title="Checking now">
    <ul className="space-y-2 text-sm">
      {ids.map(id => {
        const step = state.activity[id]?.findLast(i => i.kind === 'tool')
        return <li key={id}><button onClick={() => onSelect(id)} className="flex w-full items-start gap-2.5 text-left">
          <SpinnerGap className="mt-0.5 shrink-0 text-muted motion-safe:animate-spin" />
          <span className="w-6 shrink-0 font-medium">{id}</span>
          <span className="min-w-0 text-muted">{step ? <code className="text-[13px]">{step.name}</code> : 'Starting'}
            {step?.preview && <span className="block leading-relaxed">{step.preview}</span>}</span>
        </button></li>
      })}
    </ul>
  </Section>
}

function DecisionPanel({ state, onSelect }) {
  const { decision } = state
  const worst = worstUrgency(state)
  return <div>
    <div className="flex items-center justify-between gap-3">
      <Kicker>Decision {decision.id}</Kicker>
      {worst && <StatusTag status={decisionTone(state)} label={URGENCY_LABEL[worst]} />}
    </div>
    <h2 className="mt-2 text-lg font-semibold leading-snug text-balance">{decision.title}</h2>
    <p className="mt-2 text-sm text-muted">Made by {decision.owner} on day {decision.made_on_day}</p>
    <RoutinesNow state={state} onSelect={onSelect} />
    <Activity state={state} node={decision.id} />
    <Section title="Rests on">
      <ul className="-mx-2">
        {state.assumptions.map(a => <li key={a.id}>
          <button onClick={() => onSelect(a.id)} className="flex w-full gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised">
            <span className="mt-1.5"><StatusDot status={statusOf(state, a.id)} /></span>
            <span className="w-6 shrink-0 font-medium">{a.id}</span><span className="leading-relaxed">{a.statement}</span>
          </button>
        </li>)}
      </ul>
    </Section>
    <Section title="Sent to H1">
      {state.notifications.length ? <ol className="space-y-2">
        {[...state.notifications].reverse().map(n => <li key={n.id} className="flex gap-2.5 text-sm">
          <span className="mt-1.5"><StatusDot status={toneOfUrgency(n.urgency)} /></span>
          <span className="w-12 shrink-0 text-muted">Day {n.day}</span><span className="leading-relaxed">{n.title}</span>
        </li>)}
      </ol> : <p className="text-sm text-muted">Nothing yet.</p>}
    </Section>
  </div>
}

function TranscriptPanel({ state }) {
  return <div>
    <Kicker>Source</Kicker>
    <Activity state={state} node="source" />
    <div className="prose-transcript mt-3 text-sm">
      <Markdown>{state.transcript}</Markdown>
    </div>
  </div>
}

const urgencyIcon = { none: CheckCircle, note: Info, alert: Warning, urgent: WarningOctagon }

export function Notifications({ notifications, when = n => dayLabel(n.day) }) {
  const arrived = useArrived(notifications.map(n => n.id))
  if (!notifications.length) return <p className="text-sm text-muted">Messages from the decision agent to H1 show up here.</p>
  return <ol className="space-y-3">
    {[...notifications].reverse().map(n => {
      const tone = toneOfUrgency(n.urgency)
      const Icon = urgencyIcon[n.urgency]
      const loud = n.urgency === 'urgent' || n.urgency === 'alert'
      return <li key={n.id} className={`${arrived(n.id)} rounded-lg p-4 ${loud ? `tint-${tone}` : 'bg-raised'}`}>
        <p className="flex items-center gap-1.5 text-xs">
          <Icon weight="fill" size={15} style={{ color: `var(--${tone})` }} aria-hidden="true" />
          <span className="font-semibold">{URGENCY_LABEL[n.urgency]}</span>
          <span className="text-muted">· {when(n)}</span>
        </p>
        <h3 className="mt-2 font-semibold leading-snug">{n.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed">{n.message}</p>
        {n.next_steps?.length > 0 && <ul className="mt-3 space-y-1 text-sm">
          {n.next_steps.map((step, i) => <li key={i} className="flex gap-2 leading-relaxed">
            <span aria-hidden="true" className="mt-2.5 h-px w-2.5 shrink-0 bg-current opacity-60" />{step}</li>)}
        </ul>}
      </li>
    })}
  </ol>
}
