import {
  formatUnits,
  isNearReference,
  isPreIpoIssuer,
  isTradeValue,
  MAX_TRADE_USD,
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
import { assetChart, assetSummary, listAssets, onchainStats, solPrice } from './coingecko'
import { compareAsset } from './compare'
import { ApiError, badAmount, type Env } from './env'
import { execute, order, parityFee, PAY_TOKENS, quote, takerFeeLamports, type PayToken } from './jupiter'
import { allowed, slowDown, visitorKey, type Spend } from './limits'
import { portfolio } from './portfolio'
import { findAsset, findToken, issuerCount } from './registry'
import { decodeAddress, fromBase64, seal, toBase64, verifySeal, verifyWalletSignature } from './signing'
import { mintInfos, solLamports, tokenBalance } from './solana'
import { decodeTransaction, isSignedBy, messageHash, needsSignature } from './transaction'

type App = { Bindings: Env }
const app = new Hono<App>()

const PRACTICE_TTL_MS = 2 * 60_000
/** How long a built order can be sent. Jupiter refuses stale orders on its own well before this. */
const ORDER_TTL_MS = 5 * 60_000
const U64_MAX = 2n ** 64n - 1n

app.use('*', async (c, next) => {
  await next()
  c.res.headers.set('x-content-type-options', 'nosniff')
  c.res.headers.set('strict-transport-security', 'max-age=31536000')
})
app.use('/v1/*', cors())

const visitor = (c: Context<App>) => visitorKey(c.req.header('cf-connecting-ip'))

/** Every API request counts against its visitor. Trades also have a tighter limit of their own. */
app.use('/v1/*', async (c, next) => {
  if (c.req.method === 'OPTIONS') return next()
  if (c.req.method === 'POST' && !c.req.header('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'bad_request', 'Send the request as JSON.')
  }
  const key = visitor(c)
  if (!(await allowed(c.env.REQUEST_LIMITER, key))) throw slowDown()
  if (c.req.path === '/v1/execute' && !(await allowed(c.env.EXECUTE_LIMITER, key))) {
    throw new ApiError(429, 'slow_down', 'Too many trades in a short time. Wait a minute and try again.')
  }
  await next()
})

function regionOf(c: Context<App>): Region {
  const cf = c.req.raw.cf as { country?: string; regionCode?: string } | undefined
  return { country: cf?.country ?? null, subdivision: cf?.regionCode ?? null }
}

/** Charges the visitor once for each Jupiter call, so a request that fans out to six issuers counts six times. */
function quoteSpend(c: Context<App>): Spend {
  const key = visitor(c)
  return async () => {
    if (!(await allowed(c.env.QUOTE_LIMITER, key))) throw slowDown()
  }
}

function requireAsset(id: string) {
  const asset = findAsset(id)
  if (!asset) throw new ApiError(404, 'unknown_asset', "We couldn't find that asset.")
  return asset
}

function requireToken(mint: unknown) {
  if (typeof mint !== 'string') throw new ApiError(400, 'bad_request', 'mint must be a token address.')
  const match = findToken(mint)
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

/** In a JSON body an amount must be a number, and nothing is filled in for a missing one. */
function parseBodyUsd(value: unknown): number {
  if (typeof value !== 'number') throw badAmount()
  return parseUsd(value)
}

/**
 * A sale can be sized in exact shares with `units`. Everything else is sized in dollars. `body` is true for JSON
 * bodies, which must send numbers. Query strings default to $100 for a comparison.
 */
function parseSize(side: Side, usd: unknown, units: unknown, body = false): TradeSize {
  if (units === undefined) return { usd: body ? parseBodyUsd(usd) : parseUsd(usd) }
  if (side !== 'sell') throw new ApiError(400, 'bad_request', 'units only works when selling.')
  if (body && typeof units !== 'number') throw badAmount()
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
  const market = await assetSummary(c.env, asset.id)
  return c.json({
    id: asset.id,
    symbol: asset.symbol,
    name: asset.name,
    type: asset.type,
    image: market?.image ?? null,
    price: market?.price ?? null,
    change24hPct: market?.change24hPct ?? null,
    // Kept for older app versions, which read but never show them.
    high24h: null,
    low24h: null,
    volume24hUsd: market?.volume24hUsd ?? null,
    marketCapUsd: market?.marketCapUsd ?? null,
    updatedAt: null,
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
  const comparison = await compareAsset(c.env, asset, side, size, { spend: quoteSpend(c) })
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

/** USD for one whole pay token. */
async function payTokenPrice(env: Env, payWith: PayToken): Promise<number | null | undefined> {
  if (payWith === 'SOL') return solPrice(env)
  if (payWith === 'SKR') return (await onchainStats(env, [PAY_TOKENS.SKR.mint])).get(PAY_TOKENS.SKR.mint)?.priceUsd
  return 1
}

/** Builds an unsigned swap. Buy: spend `usd` worth of payWith. Sell: give `tokenAmountRaw` of the mint. */
app.post('/v1/order', async (c) => {
  const input = await readBody(c)
  const taker = parseWallet(input.taker)
  const side = parseSide(input.side)
  const { asset, token } = requireToken(input.mint)
  requireAccess(c, token.issuerId)
  const payWith = input.payWith ?? 'USDC'
  if (typeof payWith !== 'string' || !Object.hasOwn(PAY_TOKENS, payWith)) {
    throw new ApiError(400, 'bad_request', 'payWith must be USDC, SOL or SKR.')
  }
  const pay = PAY_TOKENS[payWith as PayToken]
  // Checked before anything is fetched: a missing amount must never turn into a default purchase.
  const usd = side === 'buy' ? parseBodyUsd(input.usd) : null
  const sellRaw = side === 'sell' ? input.tokenAmountRaw : null
  if (side === 'sell' && (typeof sellRaw !== 'string' || !/^[1-9]\d{0,19}$/.test(sellRaw) || BigInt(sellRaw) > U64_MAX)) {
    throw new ApiError(400, 'bad_amount', 'Enter an amount to sell.')
  }
  const spend = quoteSpend(c)

  const [info, reference, payPrice] = await Promise.all([
    mintInfos(c.env, [token.mint]).then((infos) => infos.get(token.mint)),
    assetSummary(c.env, asset.id).then((market) => market?.price ?? null),
    payTokenPrice(c.env, payWith as PayToken),
  ])
  if (!info || info.paused || info.defaultFrozen) {
    throw new ApiError(409, 'not_tradable', "This token can't be traded right now.")
  }
  if (!payPrice) {
    const other = side === 'buy' ? 'Pay with USDC instead.' : 'Receive USDC instead.'
    throw new ApiError(503, 'no_price', `We couldn't get a ${payWith} price. ${other}`)
  }
  const perToken = unitsPerToken(token.issuerId, info, Date.now() / 1000)
  // Pre-IPO wrappers have no verified share count, so there is no per-share price to check.
  const checkPrice = !isPreIpoIssuer(token.issuerId)
  if (checkPrice && !reference) {
    throw new ApiError(503, 'no_reference', "There's no market price to check this trade against right now. Try again in a moment.")
  }

  let amount: string
  if (usd !== null) {
    amount = tokensToRaw(usd / payPrice, pay.decimals)
  } else {
    amount = sellRaw as string
    if (checkPrice && rawToTokens(amount, info.decimals) * perToken * reference! > MAX_TRADE_USD * 1.05) throw badAmount()
  }

  const [inputMint, outputMint] = side === 'buy' ? [pay.mint, token.mint] : [token.mint, pay.mint]
  const spendsSol = inputMint === PAY_TOKENS.SOL.mint
  const [result, lamports, held] = await Promise.all([
    order(c.env, inputMint, outputMint, amount, taker, spend),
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
    if (await quote(c.env, inputMint, outputMint, amount, spend)) {
      throw new ApiError(
        409,
        'insufficient_sol',
        'This trade needs a little SOL for network fees and a new token account. Add about 0.01 SOL and try again.',
      )
    }
    throw new ApiError(409, 'no_route', 'No one is quoting this trade right now. Try another issuer or amount.')
  }

  const tokens = rawToTokens(side === 'buy' ? result.outAmount : result.inAmount, info.decimals)
  const units = tokens * perToken
  const payAmount = rawToTokens(side === 'buy' ? result.inAmount : result.outAmount, pay.decimals)
  // The same 5% rule the comparison uses, so a direct caller can't trade a price the app would never show.
  if (checkPrice && !isNearReference(units > 0 ? (payAmount * payPrice) / units : null, reference)) {
    throw new ApiError(
      409,
      'price_unverified',
      "This token's price is more than 5% from the market price right now. Try another issuer.",
    )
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
  // Checked the same way /v1/execute will, so nobody signs a transaction that would then be refused.
  const built = result.transaction ? decodeTransaction(result.transaction) : null
  if (!result.transaction || !built || !needsSignature(built, taker)) {
    throw new ApiError(409, 'cannot_build', result.errorMessage || 'This trade could not be prepared. Try again.')
  }

  // The token names who the order is for, what it buys and a deadline, so it can't be used by anyone else or later.
  const claims = [String(Date.now() + ORDER_TTL_MS), token.mint, taker, await messageHash(built)]
  const mac = await seal(c.env, 'order', [result.requestId, ...claims].join('\n'))
  return c.json({
    transaction: result.transaction,
    requestId: result.requestId,
    orderToken: [...claims, mac].join('.'),
    assetId: asset.id,
    side,
    payWith,
    payAmount,
    units,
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
  const unknownOrder = () => new ApiError(403, 'unknown_order', 'This order was not created by Parity.')
  const [expiresAt, mint, taker, hash, mac, ...extra] = orderToken.split('.')
  if (extra.length || !expiresAt || !mint || !taker || !hash || !mac) throw unknownOrder()
  if (!(await verifySeal(c.env, 'order', [requestId, expiresAt, mint, taker, hash].join('\n'), mac))) throw unknownOrder()
  if (Date.now() > Number(expiresAt)) {
    throw new ApiError(409, 'order_expired', 'This order expired before it was sent. Nothing was traded. Try again.')
  }
  // The region is checked again, so an order built in one country can't be sent from another.
  requireAccess(c, requireToken(mint).token.issuerId)
  // It must be signed by the wallet the order was built for. The message itself may differ from the one we built:
  // the Seeker's wallet edits transactions before signing. Sending the same one again is harmless: it lands once.
  const signed = decodeTransaction(signedTransaction)
  if (!signed || !(await isSignedBy(signed, taker))) {
    throw new ApiError(403, 'bad_signature', "Your wallet's signature doesn't match this order. Nothing was traded. Try again.")
  }
  if ((await messageHash(signed)) !== hash) {
    // Only program keys, which are public and the same for everyone, so this shows what wallets add.
    console.log('wallet changed the order', signed.programs.map(toBase64).join(' '))
  }
  return c.json(await execute(c.env, signedTransaction, requestId))
})

app.post('/v1/practice/quote', async (c) => {
  const input = await readBody(c)
  const wallet = parseWallet(input.wallet)
  const side = parseSide(input.side)
  const size = parseSize(side, input.usd, input.units, true)
  const { asset, token } = requireToken(input.mint)
  // Only the chosen token is quoted: one Jupiter call, not one per issuer.
  const comparison = await compareAsset(c.env, asset, side, size, { only: token.mint, spend: quoteSpend(c) })
  const row = comparison.rows.find((r) => r.mint === token.mint)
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
  // The name only: some fetch errors carry the URL, and the RPC URL holds a key.
  console.error('unhandled', error.name)
  if (error.name === 'TimeoutError') {
    return c.json({ error: { code: 'timeout', message: 'That took too long. Try again in a moment.' } }, 503)
  }
  return c.json({ error: { code: 'internal', message: 'Something went wrong. Try again.' } }, 500)
})

export default app
