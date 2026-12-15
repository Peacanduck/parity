import { describe, expect, it } from 'vitest'
import { alertRoute, alertSide, dueAlerts, isAlertMet, type PriceAlert } from './alerts'

const alert = (overrides: Partial<PriceAlert> = {}): PriceAlert => ({
  id: 'a',
  assetId: 'nvidia',
  symbol: 'nvda',
  name: 'Nvidia',
  direction: 'below',
  target: 120,
  usd: 50,
  createdAt: 0,
  firedAt: null,
  ...overrides,
})

describe('price alerts', () => {
  it('meets a fall at or below the target, and a rise at or above it', () => {
    expect(isAlertMet(alert(), 120)).toBe(true)
    expect(isAlertMet(alert(), 120.01)).toBe(false)
    expect(isAlertMet(alert({ direction: 'above' }), 120)).toBe(true)
    expect(isAlertMet(alert({ direction: 'above' }), 119.99)).toBe(false)
  })
  it('never goes off without a real price', () => {
    for (const price of [null, 0, -1, Number.NaN]) expect(isAlertMet(alert(), price)).toBe(false)
  })
  it('goes off once', () => {
    const prices = new Map([['nvidia', 100]])
    expect(dueAlerts([alert(), alert({ id: 'b', firedAt: 5 })], prices).map((a) => a.id)).toEqual(['a'])
    expect(dueAlerts([alert({ assetId: 'apple' })], prices)).toEqual([])
  })
  it('opens a buy after a fall and a sale after a rise, naming only the alert', () => {
    expect(alertSide(alert())).toBe('buy')
    expect(alertSide(alert({ direction: 'above' }))).toBe('sell')
    expect(alertRoute(alert())).toBe('/trade/nvidia?alert=a&side=buy')
    expect(alertRoute(alert({ id: 'x&usd=1', direction: 'above' }))).toBe('/trade/nvidia?alert=x%26usd%3D1&side=sell')
  })
})
