import { afterEach, describe, expect, it, vi } from 'vitest'
import app from './index'
import type { Env } from './env'
import { takerFeeLamports, type JupiterOrder } from './jupiter'
import { visitorKey, type Limiter } from './limits'
import { findAsset } from './registry'
import { seal, toBase64, verifyWalletSignature } from './signing'
import { messageBytes } from './transaction'

// Tests for the fixes to the December 2026 security review. Each describe names the finding it covers.

const env: Env = { COIN_GECKO_API: 'test', SOLANA_RPC_URL: 'http://rpc', QUOTE_SIGNING_SECRET: 'x'.repeat(32) }
const WALLET = 'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS'
const nvidiaX = findAsset('nvidia')!.tokens.find((t) => t.issuerId === 'xstocks-ecosystem')!.mint
const gold = findAsset('gold')!
const MARKETS = [
  { id: 'nvidia', tokenized_market_data: { current_price: 127 } },
  { id: 'gold', tokenized_market_data: { current_price: 4000 } },
]
const transaction = (signature: number, message: number[] = [0x80, 1, 2, 3]) =>
  toBase64(new Uint8Array([1, ...new Array<number>(64).fill(signature), ...message]))
const UNSIGNED = transaction(0)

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
function stubUpstream(options: { outAmount?: string; usdc?: string; accounts?: unknown[] } = {}) {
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
        transaction: UNSIGNED,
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

describe('F3: an order token covers one transaction, for a few minutes', () => {
  async function placeOrder() {
    stubUpstream()
    const response = await buy(10)
    expect(response.status).toBe(200)
    return (await response.json()) as { requestId: string; orderToken: string }
  }
  const send = (orderToken: string, signedTransaction: string, extra: Partial<Options> = {}) =>
    call('/v1/execute', { body: { signedTransaction, requestId: 'req', orderToken }, ...extra })

  it('sends the transaction it was built for, once signed', async () => {
    const { orderToken } = await placeOrder()
    const response = await send(orderToken, transaction(7))
    expect(response.status).toBe(200)
    // Sending it again is allowed: the app retries after the wallet, and Solana lands it once.
    expect((await send(orderToken, transaction(7))).status).toBe(200)
  })
  it('refuses any other transaction under the same token', async () => {
    const { orderToken } = await placeOrder()
    expect(await errorCode(await send(orderToken, transaction(7, [0x80, 9, 9, 9])))).toBe('unknown_order')
    expect(await errorCode(await send(orderToken, 'AA=='))).toBe('unknown_order')
  })
  it('refuses a token from the old format, or with a changed deadline', async () => {
    const { orderToken } = await placeOrder()
    expect(await errorCode(await send(await seal(env, 'order', 'req'), transaction(7)))).toBe('unknown_order')
    const [expiresAt, mint, mac] = orderToken.split('.')
    const later = [Number(expiresAt) + 1e9, mint, mac].join('.')
    expect(await errorCode(await send(later, transaction(7)))).toBe('unknown_order')
  })
  it('refuses an expired token', async () => {
    const { orderToken } = await placeOrder()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000)
    expect(await errorCode(await send(orderToken, transaction(7)))).toBe('order_expired')
  })
  it('checks the region again when the trade is sent', async () => {
    const { orderToken } = await placeOrder()
    expect(await errorCode(await send(orderToken, transaction(7), { cf: { country: 'US' } }))).toBe('region_blocked')
  })
  it('limits how often one visitor can send trades', async () => {
    const { orderToken } = await placeOrder()
    const trades = limiter(1)
    expect((await send(orderToken, transaction(7), { env: { EXECUTE_LIMITER: trades } })).status).toBe(200)
    expect(await errorCode(await send(orderToken, transaction(7), { env: { EXECUTE_LIMITER: trades } }))).toBe('slow_down')
  })
  it("says to check the wallet when Jupiter doesn't answer", async () => {
    const { orderToken } = await placeOrder()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { name: 'TimeoutError' }))))
    expect(await errorCode(await send(orderToken, transaction(7)))).toBe('execute_unknown')
  })
})

describe('F3: message bytes', () => {
  it('skips the signatures, whatever they hold', () => {
    const unsigned = Uint8Array.from(atob(transaction(0)), (c) => c.charCodeAt(0))
    const signed = Uint8Array.from(atob(transaction(5)), (c) => c.charCodeAt(0))
    expect([...messageBytes(unsigned)!]).toEqual([0x80, 1, 2, 3])
    expect([...messageBytes(signed)!]).toEqual([0x80, 1, 2, 3])
  })
  it('reads a two-byte signature count', () => {
    const tx = new Uint8Array([0x80, 0x01, ...new Array<number>(128 * 64).fill(1), 42])
    expect([...messageBytes(tx)!]).toEqual([42])
  })
  it('returns null for bytes that are not a transaction', () => {
    expect(messageBytes(new Uint8Array([0]))).toBeNull()
    expect(messageBytes(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(messageBytes(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).toBeNull()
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

function base58(bytes: Uint8Array): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = bytes.reduce((sum, b) => sum * 256n + BigInt(b), 0n)
  let out = ''
  while (n > 0n) {
    out = alphabet[Number(n % 58n)] + out
    n /= 58n
  }
  const zeros = bytes.findIndex((b) => b !== 0)
  return '1'.repeat(zeros < 0 ? bytes.length : zeros) + out
}

