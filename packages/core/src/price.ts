import type {
  Comparison,
  IssuerRow,
  IssuerStatus,
  IssuerToken,
  MintInfo,
  PoolStats,
  ScaledUiConfig,
  Side,
} from './types'

/** Beyond this distance from the reference, a price is shown as unverified and never ranked best. */
export const MAX_DEVIATION_PCT = 5

export const GRAMS_PER_TROY_OUNCE = 31.1034768

/**
 * Metal tokens not denominated in troy ounces (CoinGecko's reference unit).
 * Issuer id -> ounces per token.
 */
const OUNCES_PER_TOKEN_BY_ISSUER: Record<string, number> = {
  'vnx-commodities-ag-ecosystem': 1 / GRAMS_PER_TROY_OUNCE,
}

/**
 * Issuers of pre-IPO wrappers. Each defines its own unit of exposure, so prices
 * from two of them cannot be compared per share.
 */
const PRE_IPO_ISSUERS = new Set([
  'prestocks-ecosystem',
  'republic-tokenized-pre-ipo-assets',
  'tessera-tokenized-pre-ipo-assets',
])

export function isPreIpoIssuer(issuerId: string): boolean {
  return PRE_IPO_ISSUERS.has(issuerId)
}

/** The multiplier in force at `nowSec`. Issuers schedule splits and dividends ahead of time. */
export function effectiveMultiplier(config: ScaledUiConfig | null, nowSec: number): number {
  if (!config) return 1
  const value = nowSec >= config.newMultiplierEffectiveTimestamp ? config.newMultiplier : config.multiplier
  return Number.isFinite(value) && value > 0 ? value : 1
}

/** Real shares (or ounces) that one token stands for. */
export function unitsPerToken(issuerId: string, mint: MintInfo, nowSec: number): number {
  return effectiveMultiplier(mint.scaledUi, nowSec) * (OUNCES_PER_TOKEN_BY_ISSUER[issuerId] ?? 1)
}

export function rawToTokens(raw: string | bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals
}

export function tokensToRaw(tokens: number, decimals: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0'
  const [whole = '0', fraction = ''] = tokens.toFixed(Math.min(decimals, 12)).split('.')
  return BigInt(whole + fraction.padEnd(decimals, '0').slice(0, decimals)).toString()
}

export function truePrice(usd: number, tokens: number, units: number): number | null {
  const shares = tokens * units
  return shares > 0 && Number.isFinite(shares) ? usd / shares : null
}

export function premiumPct(price: number | null, reference: number | null): number | null {
  if (price === null || reference === null || reference <= 0) return null
  return (price / reference - 1) * 100
}

/** True when a price per share is within MAX_DEVIATION_PCT of the reference. False when either is unknown. */
export function isNearReference(price: number | null, reference: number | null): boolean {
  const premium = premiumPct(price, reference)
  return premium !== null && Math.abs(premium) <= MAX_DEVIATION_PCT
}

export interface QuoteInput {
  /** USD paid (buy) or received (sell). */
  usd: number
  /** Raw token amount received (buy) or given (sell). */
  tokenAmountRaw: string
  priceImpactPct: number | null
  router: string | null
  /** Jupiter's fee in basis points. Already taken out of the quote, so the price includes it. */
  feeBps?: number | null
}

export interface RowInput {
  token: IssuerToken
  mint: MintInfo | null
  quote: QuoteInput | null
  pool: PoolStats
}

function classify(input: RowInput, premium: number | null): IssuerStatus {
  if (input.mint?.paused) return 'paused'
  if (input.mint?.defaultFrozen) return 'approval_required'
  if (!input.mint || !input.quote) return 'no_quote'
  if (isPreIpoIssuer(input.token.issuerId)) return 'not_comparable'
  // Without a reference there is nothing to check the price against.
  if (premium === null || Math.abs(premium) > MAX_DEVIATION_PCT) return 'unverified'
  return 'tradable'
}

export function buildRow(input: RowInput, reference: number | null, nowSec: number): IssuerRow {
  const { token, mint, quote, pool } = input
  const units = mint ? unitsPerToken(token.issuerId, mint, nowSec) : null
  const tokens = mint && quote ? rawToTokens(quote.tokenAmountRaw, mint.decimals) : null
  const price = quote && tokens !== null && units !== null ? truePrice(quote.usd, tokens, units) : null
  const comparable = !isPreIpoIssuer(token.issuerId)
  const premium = comparable ? premiumPct(price, reference) : null
  return {
    ...token,
    ...pool,
    status: classify(input, premium),
    decimals: mint?.decimals ?? null,
    unitsPerToken: units,
    pricePerToken: quote && tokens ? quote.usd / tokens : null,
    truePrice: comparable ? price : null,
    premiumPct: premium,
    units: comparable && tokens !== null && units !== null ? tokens * units : null,
    tokenAmountRaw: quote?.tokenAmountRaw ?? null,
    priceImpactPct: quote?.priceImpactPct ?? null,
    feeBps: quote?.feeBps ?? null,
    router: quote?.router ?? null,
  }
}

const STATUS_ORDER: Record<IssuerStatus, number> = {
  tradable: 0,
  unverified: 1,
  not_comparable: 2,
  no_quote: 3,
  paused: 4,
  approval_required: 5,
}

export function rankRows(rows: IssuerRow[], side: Side): IssuerRow[] {
  const direction = side === 'buy' ? 1 : -1
  return [...rows].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      direction * ((a.truePrice ?? Infinity) - (b.truePrice ?? Infinity)) ||
      (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0),
  )
}

export function compare(
  assetId: string,
  inputs: RowInput[],
  options: { side: Side; usd: number; referencePrice: number | null; nowMs: number; parityFeeBps?: number },
): Comparison {
  const rows = rankRows(
    inputs.map((input) => buildRow(input, options.referencePrice, options.nowMs / 1000)),
    options.side,
  )
  return {
    assetId,
    side: options.side,
    usd: options.usd,
    referencePrice: options.referencePrice,
    bestMint: rows[0]?.status === 'tradable' ? rows[0].mint : null,
    rows,
    quotedAt: options.nowMs,
    parityFeeBps: options.parityFeeBps ?? 0,
  }
}
