import type { AssetSummary, PoolStats } from '@parity/core'
import { cached } from './cache'
import { ApiError, type Env } from './env'
import { allowed } from './limits'
import { findAsset, issuerCount } from './registry'

const BASE = 'https://pro-api.coingecko.com/api/v3/'

const unavailable = () =>
  new ApiError(502, 'market_data_unavailable', 'Market data is unavailable right now. Try again in a moment.')

async function get<T>(env: Env, path: string): Promise<T> {
  // One busy visitor must not use up the key's minute for everyone.
  if (!(await allowed(env.COINGECKO_BUDGET, 'coingecko'))) {
    console.error('coingecko budget spent')
    throw unavailable()
  }
  const response = await fetch(BASE + path, {
    headers: { 'x-cg-pro-api-key': env.COIN_GECKO_API.trim() },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    console.error('coingecko', response.status, path)
    throw unavailable()
  }
  return response.json<T>()
}

interface MarketData {
  current_price: number | null
  market_cap: number | null
  total_volume: number | null
  price_change_percentage_24h: number | null
}

interface RwaMarket {
  id: string
  symbol: string
  name: string
  asset_type: AssetSummary['type']
  image: string | null
  tokenized_market_data: MarketData | null
}

/** Every tokenized stock, ETF and commodity that has a token on Solana. */
export function listAssets(env: Env): Promise<AssetSummary[]> {
  return cached('assets', 60_000, async () => {
    const out: AssetSummary[] = []
    for (let page = 1; page <= 10; page++) {
      const batch = await get<RwaMarket[]>(env, `rwas/markets?vs_currency=usd&per_page=250&page=${page}`)
      for (const m of batch) {
        const asset = findAsset(m.id)
        if (!asset) continue
        out.push({
          id: m.id,
          symbol: m.symbol,
          name: m.name,
          type: m.asset_type,
          image: m.image,
          price: m.tokenized_market_data?.current_price ?? null,
          change24hPct: m.tokenized_market_data?.price_change_percentage_24h ?? null,
          volume24hUsd: m.tokenized_market_data?.total_volume ?? null,
          marketCapUsd: m.tokenized_market_data?.market_cap ?? null,
          solanaIssuers: issuerCount(asset),
        })
      }
      if (batch.length < 250) break
    }
    return out
  }, { shared: true })
}

/**
 * One asset's market data, taken from the list every screen already loads. Asking CoinGecko per asset would let
 * anyone spend a call for each of hundreds of ids.
 */
export async function assetSummary(env: Env, id: string): Promise<AssetSummary | null> {
  return (await listAssets(env)).find((a) => a.id === id) ?? null
}

const MAX_POINTS = 150

export function assetChart(env: Env, id: string, days: number): Promise<[number, number][]> {
  return cached(`chart:${id}:${days}`, 120_000, async () => {
    const r = await get<{ tokenized_prices?: [number, number | null][] }>(
      env,
      `rwas/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
    )
    const points = (r.tokenized_prices ?? []).filter((p): p is [number, number] => p[1] !== null)
    if (points.length <= MAX_POINTS) return points
    const step = (points.length - 1) / (MAX_POINTS - 1)
    return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]!)
  }, { shared: true })
}

export interface OnchainStats extends PoolStats {
  priceUsd: number | null
}

/** GeckoTerminal pool data for up to 50 Solana tokens. */
export function onchainStats(env: Env, mints: string[]): Promise<Map<string, OnchainStats>> {
  const key = [...mints].sort().join(',')
  return cached(`pools:${key}`, 60_000, async () => {
    const r = await get<{ data: { attributes: Record<string, Record<string, string | null> | undefined> } }>(
      env,
      `onchain/simple/networks/solana/token_price/${key}?include_24hr_vol=true&include_total_reserve_in_usd=true`,
    )
    const { token_prices, h24_volume_usd, total_reserve_in_usd } = r.data.attributes
    const num = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v))
    return new Map(
      mints.map((mint) => [
        mint,
        {
          priceUsd: num(token_prices?.[mint]),
          volume24hUsd: num(h24_volume_usd?.[mint]),
          liquidityUsd: num(total_reserve_in_usd?.[mint]),
        },
      ]),
    )
  })
}

export function solPrice(env: Env): Promise<number> {
  return cached('sol', 30_000, async () => {
    const r = await get<{ solana: { usd: number } }>(env, 'simple/price?ids=solana&vs_currencies=usd')
    return r.solana.usd
  }, { shared: true })
}
