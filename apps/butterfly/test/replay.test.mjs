import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { app } from '../server/index.mjs'
import { loadScenario, applyEvent, applyPatch, patchError, isDue, nextDueDay } from '../server/world.mjs'
import { recordingFile, applyLine } from '../server/engine.mjs'

const butterfly = loadScenario('butterfly')
const post = (path, body) => app.request(path, body
  ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
  : { method: 'POST' })
const click = async id => {
  const res = await post(`/api/events/${id}?mode=replay&speed=Infinity`)
  return { status: res.status, lines: (await res.text()).split('\n').filter(Boolean).map(l => JSON.parse(l)) }
}
const state = async () => (await app.request('/api/state')).json()
const recorded = id => readFileSync(recordingFile('butterfly', id), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))

beforeEach(() => post('/api/scenario', { id: 'butterfly' }))

test('events apply only in story order', async () => {
  assert.equal((await click('ship-5')).status, 409)
  assert.equal((await click('hackathon')).status, 200)
  assert.equal((await click('hackathon')).status, 409)
  assert.equal((await click('ship-5')).status, 200)
  assert.deepEqual((await state()).events_applied, ['hackathon', 'ship-5'])
})

test('replaying all six clicks rebuilds state from the recordings', async () => {
  for (const { id } of butterfly.events) {
    const { status, lines } = await click(id)
    assert.equal(status, 200)
    assert.equal(lines.at(-1).type, 'done')
  }
  const s = await state()
  const all = butterfly.events.flatMap(e => recorded(e.id))
  assert.equal(s.day, 30)
  assert.deepEqual(s.assumptions.map(a => a.id), butterfly.extraction.assumptions.map(a => a.id))
  assert.ok(s.assumptions.every(a => a.decision_id === 'D1'))
  assert.deepEqual(s.decision, s.decisions[0])
  assert.deepEqual(s.checks, all.filter(l => l.type === 'check').map(l => l.check))
  assert.deepEqual(s.notifications, all.filter(l => l.type === 'notification').map(l => l.notification))
  assert.deepEqual(s.world, butterfly.events.reduce(applyEvent, loadScenario('butterfly').world))
  assert.equal(s.spend_history.length, 6)
})

test('Driftwatch replays its live extraction, with one notification per decision on every click', async () => {
  await post('/api/scenario', { id: 'driftwatch' })
  const { events } = loadScenario('driftwatch')
  for (const { id } of events) assert.equal((await click(id)).lines.at(-1).type, 'done')
  const s = await state()
  const ids = s.assumptions.map(a => a.id)
  assert.ok(s.decisions.length > 1)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(s.assumptions.every(a => s.decisions.some(d => d.id === a.decision_id)))
  for (const { day } of events)
    for (const d of s.decisions) assert.equal(s.notifications.filter(n => n.day === day && n.decision_id === d.id).length, 1, `${d.id} day ${day}`)
  assert.ok(s.notifications.some(n => n.urgency === 'none'))
})

test('switching scenario resets state and lists every scenario', async () => {
  await click('hackathon')
  const res = await post('/api/scenario', { id: 'driftwatch' })
  assert.equal(res.status, 200)
  const s = await state()
  assert.equal(s.scenario.id, 'driftwatch')
  assert.deepEqual(s.scenarios.map(x => x.id), ['butterfly', 'driftwatch'])
  assert.deepEqual(s.events.map(e => e.id), loadScenario('driftwatch').events.map(e => e.id))
  assert.ok(s.events.every(e => !('patch' in e)))
  assert.deepEqual([s.events_applied, s.decisions, s.decision, s.live_only], [[], [], null, false])
  assert.equal(s.world.company, 'Kestrel')
  assert.equal((await post('/api/scenario', { id: 'nope' })).status, 404)
})

test('decision lines keep each decision with its own assumptions, and a change makes clicks live', async () => {
  const decision = (id, title) => ({ id, title, owner: 'Priya', made_on_day: 0 })
  applyLine({ type: 'extraction', decision: decision('D1', 'Use Gemini'), assumptions: [{ id: 'A1', decision_id: 'D1', statement: 'x', cadence_days: 1 }] })
  applyLine({ type: 'extraction', decision: decision('D2', 'Use VectorHub'), assumptions: [{ id: 'A2', decision_id: 'D2', statement: 'y', cadence_days: 7 }] })
  const change = { id: 'C1', decision_id: 'D1', day: 0, action: 'Switch to Qwen', summary: 'Prod uses Qwen.', patch: [] }
  applyLine({ type: 'decision_update', decision: { ...decision('D1', 'Use Qwen'), history: [{ day: 0, title: 'Use Gemini' }, { day: 0, title: 'Use Qwen' }] }, change })
  const s = await state()
  assert.deepEqual(s.decisions.map(d => d.title), ['Use Qwen', 'Use VectorHub'])
  assert.equal(s.decision.title, 'Use Qwen')
  assert.deepEqual(s.assumptions.map(a => [a.id, a.decision_id]), [['A1', 'D1'], ['A2', 'D2']])
  assert.deepEqual(s.changes, [change])
  assert.equal(s.live_only, true)
  assert.equal((await post('/api/decisions/D9/act', { action: 'Switch' })).status, 404)
})

test('patches apply only to paths that exist', () => {
  const world = { spend: { daily_usd: 10 }, vendors: [{ used_by_prod: false }], slack: [] }
  assert.equal(patchError(world, [{ op: 'set', path: 'spend.daily_usd', value: 4 }, { op: 'set', path: 'vendors.0.used_by_prod', value: true }, { op: 'append', path: 'slack', value: { text: 'hi' } }]), null)
  assert.match(patchError(world, [{ op: 'set', path: 'spend.weekly_usd', value: 4 }]), /No such path/)
  assert.match(patchError(world, [{ op: 'set', path: 'vendors.3.used_by_prod', value: true }]), /No such path/)
  assert.match(patchError(world, [{ op: 'append', path: 'spend', value: 1 }]), /not a list/)
  assert.match(patchError(world, [{ op: 'delete', path: 'spend' }]), /Unknown patch op/)
  assert.match(patchError(world, []), /at least one/)
  assert.equal(world.spend.daily_usd, 10)
  assert.equal(applyPatch(world, [{ op: 'set', path: 'spend.daily_usd', value: 4 }]).spend.daily_usd, 4)
})

test('every scripted event applies to its scenario', () => {
  for (const id of ['butterfly', 'driftwatch']) {
    const { world, events } = loadScenario(id)
    for (const event of events) assert.doesNotThrow(() => applyEvent(world, event), `${id} ${event.id}`)
  }
})

test('routines run when due and skip otherwise', () => {
  const a3 = { id: 'A3', cadence_days: 30 }
  const a2 = { id: 'A2', cadence_days: 3 }
  assert.equal(isDue(a3, [], 0), true)
  const checks = [{ assumption_id: 'A3', day: 0 }, { assumption_id: 'A2', day: 18 }]
  assert.equal(isDue(a3, checks, 21), false)
  assert.equal(nextDueDay(a3, checks), 30)
  assert.equal(isDue(a3, checks, 30), true)
  assert.equal(isDue(a2, checks, 20), false)
  assert.equal(isDue(a2, checks, 21), true)
})

test('recordings follow the due schedule', () => {
  const ran = { hackathon: 'A1 A2 A3 A4 A5', 'ship-5': 'A1 A2 A4 A5', 'ramp-10': 'A1 A2 A4 A5', 'new-model': 'A1 A2', 'ramp-20': 'A1 A2 A4 A5', 'month-end': 'A1 A2 A3 A4 A5' }
  for (const [id, ids] of Object.entries(ran)) {
    const checked = recorded(id).filter(l => l.type === 'check').map(l => l.check.assumption_id).sort()
    assert.deepEqual(checked, ids.split(' '), id)
  }
})
