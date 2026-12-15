import type { Side } from '@parity/core'

interface Draft {
  token: string
  id: string
  mint: string
  side: Side
  usd: number
}

/**
 * The amount the app itself asked a trade screen to open with. It is kept in memory and matched by a random token,
 * so a link from outside the app can't fill in an amount.
 */
let draft: Draft | null = null

/** Remembers the amount for the trade about to open, and returns the token to pass as its `draft` parameter. */
export function setTradeDraft(next: Omit<Draft, 'token'>): string {
  const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  draft = { ...next, token }
  return token
}

/** The amount for this trade, or null when the screen wasn't opened from inside the app with these details. */
export function readTradeDraft(token: string | undefined, id: string, mint: string | undefined, side: Side) {
  if (!token || !draft || draft.token !== token) return null
  return draft.id === id && draft.mint === mint && draft.side === side ? draft.usd : null
}
