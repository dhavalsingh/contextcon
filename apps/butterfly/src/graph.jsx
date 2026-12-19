import { useLayoutEffect, useRef, useState } from 'react'
import { decisionTone, statusOf, STATUS_LABEL } from './state.js'

// Fixed radial layout: the source transcript at the top, the decision in the middle, and the
// assumptions spread evenly around the rest of the circle. Units are CSS pixels.
function layout(count, width, height) {
  const labelW = 150
  const labelled = Math.min(width / 2 - labelW / 2 - 12, height / 2 - 24 - 56, 230)
  // When labels would crowd the ring, drop them; the decision panel lists the statements instead.
  const compact = labelled < 170
  const nodeR = compact ? 20 : 24
  const R = compact ? Math.max(80, Math.min(width / 2 - nodeR - 24, height / 2 - nodeR - 40, 200)) : labelled
  const angles = Array.from({ length: count }, (_, i) => -90 + (i + 1) * 360 / (count + 1))
  return { compact, nodeR, labelW, R, angles, decisionR: compact ? 28 : 34 }
}

function wrap(text, maxChars, maxLines = 3) {
  const lines = []
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1)
    if (last !== undefined && (last + ' ' + word).length <= maxChars) lines[lines.length - 1] = last + ' ' + word
    else lines.push(word)
  }
  if (lines.length > maxLines) lines.splice(maxLines - 1, Infinity, lines.slice(maxLines - 1).join(' ').slice(0, maxChars - 1) + '…')
  return lines
}

function Label({ lines, y, above, muted }) {
  const lineH = 17
  const top = above ? y - lineH * (lines.length - 1) : y
  return <text className={`node-label ${muted ? 'muted' : ''}`} textAnchor="middle">
    {lines.map((line, i) => <tspan key={i} x="0" y={top + i * lineH}>{line}</tspan>)}
  </text>
}

function Node({ id, x, y, r, tone, label, labelLines, above, selected, running, onSelect, title, muted, className = '' }) {
  const toneVar = `var(--${tone})`
  return <g className={`moves ${className}`} style={{ transform: `translate(${x}px, ${y}px)` }}>
    <g className="node" role="button" tabIndex={0} aria-pressed={selected} aria-label={title}
      onClick={() => onSelect(id)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(id))}>
      <title>{title}</title>
      {running && <circle className="pulse" r={r} style={{ stroke: toneVar }} />}
      <circle className="node-ring" r={r + 6} />
      <circle className="node-core" r={r} style={{ fill: `color-mix(in oklch, ${toneVar} var(--tint), var(--canvas))`, stroke: toneVar }} />
      <text textAnchor="middle" dy="0.35em" fontSize={r > 26 ? 15 : 13} fontWeight="600" fill="var(--ink)">{label}</text>
      <Label lines={labelLines} y={above ? -r - 12 : r + 20} above={above} muted={muted} />
    </g>
  </g>
}

export function Graph({ state, selected, onSelect }) {
  const box = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  const { width, height } = size
  const { assumptions, decision, running } = state
  const { compact, nodeR, labelW, R, angles, decisionR } = layout(assumptions.length, width, height)
  const chars = Math.floor(labelW / 7.2)
  const at = deg => [R * Math.cos(deg * Math.PI / 180), R * Math.sin(deg * Math.PI / 180)]
  const decisionTitle = decision ? decisionTone(state) : 'unknown'

  return <div ref={box} className="absolute inset-0">
    {width > 0 && <svg width={width} height={height} viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} className="block select-none">
      {[-90, ...angles].map((deg, i) => decision &&
        <line key={i} className={`edge moves ${i ? 'enter' : ''}`} x1={decisionR + 6} x2={R - (i ? nodeR : 18) - 6} y1="0" y2="0"
          strokeDasharray={i ? undefined : '4 5'} style={{ transform: `rotate(${deg}deg)` }} />)}
      <Node id="source" x={0} y={-R} r={18} tone="unknown" label="" labelLines={['HLD session']} above muted
        title="Source: the HLD agent session" selected={selected === 'source'} running={running.source} onSelect={onSelect} />
      <TranscriptGlyph y={-R} />
      {decision && <Node id={decision.id} x={0} y={0} r={decisionR} tone={decisionTitle} label={decision.id}
        labelLines={compact ? [] : wrap(decision.title, 28)} title={`${decision.id}: ${decision.title}`}
        selected={selected === decision.id} running={running[decision.id]} onSelect={onSelect} className="enter" />}
      {assumptions.map((a, i) => {
        const [x, y] = at(angles[i])
        const status = statusOf(state, a.id)
        return <Node key={a.id} id={a.id} x={x} y={y} r={nodeR} tone={status} label={a.id}
          labelLines={compact ? [] : wrap(a.statement, chars)} title={`${a.id}: ${a.statement} (${STATUS_LABEL[status]})`}
          selected={selected === a.id} running={running[a.id]} onSelect={onSelect} className="enter" />
      })}
    </svg>}
  </div>
}

// A small page icon drawn inside the source node.
function TranscriptGlyph({ y }) {
  return <g className="moves pointer-events-none" style={{ transform: `translate(0px, ${y}px)` }} fill="none" stroke="var(--muted)" strokeWidth="1.6" strokeLinejoin="round">
    <path d="M-5 -7 h6 l4 4 v10 h-10 z" />
    <path d="M-2.5 0 h5 M-2.5 3 h5" strokeLinecap="round" />
  </g>
}

export function Legend() {
  return <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
    {Object.entries(STATUS_LABEL).map(([status, label]) =>
      <li key={status} className="flex items-center gap-1.5"><StatusDot status={status} />{label}</li>)}
  </ul>
}

export function StatusDot({ status, size = 8 }) {
  return <span aria-hidden="true" className="inline-block shrink-0 rounded-full transition-colors duration-700"
    style={{ width: size, height: size, background: `var(--${status})` }} />
}
