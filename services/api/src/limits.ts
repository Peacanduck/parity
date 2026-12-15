import { ApiError } from './env'

export interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

/**
 * The key a visitor is counted under. An IPv6 connection usually holds a whole /64, so every address in it shares
 * one key. IPv4 addresses, including IPv4 written in IPv6 form, count on their own.
 */
export function visitorKey(ip: string | null | undefined): string {
  if (!ip) return 'local'
  if (!ip.includes(':')) return ip
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1)
  const parts = ip.split('::')
  if (parts.length > 2) return ip
  const head = parts[0] ? parts[0].split(':') : []
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (missing < 0 || (parts.length === 1 && missing !== 0)) return ip
  const groups = [...head, ...new Array<string>(missing).fill('0'), ...tail].slice(0, 4).map((g) => parseInt(g, 16))
  if (groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) return ip
  return `${groups.map((g) => g.toString(16)).join(':')}::/64`
}

/** True when the limiter lets one more call through. A missing binding (local tests) never limits. */
export async function allowed(limiter: Limiter | undefined, key: string): Promise<boolean> {
  if (!limiter) return true
  return (await limiter.limit({ key })).success
}

export const slowDown = () => new ApiError(429, 'slow_down', "You're checking prices very quickly. Wait a moment.")

/** Charged once for each call a request makes to an outside service. Cached answers cost nothing. */
export type Spend = () => Promise<void>
