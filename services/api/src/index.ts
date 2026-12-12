import {
  formatUnits,
  isTradeValue,
  practiceReceiptText,
  rawToTokens,
  tokensToRaw,
  tradeAccess,
  TRADE_ACCESS_MESSAGE,
  unitsPerToken,
  type PracticeQuote,
  type Region,
  type Side,
  type TradeSize,
} from '@parity/core'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { assetChart, assetMarket, listAssets, onchainStats, solPrice } from './coingecko'
import { compareAsset } from './compare'
import { ApiError, badAmount, type Env } from './env'
import { execute, order, parityFee, PAY_TOKENS, quote, takerFeeLamports, type PayToken } from './jupiter'
import { portfolio } from './portfolio'
import { findAsset, findToken, issuerCount } from './registry'
import { decodeAddress, fromBase64, seal, verifySeal, verifyWalletSignature } from './signing'
import { mintInfos, solLamports, tokenBalance } from './solana'

type App = { Bindings: Env }
const app = new Hono<App>()
app.use('/v1/*', cors())

const PRACTICE_TTL_MS = 2 * 60_000

function regionOf(c: Context<App>): Region {
  const cf = c.req.raw.cf as { country?: string; regionCode?: string } | undefined
  return { country: cf?.country ?? null, subdivision: cf?.regionCode ?? null }
}

async function limitQuotes(c: Context<App>) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local'
  const result = await c.env.QUOTE_LIMITER?.limit({ key: ip })
  if (result && !result.success) {
    throw new ApiError(429, 'slow_down', "You're checking prices very quickly. Wait a moment.")
  }
}

function requireAsset(id: string) {
  const asset = findAsset(id)
  if (!asset) throw new ApiError(404, 'unknown_asset', "We couldn't find that asset.")
  return asset
}

function requireToken(mint: unknown) {
  const match = findToken(String(mint))
  if (!match) throw new ApiError(404, 'unknown_token', "Parity doesn't list that token.")
  return match
}

function parseSide(value: unknown): Side {
  if (value === undefined || value === 'buy') return 'buy'
  if (value === 'sell') return 'sell'
  throw new ApiError(400, 'bad_request', 'side must be buy or sell.')
}

function parseUsd(value: unknown): number {
  const usd = Math.round(Number(value ?? 100) * 100) / 100
  if (!isTradeValue(usd)) throw badAmount()
  return usd
}

/** A sale can be sized in exact shares with `units`. Everything else is sized in dollars. */
function parseSize(side: Side, usd: unknown, units: unknown): TradeSize {
  if (units === undefined) return { usd: parseUsd(usd) }
  if (side !== 'sell') throw new ApiError(400, 'bad_request', 'units only works when selling.')
  const value = Number(units)
  if (!Number.isFinite(value) || value <= 0) throw badAmount()
  return { units: value }
}

function parseWallet(value: unknown): string {
  if (!decodeAddress(value)) throw new ApiError(400, 'bad_wallet', 'That is not a valid Solana address.')
  return value as string
}

async function readBody(c: Context<App>): Promise<Record<string, unknown>> {
  const parsed = await c.req.json().catch(() => null)
  if (!parsed || typeof parsed !== 'object') throw new ApiError(400, 'bad_request', 'Expected a JSON body.')
  return parsed as Record<string, unknown>
}

function requireAccess(c: Context<App>, issuerId: string) {
  const access = tradeAccess(regionOf(c), issuerId)
  if (!access.allowed) throw new ApiError(403, access.reason, TRADE_ACCESS_MESSAGE[access.reason])
}

app.get('/', (c) => c.json({ name: 'Parity API', ok: true }))

/**
 * Lets wallets confirm that a request really comes from the Parity app. Holds the public fingerprint of the
 * release key only: the debug key ships with React Native, so anyone could sign an app with it.
 */
const ANDROID_APP = {
  namespace: 'android_app',
  package_name: 'app.parity.mobile',
  sha256_cert_fingerprints: [
    'A5:6E:9F:42:9B:E3:D7:AD:61:1B:21:6E:02:52:28:67:ED:C8:70:17:C8:BC:C1:7F:19:A1:A7:54:8F:72:C6:25',
  ],
}
app.get('/.well-known/assetlinks.json', (c) =>
  c.json([{ relation: ['delegate_permission/common.handle_all_urls'], target: ANDROID_APP }]),
)

app.get('/v1/assets', async (c) => c.json({ assets: await listAssets(c.env) }))

app.get('/v1/assets/:id', async (c) => {
  const asset = requireAsset(c.req.param('id'))
  const { image, data } = await assetMarket(c.env, asset.id)
  return c.json({
    id: asset.id,
    symbol: asset.symbol,
    name: asset.name,
    type: asset.type,
    image,
    price: data?.current_price ?? null,
    change24hPct: data?.price_change_percentage_24h ?? null,
    high24h: data?.high_24h ?? null,
    low24h: data?.low_24h ?? null,
    volume24hUsd: data?.total_volume ?? null,
    marketCapUsd: data?.market_cap ?? null,
    updatedAt: data?.last_updated ?? null,
    solanaIssuers: issuerCount(asset),
    tokens: asset.tokens,
  })
})

app.get('/v1/assets/:id/chart', async (c) => {
  const asset = requireAsset(c.req.param('id'))
  const days = Number(c.req.query('days') ?? 7)
  if (![1, 7, 30, 365].includes(days)) throw new ApiError(400, 'bad_request', 'days must be 1, 7, 30 or 365.')
  return c.json({ points: await assetChart(c.env, asset.id, days) })
})

app.get('/v1/assets/:id/compare', async (c) => {
  const asset = requireAsset(c.req.param('id'))
  const side = parseSide(c.req.query('side'))
  const size = parseSize(side, c.req.query('usd'), c.req.query('units'))
  await limitQuotes(c)
  const comparison = await compareAsset(c.env, asset, side, size)
  const region = regionOf(c)
  return c.json({
    ...comparison,
    access: Object.fromEntries(
      asset.tokens.map((t) => {
        const access = tradeAccess(region, t.issuerId)
        return [t.mint, access.allowed ? access : { ...access, message: TRADE_ACCESS_MESSAGE[access.reason] }]
      }),
    ),
  })
})

app.get('/v1/portfolio/:wallet', async (c) => c.json(await portfolio(c.env, parseWallet(c.req.param('wallet')))))

/** Builds an unsigned swap. Buy: spend `usd` worth of payWith. Sell: give `tokenAmountRaw` of the mint. */
app.post('/v1/order', async (c) => {
  const input = await readBody(c)
  const taker = parseWallet(input.taker)
  const side = parseSide(input.side)
  const { asset, token } = requireToken(input.mint)
  requireAccess(c, token.issuerId)
  const payWith = String(input.payWith ?? 'USDC') as PayToken
  if (!Object.hasOwn(PAY_TOKENS, payWith)) throw new ApiError(400, 'bad_request', 'payWith must be USDC, SOL or SKR.')
  await limitQuotes(c)

  const pay = PAY_TOKENS[payWith]
  const info = (await mintInfos(c.env, [token.mint])).get(token.mint)
  if (!info || info.paused || info.defaultFrozen) {
    throw new ApiError(409, 'not_tradable', "This token can't be traded right now.")
  }

  let amount: string
  if (side === 'buy') {
    const usd = parseUsd(input.usd)
    let price: number | null | undefined = 1
    if (payWith === 'SOL') price = await solPrice(c.env)
    if (payWith === 'SKR') price = (await onchainStats(c.env, [pay.mint])).get(pay.mint)?.priceUsd
    if (!price) throw new ApiError(503, 'no_price', `We couldn't get a ${payWith} price. Pay with USDC instead.`)
    amount = tokensToRaw(usd / price, pay.decimals)
  } else {
    amount = String(input.tokenAmountRaw)
    if (!/^[1-9]\d{0,19}$/.test(amount)) throw new ApiError(400, 'bad_amount', 'Enter an amount to sell.')
  }

  const [inputMint, outputMint] = side === 'buy' ? [pay.mint, token.mint] : [token.mint, pay.mint]
  const spendsSol = inputMint === PAY_TOKENS.SOL.mint
  const [result, lamports, held] = await Promise.all([
    order(c.env, inputMint, outputMint, amount, taker),
    solLamports(c.env, taker),
    spendsSol ? null : tokenBalance(c.env, taker, inputMint),
  ])
  const spendSymbol = side === 'buy' ? payWith : token.symbol.toUpperCase()
  const has = held ?? lamports
  const notEnough = (needs: bigint) => {
    // Rounded up, so a tiny gap never reads as zero. Left out for sales: token counts can differ from share counts.
    const short = Math.ceil(rawToTokens(needs - has, pay.decimals) * 1e6) / 1e6
    const detail =
      side === 'buy' ? ` This trade needs ${formatUnits(short)} ${spendSymbol} more than this wallet has.` : ''
    return new ApiError(409, 'insufficient_funds', `Not enough ${spendSymbol}.${detail}`)
  }

  if (!result) {
    // Jupiter gives the same "no quotes" answer when the wallet can't pay, so find out which it is.
    if (has < BigInt(amount)) throw notEnough(BigInt(amount))
    if (await quote(c.env, inputMint, outputMint, amount)) {
      throw new ApiError(
        409,
        'insufficient_sol',
        'This trade needs a little SOL for network fees and a new token account. Add about 0.01 SOL and try again.',
      )
    }
    throw new ApiError(409, 'no_route', 'No one is quoting this trade right now. Try another issuer or amount.')
  }

  // Jupiter builds market-maker orders even for empty wallets, so check before anyone is asked to sign.
  const fees = takerFeeLamports(result, taker)
  const needs = BigInt(amount) + (spendsSol ? fees : 0n)
  if (has < needs) throw notEnough(needs)
  if (!spendsSol && lamports < fees) {
    throw new ApiError(
      409,
      'insufficient_sol',
      `This trade needs about ${formatUnits(rawToTokens(fees, 9))} SOL for network fees. Add a little SOL and try again.`,
    )
  }
  if (!result.transaction) {
    throw new ApiError(409, 'cannot_build', result.errorMessage || 'This trade could not be prepared. Try again.')
  }

  const tokens = rawToTokens(side === 'buy' ? result.outAmount : result.inAmount, info.decimals)
  return c.json({
    transaction: result.transaction,
    requestId: result.requestId,
    orderToken: await seal(c.env, 'order', result.requestId),
    assetId: asset.id,
    side,
    payWith,
    payAmount: rawToTokens(side === 'buy' ? result.inAmount : result.outAmount, pay.decimals),
    units: tokens * unitsPerToken(token.issuerId, info, Date.now() / 1000),
    feeBps: result.feeBps ?? null,
    parityFeeBps: parityFee(c.env)?.bps ?? 0,
    networkFeeSol: rawToTokens(fees, 9),
    priceImpactPct: result.priceImpact ?? null,
    gasless: result.gasless ?? false,
  })
})

app.post('/v1/execute', async (c) => {
  const { signedTransaction, requestId, orderToken } = await readBody(c)
  if (typeof signedTransaction !== 'string' || typeof requestId !== 'string' || typeof orderToken !== 'string') {
    throw new ApiError(400, 'bad_request', 'Missing signed transaction.')
  }
  // Only orders that already passed the region and token checks in /v1/order can be executed.
  if (!(await verifySeal(c.env, 'order', requestId, orderToken))) {
    throw new ApiError(403, 'unknown_order', 'This order was not created by Parity.')
  }
  return c.json(await execute(c.env, signedTransaction, requestId))
})

app.post('/v1/practice/quote', async (c) => {
  const input = await readBody(c)
  const wallet = parseWallet(input.wallet)
  const side = parseSide(input.side)
  const size = parseSize(side, input.usd, input.units)
  const { asset, token } = requireToken(input.mint)
  await limitQuotes(c)
  const row = (await compareAsset(c.env, asset, side, size)).rows.find((r) => r.mint === token.mint)
  if (!row || row.truePrice === null || row.units === null) {
    throw new ApiError(409, 'no_route', 'There is no live price for this token right now.')
  }
  const now = Date.now()
  const quote: PracticeQuote = {
    nonce: crypto.randomUUID(),
    wallet,
    assetId: asset.id,
    symbol: asset.symbol,
    mint: row.mint,
    issuerName: row.issuerName,
    side,
    usd: row.truePrice * row.units,
    units: row.units,
    truePrice: row.truePrice,
    issuedAt: now,
    expiresAt: now + PRACTICE_TTL_MS,
  }
  return c.json({
    quote,
    message: practiceReceiptText(quote),
    token: await seal(c.env, 'practice', JSON.stringify(quote)),
  })
})

app.post('/v1/practice/confirm', async (c) => {
  const input = await readBody(c)
  const quote = input.quote as PracticeQuote | undefined
  if (!quote || typeof input.token !== 'string' || typeof input.signature !== 'string') {
    throw new ApiError(400, 'bad_request', 'Missing practice receipt.')
  }
  if (!(await verifySeal(c.env, 'practice', JSON.stringify(quote), input.token))) {
    throw new ApiError(400, 'bad_quote', 'This quote was changed or was not issued by Parity.')
  }
  if (Date.now() > quote.expiresAt) {
    throw new ApiError(409, 'quote_expired', 'That price expired. Get a fresh one and try again.')
  }
  if (!(await verifyWalletSignature(quote.wallet, practiceReceiptText(quote), fromBase64(input.signature)))) {
    throw new ApiError(400, 'bad_signature', "The wallet's signature doesn't match this trade.")
  }
  return c.json({ status: 'filled', quote, confirmedAt: Date.now() })
})

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404))
app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status)
  }
  console.error('unhandled', error.name, error.message)
  if (error.name === 'TimeoutError') {
    return c.json({ error: { code: 'timeout', message: 'That took too long. Try again in a moment.' } }, 503)
  }
  return c.json({ error: { code: 'internal', message: 'Something went wrong. Try again.' } }, 500)
})

export default app
