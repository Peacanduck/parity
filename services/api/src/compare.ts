import {
  compare,
  isTradeValue,
  tokensToRaw,
  unitsPerToken,
  type Comparison,
  type RowInput,
  type Side,
  type TradeSize,
} from '@parity/core'
import { assetSummary, onchainStats } from './coingecko'
import { badAmount, type Env } from './env'
import type { Spend } from './limits'
import { parityFee, PAY_TOKENS, quote } from './jupiter'
import type { RegistryAsset } from './registry'
import { mintInfos } from './solana'

const USDC = PAY_TOKENS.USDC

export interface CompareOptions {
  /** Quote only this token. The others still get rows, without a quote. */
  only?: string
  /** Charged for each quote that really calls Jupiter. */
  spend?: Spend
}

/** A size in `units` sells exactly that many shares. Purchases are always sized in dollars. */
export async function compareAsset(
  env: Env,
  asset: RegistryAsset,
  side: Side,
  size: TradeSize,
  options: CompareOptions = {},
): Promise<Comparison> {
  const mints = asset.tokens.map((t) => t.mint)
  const [market, infos, pools] = await Promise.all([
    assetSummary(env, asset.id),
    mintInfos(env, mints),
    onchainStats(env, mints),
  ])
  const referencePrice = market?.price ?? null
  const now = Date.now()
  const exactUnits = 'units' in size ? size.units : null
  const usd = 'usd' in size ? size.usd : size.units * (referencePrice ?? 0)
  if (!isTradeValue(usd)) throw badAmount()

  const inputs = await Promise.all(
    asset.tokens.map(async (token): Promise<RowInput> => {
      const mint = infos.get(token.mint) ?? null
      const stats = pools.get(token.mint)
      const base = {
        token,
        mint,
        pool: { liquidityUsd: stats?.liquidityUsd ?? null, volume24hUsd: stats?.volume24hUsd ?? null },
      }
      // Don't spend shared Jupiter quota on tokens nobody can trade.
      if (!mint || mint.paused || mint.defaultFrozen) return { ...base, quote: null }
      if (options.only && token.mint !== options.only) return { ...base, quote: null }

      if (side === 'buy') {
        const q = await quote(env, USDC.mint, token.mint, tokensToRaw(usd, USDC.decimals), options.spend)
        return {
          ...base,
          quote: q && {
            usd,
            tokenAmountRaw: q.outAmount,
            priceImpactPct: q.priceImpact ?? null,
            router: q.router ?? null,
            feeBps: q.feeBps ?? null,
          },
        }
      }

      // Selling: size the trade in shares, then see how much USDC it really returns.
      if (!referencePrice) return { ...base, quote: null }
      const tokens = (exactUnits ?? usd / referencePrice) / unitsPerToken(token.issuerId, mint, now / 1000)
      const raw = tokensToRaw(tokens, mint.decimals)
      const q = raw === '0' ? null : await quote(env, token.mint, USDC.mint, raw, options.spend)
      return {
        ...base,
        quote: q && {
          usd: Number(q.outAmount) / 10 ** USDC.decimals,
          tokenAmountRaw: raw,
          priceImpactPct: q.priceImpact ?? null,
          router: q.router ?? null,
          feeBps: q.feeBps ?? null,
        },
      }
    }),
  )
  const parityFeeBps = parityFee(env)?.bps ?? 0
  return compare(asset.id, inputs, { side, usd, referencePrice, nowMs: now, parityFeeBps })
}
