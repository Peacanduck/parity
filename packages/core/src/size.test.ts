import { describe, expect, it } from 'vitest'
import { tradeSize } from './size'

describe('tradeSize', () => {
  it('rounds dollars to cents for both sides', () => {
    expect(tradeSize({ side: 'buy', unit: 'usd', value: 10.006, price: null })).toEqual({ usd: 10.01 })
    expect(tradeSize({ side: 'sell', unit: 'usd', value: 25, price: 100 })).toEqual({ usd: 25 })
  })
  it('keeps a sale in shares exact, and prices a purchase in shares', () => {
    expect(tradeSize({ side: 'sell', unit: 'asset', value: 0.078368, price: 127.6 })).toEqual({ units: 0.078368 })
    expect(tradeSize({ side: 'buy', unit: 'asset', value: 2, price: 127.604 })).toEqual({ usd: 255.21 })
  })
  it('refuses amounts outside $1 to $10,000, or shares without a price', () => {
    expect(tradeSize({ side: 'buy', unit: 'usd', value: 0.99, price: 1 })).toBeNull()
    expect(tradeSize({ side: 'buy', unit: 'usd', value: 10_001, price: 1 })).toBeNull()
    expect(tradeSize({ side: 'sell', unit: 'asset', value: 0.001, price: 127 })).toBeNull()
    expect(tradeSize({ side: 'sell', unit: 'asset', value: 1, price: null })).toBeNull()
    expect(tradeSize({ side: 'buy', unit: 'usd', value: Number.NaN, price: 1 })).toBeNull()
  })
})
