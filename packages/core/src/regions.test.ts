import { describe, expect, it } from 'vitest'
import { tradeAccess } from './regions'

const at = (country: string | null, subdivision: string | null = null) => ({ country, subdivision })
const reason = (country: string | null, issuer: string, subdivision: string | null = null) => {
  const access = tradeAccess(at(country, subdivision), issuer)
  return access.allowed ? 'allowed' : access.reason
}

describe('tradeAccess', () => {
  it('blocks the US and its territories for every issuer', () => {
    for (const c of ['US', 'us', 'PR', 'GU']) expect(reason(c, 'xstocks-ecosystem')).toBe('region_blocked')
  })
  it('blocks when the country is unknown or hidden', () => {
    for (const c of [null, 'XX', 'T1']) expect(reason(c, 'xstocks-ecosystem')).toBe('unknown_region')
  })
  it('blocks any code that is not a country, such as old proxy or continent codes', () => {
    for (const c of ['A1', 'A2', 'O1', 'EU', 'AP', 'ZZ', '', 'USA']) {
      expect(reason(c, 'xstocks-ecosystem')).toBe('unknown_region')
    }
  })
  it('applies each issuer’s own list', () => {
    expect(reason('CA', 'ondo-tokenized-assets')).toBe('issuer_region_blocked')
    expect(reason('DE', 'ondo-tokenized-assets')).toBe('issuer_region_blocked')
    expect(reason('DE', 'xstocks-ecosystem')).toBe('allowed')
    expect(reason('GB', 'xstocks-ecosystem')).toBe('issuer_region_blocked')
    expect(reason('JP', 'backpack-securities-ecosystem')).toBe('issuer_region_blocked')
  })
  it('keeps issuers we have not reviewed practice-only', () => {
    expect(reason('DE', 'prestocks-ecosystem')).toBe('issuer_not_reviewed')
  })
  it('blocks occupied regions of Ukraine, and Ukraine when the region is unknown', () => {
    expect(reason('UA', 'ondo-tokenized-assets', '43')).toBe('region_blocked')
    expect(reason('UA', 'ondo-tokenized-assets')).toBe('region_blocked')
    expect(reason('UA', 'ondo-tokenized-assets', '30')).toBe('allowed')
  })
})
