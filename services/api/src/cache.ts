interface Entry {
  expires: number
  value: unknown
}

/**
 * One space per kind of value (the key up to its first colon), so a flood of one kind, such as charts, can't push
 * out another, such as the asset list.
 */
const spaces = new Map<string, Map<string, Entry>>()
const MAX_PER_SPACE = 500
/** Any address works as a Cache API key. This one is never fetched. */
const SHARED_ORIGIN = 'https://cache.parity.internal/'

const spaceOf = (key: string) => {
  const name = key.split(':', 1)[0]!
  let space = spaces.get(name)
  if (!space) spaces.set(name, (space = new Map()))
  return space
}

function remember(key: string, ttlMs: number, value: unknown) {
  const space = spaceOf(key)
  space.delete(key)
  if (space.size >= MAX_PER_SPACE) {
    const now = Date.now()
    for (const [k, e] of space) if (e.expires <= now) space.delete(k)
    // Still full: drop the least recently used. A Map keeps insertion order, and a hit moves its entry to the end.
    for (const k of space.keys()) {
      if (space.size < MAX_PER_SPACE) break
      space.delete(k)
    }
  }
  space.set(key, { expires: Date.now() + ttlMs, value })
}

/** The cache every isolate in one Cloudflare location shares. Missing in tests. */
function sharedCache(): Cache | null {
  return typeof caches === 'undefined' ? null : (caches as unknown as { default: Cache }).default
}

/**
 * Cache of finished values, per isolate. With `shared`, also kept in the location's Cache API, so other isolates
 * don't call out again: the value must then survive JSON. In-flight promises are deliberately not shared: a Worker
 * request that awaits I/O started by another request can hang.
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  options: { shared?: boolean } = {},
): Promise<T> {
  const space = spaceOf(key)
  const hit = space.get(key)
  if (hit && hit.expires > Date.now()) {
    space.delete(key)
    space.set(key, hit)
    return hit.value as T
  }

  const shared = options.shared ? sharedCache() : null
  const url = SHARED_ORIGIN + encodeURIComponent(key)
  if (shared) {
    const stored = await shared.match(url).catch(() => undefined)
    const value = stored ? await stored.json<T>().catch(() => undefined) : undefined
    if (value !== undefined) {
      // The shared copy may be up to ttlMs old already, so keep it here only briefly.
      remember(key, Math.min(ttlMs, 10_000), value)
      return value
    }
  }

  const value = await load()
  remember(key, ttlMs, value)
  if (shared) {
    const response = new Response(JSON.stringify(value), {
      headers: { 'content-type': 'application/json', 'cache-control': `max-age=${Math.ceil(ttlMs / 1000)}` },
    })
    await shared.put(url, response).catch(() => undefined)
  }
  return value
}
