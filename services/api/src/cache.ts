interface Entry {
  expires: number
  value: unknown
}

const entries = new Map<string, Entry>()
const MAX_ENTRIES = 2000

/**
 * Per-isolate cache of finished values. In-flight promises are deliberately not shared:
 * a Worker request that awaits I/O started by another request can hang.
 */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key)
  if (hit && hit.expires > Date.now()) return hit.value as T
  const value = await load()
  if (entries.size >= MAX_ENTRIES) {
    const now = Date.now()
    for (const [k, e] of entries) if (e.expires <= now) entries.delete(k)
    if (entries.size >= MAX_ENTRIES) entries.clear()
  }
  entries.set(key, { expires: Date.now() + ttlMs, value })
  return value
}
