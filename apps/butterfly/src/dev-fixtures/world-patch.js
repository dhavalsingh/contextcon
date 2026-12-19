// Applies an event's patch (story/events.json) to the world, as the server does. Mock mode only.
export function applyPatch(world, patch) {
  const next = structuredClone(world)
  for (const { op, path, value } of patch) {
    const keys = path.split('.')
    const last = keys.pop()
    const parent = keys.reduce((o, k) => o[k], next)
    if (op === 'set') parent[last] = value
    else if (op === 'append') parent[last] = [...(parent[last] || []), value]
  }
  return next
}
