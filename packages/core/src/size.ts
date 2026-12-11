import type { Side } from './types'

export const MIN_TRADE_USD = 1
export const MAX_TRADE_USD = 10_000

/**
 * How big a trade is. Only a sale can name an exact number of shares:
 * a swap fixes what goes in, not what comes out.
 */
export type TradeSize = { usd: number } | { units: number }

export function isTradeValue(usd: number): boolean {
  return usd >= MIN_TRADE_USD && usd <= MAX_TRADE_USD
}

/** Turns what someone typed, in dollars or in shares, into a size to quote. Null when it is out of range. */
export function tradeSize(input: {
  side: Side
  unit: 'usd' | 'asset'
  value: number
  /** USD per share, to check the range and to price a purchase named in shares. */
  price: number | null
}): TradeSize | null {
  const { side, unit, value, price } = input
  if (!Number.isFinite(value) || value <= 0) return null
  if (unit === 'usd') {
    const usd = Math.round(value * 100) / 100
    return isTradeValue(usd) ? { usd } : null
  }
  if (!price || !isTradeValue(value * price)) return null
  if (side === 'sell') return { units: value }
  return { usd: Math.round(value * price * 100) / 100 }
}
