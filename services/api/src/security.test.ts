import { afterEach, describe, expect, it, vi } from 'vitest'
import app from './index'
import type { Env } from './env'
import { takerFeeLamports, type JupiterOrder } from './jupiter'
import { visitorKey, type Limiter } from './limits'
import { findAsset } from './registry'
import { decodeAddress, seal, toBase64, verifyWalletSignature } from './signing'
import { base58, buildTransaction, newWallet } from './test-transaction'
import { decodeTransaction, needsSignature, parseTransaction } from './transaction'

// Tests for the fixes to the December 2026 security review. Each describe names the finding it covers.

const env: Env = { COIN_GECKO_API: 'test', SOLANA_RPC_URL: 'http://rpc', QUOTE_SIGNING_SECRET: 'x'.repeat(32) }
const WALLET = 'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS'
const nvidiaX = findAsset('nvidia')!.tokens.find((t) => t.issuerId === 'xstocks-ecosystem')!.mint
const gold = findAsset('gold')!
const MARKETS = [
  { id: 'nvidia', tokenized_market_data: { current_price: 127 } },
  { id: 'gold', tokenized_market_data: { current_price: 4000 } },
]
const UNSIGNED = buildTransaction([decodeAddress(WALLET)!]).base64

type Options = { body?: unknown; cf?: unknown; env?: Partial<Env>; headers?: Record<string, string> }
function call(path: string, options: Options = {}) {
  const request = new Request(`http://api${path}`, {
    method: options.body ? 'POST' : 'GET',
    body: options.body ? JSON.stringify(options.body) : undefined,
    headers: options.body ? { 'content-type': 'application/json', ...options.headers } : options.headers,
  })
  Object.defineProperty(request, 'cf', { value: options.cf ?? { country: 'ZA' } })
  return app.fetch(request, { ...env, ...options.env })
}
const errorCode = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code

/** A rate limiter that lets `limit` calls through per key, and records every key it was asked about. */
function limiter(limit = Infinity): Limiter & { keys: string[] } {
  const keys: string[] = []
  return {
    keys,
    limit: async ({ key }) => {
      keys.push(key)
      return { success: keys.filter((k) => k === key).length <= limit }
    },
  }
}

/**
 * Answers for Solana, CoinGecko and Jupiter. Jupiter quotes `outAmount` for whatever is asked, and /execute
 * succeeds. Records the Jupiter and CoinGecko URLs called.
 */
function stubUpstream(options: { outAmount?: string; usdc?: string; accounts?: unknown[]; transaction?: string } = {}) {
  const jupiter: string[] = []
  const coingecko: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = String(url)
      if (path === env.SOLANA_RPC_URL) {
        const { method, params } = JSON.parse(String(init?.body))
        if (method === 'getMultipleAccounts') {
          const mint = { owner: 'p', data: { parsed: { type: 'mint', info: { decimals: 8 } } } }
          return Response.json({ result: { value: params[0].map(() => mint) } })
        }
        if (method === 'getBalance') return Response.json({ result: { value: 1e9 } })
        if (params[1]?.programId) return Response.json({ result: { value: options.accounts ?? [] } })
        const info = { mint: 'm', tokenAmount: { amount: options.usdc ?? '100000000000', decimals: 6 } }
        return Response.json({ result: { value: [{ account: { data: { parsed: { info } } } }] } })
      }
      if (path.includes('coingecko')) {
        coingecko.push(path)
        if (path.includes('rwas/markets')) return Response.json(MARKETS)
        if (path.includes('simple/price')) return Response.json({ solana: { usd: 150 } })
        if (path.includes('market_chart')) return Response.json({ tokenized_prices: [[1, 2]] })
        return Response.json({ data: { attributes: {} } })
      }
      jupiter.push(path)
      if (path.endsWith('/execute')) return Response.json({ status: 'Success', signature: 'sig', code: 0 })
      return Response.json({
        inAmount: '10000000',
        outAmount: options.outAmount ?? '7833672',
        transaction: options.transaction ?? UNSIGNED,
        requestId: 'req',
        signatureFeeLamports: 5000,
        signatureFeePayer: WALLET,
      })
    }),
  )
  return { jupiter, coingecko }
}

const buy = (usd: unknown, extra: Partial<Options> = {}) =>
  call('/v1/order', { body: { taker: WALLET, mint: nvidiaX, side: 'buy', usd }, ...extra })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('F1, F2: limits count calls to outside services, not requests', () => {
  it('charges the visitor once per Jupiter quote, and nothing for a cached one', async () => {
    const { jupiter } = stubUpstream()
    const quotes = limiter()
    const settings = { env: { QUOTE_LIMITER: quotes } }
    expect((await call('/v1/assets/gold/compare?side=buy&usd=101', settings)).status).toBe(200)
    expect(jupiter).toHaveLength(gold.tokens.length)
    expect(quotes.keys).toHaveLength(gold.tokens.length)
    await call('/v1/assets/gold/compare?side=buy&usd=101', settings)
    expect(quotes.keys).toHaveLength(gold.tokens.length)
  })
  it('refuses a visitor whose quote allowance is spent', async () => {
    stubUpstream()
    const response = await call('/v1/assets/gold/compare?side=buy&usd=102', { env: { QUOTE_LIMITER: limiter(0) } })
    expect(response.status).toBe(429)
    expect(await errorCode(response)).toBe('slow_down')
  })
  it('stops calling Jupiter for quotes once the shared budget is spent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { jupiter } = stubUpstream()
    const response = await call('/v1/assets/gold/compare?side=buy&usd=103', { env: { JUPITER_BUDGET: limiter(0) } })
    expect(await errorCode(response)).toBe('quotes_busy')
    expect(jupiter).toHaveLength(0)
  })
  it('quotes only the chosen token for a practice trade', async () => {
    const { jupiter } = stubUpstream()
    const mint = gold.tokens[0]!.mint
    await call('/v1/practice/quote', { body: { wallet: WALLET, mint, side: 'buy', usd: 104 } })
    expect(jupiter).toHaveLength(1)
  })
  it('serves an asset page from the shared market list, with no call per asset', async () => {
    const { coingecko } = stubUpstream()
    const response = await call('/v1/assets/nvidia')
    expect(((await response.json()) as { price: number }).price).toBe(127)
    expect(coingecko.every((url) => url.includes('rwas/markets'))).toBe(true)
  })
  it('stops calling CoinGecko once its shared budget is spent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { coingecko } = stubUpstream()
    const response = await call('/v1/assets/tesla/chart?days=365', { env: { COINGECKO_BUDGET: limiter(0) } })
    expect(await errorCode(response)).toBe('market_data_unavailable')
    expect(coingecko).toHaveLength(0)
  })
  it('counts every request against its visitor, and the IPv6 /64 as one visitor', async () => {
    const requests = limiter(2)
    const from = (ip: string) => call('/v1/assets/nope', { env: { REQUEST_LIMITER: requests }, headers: { 'cf-connecting-ip': ip } })
    expect((await from('2001:db8:1:2::1')).status).toBe(404)
    expect((await from('2001:db8:1:2::2')).status).toBe(404)
    expect(await errorCode(await from('2001:db8:1:2:ffff::3'))).toBe('slow_down')
    expect((await from('2001:db8:1:3::1')).status).toBe(404)
  })
})

describe('F11: visitor keys', () => {
  it('cuts IPv6 to its /64 and keeps IPv4 whole', () => {
    expect(visitorKey('203.0.113.7')).toBe('203.0.113.7')
    expect(visitorKey('2001:db8:a:b:1:2:3:4')).toBe('2001:db8:a:b::/64')
    expect(visitorKey('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(visitorKey('2001:0db8:000a:000b::9')).toBe('2001:db8:a:b::/64')
    expect(visitorKey('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(visitorKey(undefined)).toBe('local')
  })
})

describe('F3: an order token covers one wallet, for a few minutes', () => {
  const GUARD = new Uint8Array(32).fill(5)

  /** Places an order for a new wallet. `signed` is what that wallet returns, as built or after editing it. */
  async function placeOrder(options: { maker?: Uint8Array } = {}) {
    const wallet = await newWallet()
    const signers = options.maker ? [options.maker, wallet.key] : [wallet.key]
    const { jupiter } = stubUpstream({ transaction: buildTransaction(signers).base64 })
    const body = { taker: wallet.address, mint: nvidiaX, side: 'buy', usd: 10 }
    const response = await call('/v1/order', { body })
    expect(response.status).toBe(200)
    const { orderToken } = (await response.json()) as { orderToken: string }
    const signed = async (programs?: Uint8Array[], signer = wallet) => {
      const signature = await signer.sign(buildTransaction(signers, { programs }).message)
      const signatures = options.maker ? [undefined, signature] : [signature]
      return buildTransaction(signers, { programs, signatures }).base64
    }
    return { orderToken, signed, jupiter, wallet }
  }
  const send = (orderToken: string, signedTransaction: string, extra: Partial<Options> = {}) =>
    call('/v1/execute', { body: { signedTransaction, requestId: 'req', orderToken }, ...extra })

  it('sends the order once its wallet has signed, and again if the app retries', async () => {
    const { orderToken, signed } = await placeOrder()
    expect((await send(orderToken, await signed())).status).toBe(200)
    expect((await send(orderToken, await signed())).status).toBe(200)
  })
  it('accepts a wallet that edits the transaction before signing, as the Seeker does', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { orderToken, signed, wallet } = await placeOrder()
    expect((await send(orderToken, await signed([new Uint8Array(32).fill(3), GUARD]))).status).toBe(200)
    expect(log).toHaveBeenCalledWith('wallet changed the order', expect.stringContaining(toBase64(GUARD)))
    expect(String(log.mock.calls)).not.toContain(wallet.address)
    expect(String(log.mock.calls)).not.toContain(toBase64(wallet.key))
  })
  it('accepts a market-maker order, where the other signature is added later', async () => {
    const { orderToken, signed } = await placeOrder({ maker: new Uint8Array(32).fill(8) })
    expect((await send(orderToken, await signed())).status).toBe(200)
  })
  it('refuses junk, an unsigned order and another wallet, before calling Jupiter', async () => {
    const { orderToken, signed, jupiter, wallet } = await placeOrder()
    const before = jupiter.length
    const stranger = await newWallet()
    const strangers = buildTransaction([stranger.key])
    const theirs = buildTransaction([stranger.key], { signatures: [await stranger.sign(strangers.message)] }).base64
    for (const payload of ['AA==', buildTransaction([wallet.key]).base64, await signed(undefined, stranger), theirs]) {
      expect(await errorCode(await send(orderToken, payload))).toBe('bad_signature')
    }
    expect(jupiter).toHaveLength(before)
  })
  it('refuses a token that was changed, or is from an older format', async () => {
    const { orderToken, signed } = await placeOrder()
    const stranger = await newWallet()
    const transaction = await signed()
    const [expiresAt, mint, taker, hash, mac] = orderToken.split('.')
    for (const token of [
      await seal(env, 'order', 'req'),
      [expiresAt, mint, mac].join('.'),
      [Number(expiresAt) + 1e9, mint, taker, hash, mac].join('.'),
      [expiresAt, gold.tokens[0]!.mint, taker, hash, mac].join('.'),
      [expiresAt, mint, stranger.address, hash, mac].join('.'),
    ]) {
      expect(await errorCode(await send(token, transaction))).toBe('unknown_order')
    }
  })
  it('refuses an expired token', async () => {
    const { orderToken, signed } = await placeOrder()
    const transaction = await signed()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000)
    expect(await errorCode(await send(orderToken, transaction))).toBe('order_expired')
  })
  it('checks the region again when the trade is sent', async () => {
    const { orderToken, signed } = await placeOrder()
    expect(await errorCode(await send(orderToken, await signed(), { cf: { country: 'US' } }))).toBe('region_blocked')
  })
  it('limits how often one visitor can send trades', async () => {
    const { orderToken, signed } = await placeOrder()
    const settings = { env: { EXECUTE_LIMITER: limiter(1) } }
    expect((await send(orderToken, await signed(), settings)).status).toBe(200)
    expect(await errorCode(await send(orderToken, await signed(), settings))).toBe('slow_down')
  })
  it("says to check the wallet when Jupiter doesn't answer", async () => {
    const { orderToken, signed } = await placeOrder()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { name: 'TimeoutError' }))),
    )
    expect(await errorCode(await send(orderToken, await signed()))).toBe('execute_unknown')
  })
  it("doesn't ask anyone to sign an order it couldn't check afterwards", async () => {
    stubUpstream({ transaction: buildTransaction([new Uint8Array(32).fill(8)]).base64 })
    expect(await errorCode(await buy(10))).toBe('cannot_build')
  })
})

describe('F3: reading transactions', () => {
  // A real unsigned $10 NVIDIA order from Jupiter for WALLET, a public address. Captured on 15 December 2026.
  const REAL =
    'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQACBQZvWSJRzEd0eCWlmtFCLqQ1c/Uo2l3uKveBKzFPmUXjO252fIeLFG9b7lexPa1VBwruHLlqIDydQr/PasBlU4oGmD+Z+9a2AhbqydMNr2IqDnmGcw51FsTQcjtJueIbDwMGRm/lIRcy/+ytunLDm+e8jOW7xfcSayxDmzpAAAAABHnVW/IxwG7udMVuzmgVB/2xst6j9I5RArHNola8E48m4ch8wdrnk+RW6jeAVZ+myLqrLY+iQF8GvlLVegK7BwMDAAUCg3QBAAMACQOCBgAAAAAAAAQcAAECChQNDgQJBAUSAAYCAQgHFAoPERMODQsQDCi7ZPrMMcSvFICWmAAAAAAAD5F6AAAAAABkAAoAAAABAAAAzAEQJwABAim/lQcqT78E33F1k+c4vMwhJygVwkcagNn59VWw1IQlATcGACitARQV4H4/NQ1ptUOh3ezsiTDHZ21ugjMCi6WBD6NPXaxxWUIDBgQABgwLCAMJBw=='

  it('reads a real Jupiter order', () => {
    const transaction = decodeTransaction(REAL)!
    expect(transaction.signers.map(base58)).toEqual([WALLET])
    expect(needsSignature(transaction, WALLET)).toBe(true)
    expect([...new Set(transaction.programs.map(base58))]).toEqual([
      'ComputeBudget111111111111111111111111111111',
      'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    ])
  })
  it('returns null for anything cut short or not a transaction', () => {
    const bytes = Uint8Array.from(atob(REAL), (c) => c.charCodeAt(0))
    for (let length = 0; length < 330; length++) expect(parseTransaction(bytes.subarray(0, length))).toBeNull()
    for (const junk of [[0], [1, 2, 3], [0xff, 0xff, 0xff, 0xff], new Array<number>(200).fill(1)]) {
      expect(parseTransaction(new Uint8Array(junk))).toBeNull()
    }
  })
})

describe('F4: portfolio', () => {
  it('refuses a wallet with thousands of token accounts', async () => {
    // 2,501 for each token program, so 5,002 in all.
    const empty = { account: { data: [toBase64(new Uint8Array(72)), 'base64'] } }
    stubUpstream({ accounts: new Array(2501).fill(empty) })
    expect(await errorCode(await call(`/v1/portfolio/${WALLET}`))).toBe('too_many_accounts')
  })
})

describe('F8: order inputs', () => {
  it.each([
    ['missing', undefined],
    ['null', null],
    ['true', true],
    ['an array', [50]],
    ['a string', '1e3'],
  ])('refuses a buy whose usd is %s, before contacting anyone', async (_, usd) => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    expect(await errorCode(await buy(usd))).toBe('bad_amount')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('refuses a mint, payWith or sale amount that is not a plain string', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const order = (body: Record<string, unknown>) =>
      call('/v1/order', { body: { taker: WALLET, mint: nvidiaX, side: 'sell', tokenAmountRaw: '1', ...body } })
    expect(await errorCode(await order({ mint: [nvidiaX] }))).toBe('bad_request')
    expect(await errorCode(await order({ payWith: ['USDC'] }))).toBe('bad_request')
    expect(await errorCode(await order({ tokenAmountRaw: ['1'] }))).toBe('bad_amount')
    expect(await errorCode(await order({ tokenAmountRaw: '99999999999999999999' }))).toBe('bad_amount')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('refuses a sale worth more than the trade limit', async () => {
    stubUpstream()
    // 100 tokens of one share each at $127 is $12,700.
    const body = { taker: WALLET, mint: nvidiaX, side: 'sell', tokenAmountRaw: '10000000000' }
    expect(await errorCode(await call('/v1/order', { body }))).toBe('bad_amount')
  })
  it('refuses a practice quote whose amount is not a number', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const response = await call('/v1/practice/quote', { body: { wallet: WALLET, mint: nvidiaX, side: 'buy', usd: '50' } })
    expect(await errorCode(response)).toBe('bad_amount')
  })
})

describe('F9: who pays network fees', () => {
  const order = (fields: Partial<JupiterOrder>): JupiterOrder => ({
    inAmount: '1',
    outAmount: '1',
    transaction: null,
    requestId: 'r',
    signatureFeeLamports: 5000,
    rentFeeLamports: 2000,
    ...fields,
  })
  it('counts a fee with no named payer as the taker’s, unless the order is gasless', () => {
    expect(takerFeeLamports(order({}), WALLET)).toBe(7000n)
    expect(takerFeeLamports(order({ signatureFeePayer: null, rentFeePayer: null }), WALLET)).toBe(7000n)
    expect(takerFeeLamports(order({ gasless: true }), WALLET)).toBe(0n)
    expect(takerFeeLamports(order({ signatureFeePayer: 'someone else', rentFeePayer: WALLET }), WALLET)).toBe(2000n)
  })
})

describe('I1: practice signatures', () => {
  it('accepts the signature alone or after the exact message, and nothing else', async () => {
    const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
    const address = base58(raw)
    const text = 'Practice buy'
    const message = new TextEncoder().encode(text)
    const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, message))
    expect(await verifyWalletSignature(address, text, signature)).toBe(true)
    expect(await verifyWalletSignature(address, text, new Uint8Array([...message, ...signature]))).toBe(true)
    expect(await verifyWalletSignature(address, text, new Uint8Array([...new Array(30).fill(1), ...signature]))).toBe(false)
    expect(await verifyWalletSignature(address, text, new Uint8Array([...message, 0, ...signature]))).toBe(false)
    expect(await verifyWalletSignature(address, text, signature.slice(1))).toBe(false)
  })
})

describe('I3, I5, F10', () => {
  it('refuses a POST that is not sent as JSON', async () => {
    const response = await call('/v1/order', { body: { side: 'buy' }, headers: { 'content-type': 'text/plain' } })
    expect(response.status).toBe(415)
  })
  it('refuses an order whose price per share is more than 5% from the market price', async () => {
    // $10 for 0.03 shares is $333 a share, against $127.
    stubUpstream({ outAmount: '3000000' })
    expect(await errorCode(await buy(11))).toBe('price_unverified')
  })
  it('marks every answer nosniff', async () => {
    const response = await call('/')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })
})
