import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Value } from 'typebox/value'
import { STREAM_EVENTS, CheckParams, NotifyParams } from '../contract.mjs'
import { apply, emptyState, hydrate, reportsOf, outcomeOf, worstUrgency, assumptionsOf } from '../src/state.js'

const dir = new URL('../src/dev-fixtures/driftwatch/', import.meta.url)
const lines = name => readFileSync(new URL(`${name}.ndjson`, dir), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const play = (state, name) => [{ type: 'stream_start' }, ...lines(name)].reduce(apply, state)
const clicks = JSON.parse(readFileSync(new URL('../story/driftwatch/events.json', import.meta.url), 'utf8')).map(e => e.id)

test('Driftwatch fixtures follow the contract', () => {
  for (const file of readdirSync(dir)) {
    const stream = lines(file.replace(/\.ndjson$/, ''))
    assert.equal(stream.at(-1).type, 'done', file)
    const decided = stream.filter(l => l.type === 'agent_start' && l.agent === 'decision').map(l => l.id)
    const notified = stream.filter(l => l.type === 'notification').map(l => l.notification.decision_id)
    assert.deepEqual(notified, decided, `${file}: one notification per decision agent run`)
    for (const l of stream) {
      assert.ok(STREAM_EVENTS.includes(l.type), `${file}: ${l.type}`)
      if (l.type === 'check') {
        const { id, assumption_id, day, ...params } = l.check
        assert.ok(Value.Check(CheckParams, params), `${file}: check ${id}`)
      }
      if (l.type === 'notification') {
        const { id, decision_id, day, to, ...params } = l.notification
        assert.ok(Value.Check(NotifyParams, params), `${file}: notification ${id}`)
      }
    }
  }
})

test('several decisions keep their own assumptions, reports and outcome', () => {
  const s = ['kickoff', 'design-partners'].reduce(play, emptyState)
  assert.deepEqual(s.decisions.map(d => d.id), ['D1', 'D2'])
  assert.deepEqual(assumptionsOf(s, 'D2').map(a => a.id), ['A5', 'A6'])
  assert.deepEqual(reportsOf(s, 'D2').map(c => c.id), ['A5-12'])
  assert.equal(s.skipped.A6, 14)
  assert.equal(outcomeOf(s, 'D1').urgency, 'urgent')
  assert.equal(s.checks.length, 11, 'a click keeps the checks of earlier clicks')
})

test('acting changes the decision, locks live and restarts its urgency', () => {
  let s = ['kickoff', 'design-partners'].reduce(play, emptyState)
  assert.equal(worstUrgency(s, 'D1'), 'urgent')
  s = play(s, 'act-D1')
  const d1 = s.decisions.find(d => d.id === 'D1')
  assert.equal(d1.history.length, 2)
  assert.equal(d1.title, d1.history.at(-1).title)
  assert.equal(s.live_only, true)
  assert.equal(worstUrgency(s, 'D1'), 'note')
  assert.equal(worstUrgency(s, 'D2'), 'alert')
  assert.equal(outcomeOf(s, 'D1').urgency, 'note')
  assert.deepEqual(reportsOf(s, 'D1').map(c => c.id), ['A1-12-after', 'A2-12-after', 'A3-12-after', 'A4-12-after'])
  assert.equal(s.running['D1:action'], undefined)
})

test('every click replays in order', () => {
  const s = clicks.reduce(play, emptyState)
  assert.equal(s.events_applied.length, clicks.length)
  assert.equal(s.notifications.length, clicks.length * 2)
})

test('older server state reads as one decision', () => {
  const s = hydrate({ decision: { id: 'D1', title: 'x' }, assumptions: [{ id: 'A1' }] })
  assert.deepEqual(s.decisions.map(d => d.id), ['D1'])
  assert.equal(s.assumptions[0].decision_id, 'D1')
})
