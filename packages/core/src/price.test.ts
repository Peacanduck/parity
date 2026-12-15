import { describe, expect, it } from 'vitest'
import {
  isNearReference,
  buildRow,
  compare,
  effectiveMultiplier,
  GRAMS_PER_TROY_OUNCE,
  tokensToRaw,
  unitsPerToken,
  type RowInput,
} from './price'
import type { MintInfo, ScaledUiConfig } from './types'

const NOW = Date.UTC(2026, 11, 11, 10, 30)
const NOW_SEC = NOW / 1000
const noPool = { liquidityUsd: null, volume24hUsd: null }

function mint(decimals: number, scaledUi: ScaledUiConfig | null, extra: Partial<MintInfo> = {}): MintInfo {
  return { mint: 'm', decimals, tokenProgram: 't', scaledUi, paused: false, defaultFrozen: false, ...extra }
}
function row(issuerId: string, info: MintInfo | null, raw: string | null, usd = 100): RowInput {
  return {
    token: { mint: issuerId, symbol: 's', name: 'n', issuerId, issuerName: issuerId, coinId: issuerId },
    mint: info,
    quote: raw === null ? null : { usd, tokenAmountRaw: raw, priceImpactPct: null, router: 'metis' },
    pool: noPool,
  }
}
const split = (multiplier: number, newMultiplier: number, at: number): ScaledUiConfig => ({
  multiplier,
  newMultiplier,
  newMultiplierEffectiveTimestamp: at,
})

// Multipliers and per-token quotes observed on mainnet on 11 Dec 2026, after SanDisk's 8-for-1 split.
const sandisk = [
  row('xstocks-ecosystem', mint(8, split(1, 8, 1795167000)), tokensToRaw(100 / 694.12, 8)),
  row('ondo-tokenized-assets', mint(9, split(8, 8, 1795136645)), tokensToRaw(100 / 693.43, 9)),
  row(
    'backpack-securities-ecosystem',
    mint(6, split(8.000000625694593, 8.000000625694593, 0)),
    tokensToRaw(100 / 693.39, 6),
  ),
]

describe('shares per token', () => {
  it('uses the old multiplier before a split takes effect and the new one after', () => {
    const config = split(1, 8, NOW_SEC + 60)
    expect(effectiveMultiplier(config, NOW_SEC)).toBe(1)
    expect(effectiveMultiplier(config, NOW_SEC + 60)).toBe(8)
  })
  it('treats a mint with no scaling, or a nonsense value, as one share', () => {
    expect(effectiveMultiplier(null, NOW_SEC)).toBe(1)
    expect(effectiveMultiplier(split(0, 0, 0), NOW_SEC)).toBe(1)
  })
  it('converts gram-denominated gold to ounces', () => {
    const units = unitsPerToken('vnx-commodities-ag-ecosystem', mint(9, null), NOW_SEC)
    expect(units).toBeCloseTo(1 / GRAMS_PER_TROY_OUNCE, 10)
    // $120.57 per gram is about $3,750 per ounce
    expect(120.57 / units).toBeCloseTo(3750.1, 0)
  })
})

describe('compare', () => {
  const options = { side: 'buy' as const, usd: 100, referencePrice: 86.77, nowMs: NOW }

  it('shows all three SanDisk tokens at about the same price per share', () => {
    const result = compare('sandisk', sandisk, options)
    for (const r of result.rows) {
      expect(r.status).toBe('tradable')
      expect(r.pricePerToken).toBeGreaterThan(690)
      expect(r.truePrice).toBeGreaterThan(86.6)
      expect(r.truePrice).toBeLessThan(86.8)
    }
    expect(result.bestMint).toBe('backpack-securities-ecosystem')
  })
  it('picks the highest price per share when selling', () => {
    expect(compare('sandisk', sandisk, { ...options, side: 'sell' }).bestMint).toBe('xstocks-ecosystem')
  })
  it('never ranks a price more than 5% from reference as best, however cheap', () => {
    const cheap = row('mystery', mint(6, null), tokensToRaw(100 / 50, 6))
    const result = compare('sandisk', [cheap, ...sandisk], options)
    expect(result.rows.find((r) => r.issuerId === 'mystery')?.status).toBe('unverified')
    expect(result.bestMint).toBe('backpack-securities-ecosystem')
  })
  it('ranks nothing best when there is no reference price', () => {
    expect(compare('x', sandisk, { ...options, referencePrice: null }).bestMint).toBeNull()
  })
  it('flags frozen, paused and unquotable tokens', () => {
    const raw = tokensToRaw(1, 6)
    expect(buildRow(row('a', mint(6, null, { defaultFrozen: true }), raw), 100, NOW_SEC).status).toBe(
      'approval_required',
    )
    expect(buildRow(row('a', mint(6, null, { paused: true }), raw), 100, NOW_SEC).status).toBe('paused')
    expect(buildRow(row('a', mint(6, null), null), 100, NOW_SEC).status).toBe('no_quote')
    expect(buildRow(row('a', null, raw), 100, NOW_SEC).status).toBe('no_quote')
  })
  it('does not put a per-share price on pre-IPO wrappers', () => {
    const r = buildRow(row('prestocks-ecosystem', mint(6, null), tokensToRaw(100 / 1394, 6)), 870, NOW_SEC)
    expect(r.status).toBe('not_comparable')
    expect(r.truePrice).toBeNull()
    expect(r.pricePerToken).toBeCloseTo(1394, 0)
  })
})

describe('isNearReference', () => {
  it('allows prices up to 5% either side, and nothing without a reference', () => {
    expect(isNearReference(104.99, 100)).toBe(true)
    expect(isNearReference(95.01, 100)).toBe(true)
    expect(isNearReference(105.01, 100)).toBe(false)
    expect(isNearReference(94.99, 100)).toBe(false)
    expect(isNearReference(100, null)).toBe(false)
    expect(isNearReference(null, 100)).toBe(false)
  })
})

describe('tokensToRaw', () => {
  it('keeps precision and never returns a negative or fractional amount', () => {
    expect(tokensToRaw(1.5, 6)).toBe('1500000')
    expect(tokensToRaw(0.00000001, 8)).toBe('1')
    expect(tokensToRaw(1, 18)).toBe('1000000000000000000')
    expect(tokensToRaw(-1, 6)).toBe('0')
    expect(tokensToRaw(NaN, 6)).toBe('0')
  })
})
