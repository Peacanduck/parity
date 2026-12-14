import { isPreIpoIssuer, rawToTokens, unitsPerToken, type MintInfo, type Portfolio, type Position } from '@parity/core'
import { listAssets, onchainStats, solPrice } from './coingecko'
import type { Env } from './env'
import { PAY_TOKENS } from './jupiter'
import { allMints, findToken } from './registry'
import { decodeAddress } from './signing'
import { mintInfos, mintKey, solBalance, tokenBalances } from './solana'

let wanted: Map<string, string> | null = null

/** Every mint the portfolio shows: listed tokens and the cash tokens. Built once per isolate. */
function wantedMints(): Map<string, string> {
  wanted ??= new Map(
    [...allMints(), PAY_TOKENS.USDC.mint, PAY_TOKENS.SKR.mint].map((mint) => [mintKey(decodeAddress(mint)!), mint]),
  )
  return wanted
}

export async function portfolio(env: Env, owner: string): Promise<Portfolio> {
  const [balances, sol, solUsd, assets] = await Promise.all([
    tokenBalances(env, owner, wantedMints()),
    solBalance(env, owner),
    solPrice(env),
    listAssets(env),
  ])
  const held = [...balances].flatMap(([mint, raw]) => {
    const match = findToken(mint)
    return match ? [{ ...match, raw }] : []
  })
  const mints = held.map((h) => h.token.mint)
  // Everything else is valued from its per-share price, so only these need a pool price.
  const preIpoMints = held.filter((h) => isPreIpoIssuer(h.token.issuerId)).map((h) => h.token.mint)
  const [infos, prices] = await Promise.all([
    mints.length ? mintInfos(env, mints) : new Map<string, MintInfo | null>(),
    onchainStats(env, [...preIpoMints, PAY_TOKENS.SKR.mint]),
  ])

  const positions = new Map<string, Position>()
  for (const { asset, token, raw } of held) {
    const info = infos.get(token.mint)
    if (!info) continue
    const { decimals } = info
    const summary = assets.find((a) => a.id === asset.id)
    const price = summary?.price ?? null
    const perToken = unitsPerToken(token.issuerId, info, Date.now() / 1000)
    const tokens = rawToTokens(raw, decimals)
    const preIpo = isPreIpoIssuer(token.issuerId)
    // Pre-IPO wrappers have no verified share count, so use the token's own pool price.
    const pricePerToken = preIpo ? (prices.get(token.mint)?.priceUsd ?? null) : price === null ? null : price * perToken
    const valueUsd = pricePerToken === null ? null : pricePerToken * tokens

    const position = positions.get(asset.id) ?? {
      assetId: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      image: summary?.image ?? null,
      units: 0,
      price,
      change24hPct: summary?.change24hPct ?? null,
      valueUsd: 0,
      holdings: [],
    }
    position.holdings.push({
      mint: token.mint,
      symbol: token.symbol,
      issuerId: token.issuerId,
      issuerName: token.issuerName,
      tokens,
      tokenAmountRaw: raw.toString(),
      unitsPerToken: perToken,
      units: preIpo ? null : tokens * perToken,
      valueUsd,
    })
    position.units = preIpo || position.units === null ? null : position.units + tokens * perToken
    position.valueUsd = valueUsd === null || position.valueUsd === null ? null : position.valueUsd + valueUsd
    positions.set(asset.id, position)
  }

  const cashAmount = (token: { mint: string; decimals: number }) => rawToTokens(balances.get(token.mint) ?? 0n, token.decimals)
  const usdc = cashAmount(PAY_TOKENS.USDC)
  const skr = cashAmount(PAY_TOKENS.SKR)
  const skrUsd = prices.get(PAY_TOKENS.SKR.mint)?.priceUsd ?? null
  const list = [...positions.values()].sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
  return {
    positions: list,
    totalUsd: list.reduce((sum, p) => sum + (p.valueUsd ?? 0), 0),
    cash: [
      { symbol: 'USDC', amount: usdc, valueUsd: usdc, priceUsd: 1 },
      { symbol: 'SOL', amount: sol, valueUsd: sol * solUsd, priceUsd: solUsd },
      { symbol: 'SKR', amount: skr, valueUsd: skrUsd === null ? null : skr * skrUsd, priceUsd: skrUsd },
    ],
  }
}
