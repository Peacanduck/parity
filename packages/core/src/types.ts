export type AssetType = 'stock' | 'etf' | 'commodity'
export type Side = 'buy' | 'sell'

/** Why an issuer's token can or cannot be ranked against the others. */
export type IssuerStatus =
  /** Executable quote, price close to reference. Eligible to be "lowest price per share". */
  | 'tradable'
  /** Quote exists but is too far from the reference to trust. Never ranked best. */
  | 'unverified'
  /** Token does not represent a verified number of shares (pre-IPO wrappers). Never ranked. */
  | 'not_comparable'
  /** New token accounts start frozen; the issuer must approve the holder first. */
  | 'approval_required'
  /** The issuer has paused transfers of this mint. */
  | 'paused'
  /** No route at this size right now. */
  | 'no_quote'

export interface ScaledUiConfig {
  multiplier: number
  newMultiplier: number
  /** Unix seconds at which newMultiplier replaces multiplier. */
  newMultiplierEffectiveTimestamp: number
}

export interface MintInfo {
  mint: string
  decimals: number
  tokenProgram: string
  scaledUi: ScaledUiConfig | null
  paused: boolean
  defaultFrozen: boolean
}

export interface IssuerToken {
  mint: string
  symbol: string
  name: string
  issuerId: string
  issuerName: string
  coinId: string
}

export interface PoolStats {
  liquidityUsd: number | null
  volume24hUsd: number | null
}

export interface IssuerRow extends IssuerToken, PoolStats {
  status: IssuerStatus
  decimals: number | null
  /** Shares (or troy ounces) represented by one token. */
  unitsPerToken: number | null
  /** USD for one token at this size. */
  pricePerToken: number | null
  /** USD for one real share / ounce at this size. The number the product is about. */
  truePrice: number | null
  premiumPct: number | null
  /** Shares received (buy) or sold (sell) for the requested size. */
  units: number | null
  /** Raw token amount for the requested size. */
  tokenAmountRaw: string | null
  priceImpactPct: number | null
  /** Jupiter's fee in basis points, already included in truePrice. */
  feeBps: number | null
  router: string | null
}

export interface Comparison {
  assetId: string
  side: Side
  usd: number
  referencePrice: number | null
  /** Mint of the best tradable row: lowest true price to buy, highest to sell. */
  bestMint: string | null
  rows: IssuerRow[]
  quotedAt: number
  /** Parity's own fee in basis points, already included in every row's truePrice. 0 when switched off. */
  parityFeeBps: number
}

export interface AssetSummary {
  id: string
  symbol: string
  name: string
  type: AssetType
  image: string | null
  price: number | null
  change24hPct: number | null
  volume24hUsd: number | null
  marketCapUsd: number | null
  /** Distinct issuers with a token on Solana. */
  solanaIssuers: number
}

export interface Holding {
  mint: string
  symbol: string
  issuerId: string
  issuerName: string
  tokens: number
  tokenAmountRaw: string
  unitsPerToken: number
  /** Null for pre-IPO wrappers, whose share count is not verified. */
  units: number | null
  valueUsd: number | null
}

export interface Position {
  assetId: string
  symbol: string
  name: string
  image: string | null
  units: number | null
  price: number | null
  change24hPct: number | null
  valueUsd: number | null
  holdings: Holding[]
}

export interface Portfolio {
  positions: Position[]
  totalUsd: number
  cash: { symbol: string; amount: number; valueUsd: number | null; priceUsd: number | null }[]
}
