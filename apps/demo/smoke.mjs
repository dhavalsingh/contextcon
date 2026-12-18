import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const base = 'http://127.0.0.1:3000'
const authorization = 'Basic ' + Buffer.from('demo:' + readFileSync('.local/password', 'utf8').trim()).toString('base64')
for (const path of ['/', '/api/health', '/api/agent']) {
  assert.equal((await fetch(base + path)).status, 401)
}
const get = path => fetch(base + path, { headers: { authorization } })
assert.equal((await get('/')).status, 200)
for (const path of ['/.local/password', '/agent.mjs', '/server.mjs', '/package.json']) {
  assert.equal((await get(path)).status, 404)
}
const post = body => fetch(base + '/api/agent', {
  method: 'POST', headers: { authorization, 'Content-Type': 'application/json' },
  body: JSON.stringify(body), signal: AbortSignal.timeout(95000)
})
assert.equal((await post({message:'test',history:[{role:'system',content:'test'}]})).status, 400)
console.log('Auth, file boundaries and request validation passed')
const response = await post({
  history: [{role:'user',content:'My timezone is Asia/Kolkata.'},{role:'assistant',content:'Understood.'}],
  message: 'Call world_time to convert 12:15 UTC to my timezone. Use web_search once to find the official site of the IANA time zone database. Reply with the converted time in 24 hour format and a source link.'
})
assert.equal(response.status, 200)
const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line))
const answer = events.filter(e => e.type === 'text').map(e => e.text).join('')
console.log(events.filter(e => e.type !== 'text'), answer)
for (const name of ['web_search','world_time'])
  assert(events.some(e => e.name === name && e.status === 'end' && !e.isError))
assert.equal(events.at(-1).type,'done')
assert.match(answer, /17:45/)
assert.match(answer, /iana\.org/)
