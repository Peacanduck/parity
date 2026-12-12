import { MAX_TRADE_USD, MIN_TRADE_USD } from '@parity/core'

export interface Env {
  COIN_GECKO_API: string
  QUOTE_SIGNING_SECRET: string
  /** Optional locally: without it Jupiter allows about one quote every two seconds. */
  JUPITER_API_KEY?: string
  /** Must be a provider that accepts Cloudflare Workers; api.mainnet-beta.solana.com answers 403. */
  SOLANA_RPC_URL: string
  /**
   * Parity's fee on real trades, collected through Jupiter's referral program. Both must be set, or no fee is
   * charged. The account comes from referral.jup.ag; the fee is in basis points, 50 to 255 (Jupiter's limits).
   */
  JUPITER_REFERRAL_ACCOUNT?: string
  PARITY_FEE_BPS?: string
  QUOTE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> }
}

export class ApiError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 429 | 502 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export const badAmount = () =>
  new ApiError(
    400,
    'bad_amount',
    `Enter an amount worth $${MIN_TRADE_USD} to $${MAX_TRADE_USD.toLocaleString('en-US')}.`,
  )
