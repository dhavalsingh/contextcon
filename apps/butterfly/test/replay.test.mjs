import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { app } from '../server/index.mjs'
import { events, extraction, initialWorld, applyEvent, isDue, nextDueDay } from '../server/world.mjs'
import { recordingFile } from '../server/engine.mjs'

const post = path => app.request(path, { method: 'POST' })
const click = async id => {
  const res = await post(`/api/events/${id}?mode=replay&speed=Infinity`)
  return { status: res.status, lines: (await res.text()).split('\n').filter(Boolean).map(l => JSON.parse(l)) }
}
const state = async () => (await app.request('/api/state')).json()
const recorded = id => readFileSync(recordingFile(id), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))

beforeEach(() => post('/api/reset'))

test('events apply only in story order', async () => {
  assert.equal((await click('ship-5')).status, 409)
  assert.equal((await click('hackathon')).status, 200)
  assert.equal((await click('hackathon')).status, 409)
  assert.equal((await click('ship-5')).status, 200)
  assert.deepEqual((await state()).events_applied, ['hackathon', 'ship-5'])
})

test('replaying all six clicks rebuilds state from the recordings', async () => {
  for (const { id } of events) {
    const { status, lines } = await click(id)
    assert.equal(status, 200)
    assert.equal(lines.at(-1).type, 'done')
  }
  const s = await state()
  const all = events.flatMap(e => recorded(e.id))
  assert.equal(s.day, 30)
  assert.deepEqual(s.assumptions.map(a => a.id), extraction.assumptions.map(a => a.id))
  assert.deepEqual(s.checks, all.filter(l => l.type === 'check').map(l => l.check))
  assert.deepEqual(s.notifications, all.filter(l => l.type === 'notification').map(l => l.notification))
  assert.deepEqual(s.world, events.reduce(applyEvent, initialWorld()))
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
