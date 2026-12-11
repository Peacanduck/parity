// Builds services/api/src/registry.json: every CoinGecko RWA with a token on Solana, and who issues it.
// Run: npm run registry   (reads COIN_GECKO_API from .env; about 1 call per tokenized asset)
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
process.loadEnvFile(`${root}.env`)
const key = process.env.COIN_GECKO_API?.trim()
if (!key) throw new Error('COIN_GECKO_API is missing from .env')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function cg(path, attempt = 0) {
  const response = await fetch(`https://pro-api.coingecko.com/api/v3/${path}`, { headers: { 'x-cg-pro-api-key': key } })
  if ((response.status === 429 || response.status >= 500) && attempt < 4) {
    await sleep(5000 * (attempt + 1))
    return cg(path, attempt + 1)
  }
  if (!response.ok) throw new Error(`${response.status} for ${path}`)
  return response.json()
}

const markets = []
for (let page = 1; ; page++) {
  const batch = await cg(`rwas/markets?vs_currency=usd&per_page=250&page=${page}`)
  markets.push(...batch)
  if (batch.length < 250) break
}
console.log(`${markets.length} tokenized assets`)

const assets = []
for (let i = 0; i < markets.length; i += 10) {
  const details = await Promise.all(markets.slice(i, i + 10).map((m) => cg(`rwas/${m.id}?tokens=true`)))
  for (const d of details) {
    const tokens = (d.tokens ?? [])
      .filter((t) => t.platforms?.solana)
      .map((t) => ({
        mint: t.platforms.solana,
        symbol: t.symbol,
        name: t.name,
        coinId: t.id,
        issuerId: t.issuer_details?.id ?? 'unknown',
        issuerName: t.issuer_details?.name ?? 'Unknown issuer',
      }))
    if (tokens.length) assets.push({ id: d.id, symbol: d.symbol, name: d.name, type: d.asset_type, tokens })
  }
  await sleep(1300) // stay under 500 calls per minute
}

const out = { generatedAt: new Date().toISOString(), assets }
writeFileSync(`${root}services/api/src/registry.json`, JSON.stringify(out))
const multi = assets.filter((a) => new Set(a.tokens.map((t) => t.issuerId)).size > 1).length
console.log(`${assets.length} on Solana, ${multi} with 2+ issuers, ${assets.flatMap((a) => a.tokens).length} tokens`)
