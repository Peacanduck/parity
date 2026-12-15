import type { Side } from './types'

/** "Tell me when Nvidia falls to $120", checked against the CoinGecko tokenized market price. */
export interface PriceAlert {
  id: string
  assetId: string
  symbol: string
  name: string
  direction: 'below' | 'above'
  /** USD per share or ounce. */
  target: number
  /** Dollars to fill in on the trade screen when the alert opens it. */
  usd: number
  createdAt: number
  /** When it went off. An alert goes off once, then waits to be set again. */
  firedAt: number | null
}

/** Genesis Token holders get more alerts. */
export const ALERT_SLOTS = { standard: 3, seeker: 10 } as const

/** A fall is a chance to buy, a rise a chance to sell. */
export function alertSide(alert: Pick<PriceAlert, 'direction'>): Side {
  return alert.direction === 'below' ? 'buy' : 'sell'
}

export function isAlertMet(alert: Pick<PriceAlert, 'direction' | 'target'>, price: number | null): boolean {
  if (price === null || !Number.isFinite(price) || price <= 0) return false
  return alert.direction === 'below' ? price <= alert.target : price >= alert.target
}

/** Alerts that should go off now: not gone off before, and their price is met. */
export function dueAlerts(alerts: PriceAlert[], prices: Map<string, number | null>): PriceAlert[] {
  return alerts.filter((alert) => alert.firedAt === null && isAlertMet(alert, prices.get(alert.assetId) ?? null))
}

/**
 * The in-app route an alert opens: a trade at whichever issuer is best when it opens. It names the alert only. The
 * trade screen reads the amount and target from the alert saved on the phone, so a link from outside the app can't
 * put numbers in Parity's mouth.
 */
export function alertRoute(alert: Pick<PriceAlert, 'id' | 'assetId' | 'direction'>): string {
  // Built by hand: React Native's URLSearchParams is incomplete.
  return `/trade/${encodeURIComponent(alert.assetId)}?alert=${encodeURIComponent(alert.id)}&side=${alertSide(alert)}`
}
