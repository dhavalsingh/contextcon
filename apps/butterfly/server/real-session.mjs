// Usage: node server/real-session.mjs <claude-code-session.jsonl>
// Writes the session's user and assistant text, without tool output or keys, to .local/real-session.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { realSessionFile } from './engine.mjs'

const MAX_CHARS = 60000
const file = process.argv[2]
if (!file) throw new Error('Usage: node server/real-session.mjs <session.jsonl>')

const redact = text => text
  .replace(/\b(sk|pk|rk|ghp|gho|github_pat|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}/g, '[redacted key]')
  .replace(/\b([A-Z][A-Z0-9_]*(KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)\s*[=:]\s*\S+/g, '$1=[redacted]')
  .replace(/\bBearer\s+[-._A-Za-z0-9]{12,}/g, 'Bearer [redacted]')
  .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]')

const textOf = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.filter(c => c.type === 'text').map(c => c.text).join('\n') : ''

const turns = readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap(line => {
  const entry = JSON.parse(line)
  if (!['user', 'assistant'].includes(entry.type) || entry.isMeta) return []
  const text = textOf(entry.message?.content).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
  if (!text || /^<(command|local-command)/.test(text)) return []
  return [`**${entry.type === 'user' ? 'User' : 'Agent'}:** ${redact(text)}`]
})

let markdown = `# Real session\n\n${turns.join('\n\n')}\n`
if (markdown.length > MAX_CHARS) markdown = markdown.slice(0, MAX_CHARS) + '\n\n[cut at 60k characters]\n'
mkdirSync(new URL('.', realSessionFile), { recursive: true })
writeFileSync(realSessionFile, markdown)
console.log(`${turns.length} turns, ${markdown.length} characters -> ${fileURLToPath(realSessionFile)}`)
