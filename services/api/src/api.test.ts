import { afterEach, describe, expect, it, vi } from 'vitest'
import { practiceReceiptText, type Portfolio, type PracticeQuote } from '@parity/core'
import app from './index'
import type { Env } from './env'
import { findAsset } from './registry'
import { decodeAddress, seal, toBase64, verifySeal } from './signing'

const env: Env = { COIN_GECKO_API: 'test', SOLANA_RPC_URL: 'http://rpc', QUOTE_SIGNING_SECRET: 'x'.repeat(32) }
const WALLET = 'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS'
const nvidiaX = findAsset('nvidia')!.tokens.find((t) => t.issuerId === 'xstocks-ecosystem')!.mint

/** A signed-shape transaction: one signature slot, then a short message. */
const TX = toBase64(new Uint8Array([1, ...new Array<number>(64).fill(0), 0x80, 1, 2, 3]))
/** The tokenized market list CoinGecko returns, as far as these tests need it. */
const MARKETS = [
  { id: 'nvidia', tokenized_market_data: { current_price: 127 } },
  { id: 'sandisk', tokenized_market_data: { current_price: 87 } },
  { id: 'gold', tokenized_market_data: { current_price: 4000 } },
]

function call(path: string, options: { body?: unknown; cf?: unknown; env?: Env; headers?: Record<string, string> } = {}) {
  const request = new Request(`http://api${path}`, {
    method: options.body ? 'POST' : 'GET',
    body: options.body ? JSON.stringify(options.body) : undefined,
    headers: options.body ? { 'content-type': 'application/json', ...options.headers } : options.headers,
  })
  Object.defineProperty(request, 'cf', { value: options.cf })
  return app.fetch(request, options.env ?? env)
}
const errorCode = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code

afterEach(() => vi.unstubAllGlobals())

describe('region gate on /v1/order', () => {
  const body = { taker: WALLET, mint: nvidiaX, side: 'buy', usd: 10, payWith: 'USDC' }

  it.each([
    ['US', 'region_blocked'],
    ['GB', 'issuer_region_blocked'],
    [undefined, 'unknown_region'],
  ])('refuses %s before contacting anyone', async (country, code) => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const response = await call('/v1/order', { body, cf: { country } })
    expect(response.status).toBe(403)
    expect(await errorCode(response)).toBe(code)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('ignores a spoofed country header', async () => {
    const request = new Request('http://api/v1/order', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'cf-ipcountry': 'DE', 'content-type': 'application/json' },
    })
    Object.defineProperty(request, 'cf', { value: { country: 'US' } })
    expect((await app.fetch(request, env)).status).toBe(403)
  })
})

describe('funds check on /v1/order', () => {
  const OTHER = '9BB7Tt5uE5VdRsxA5XRqrjwNaq8XtgAUQW8czA6ymUPG'

  /**
   * Answers for Solana and Jupiter. By default Jupiter returns a transaction whatever the wallet holds, as it does
   * for market makers. `jupiter` makes it refuse orders that name a wallet, or refuse everything, as pools can.
   */
  function stubChain(wallet: {
    usdc: string
    lamports: number
    feePayer?: string
    jupiter?: 'refuses-wallet' | 'no-route'
  }) {
    const answers: Record<string, unknown> = {
      getMultipleAccounts: { value: [{ owner: 'p', data: { parsed: { type: 'mint', info: { decimals: 8 } } } }] },
      getBalance: { value: wallet.lamports },
      getTokenAccountsByOwner: {
        value: [
          { account: { data: { parsed: { info: { mint: 'm', tokenAmount: { amount: wallet.usdc, decimals: 6 } } } } } },
        ],
      },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url) === env.SOLANA_RPC_URL) {
          return Response.json({ result: answers[JSON.parse(String(init?.body)).method as string] })
        }
        if (String(url).includes('rwas/markets')) return Response.json(MARKETS)
        const withWallet = new URL(String(url)).searchParams.has('taker')
        if (wallet.jupiter === 'no-route' || (wallet.jupiter === 'refuses-wallet' && withWallet)) {
          return Response.json({ error: 'Failed to get quotes' }, { status: 400 })
        }
        return Response.json({
          inAmount: '10000000',
          outAmount: '7833672',
          transaction: TX,
          requestId: 'r',
          signatureFeeLamports: 5000,
          signatureFeePayer: wallet.feePayer ?? WALLET,
          rentFeeLamports: 754475,
          rentFeePayer: wallet.feePayer ?? WALLET,
        })
      }),
    )
  }
  const buy = (usd = 10) =>
    call('/v1/order', { body: { taker: WALLET, mint: nvidiaX, side: 'buy', usd }, cf: { country: 'ZA' } })

  it('refuses a wallet that cannot pay, even though Jupiter built the order', async () => {
    stubChain({ usdc: '9999999', lamports: 1e9 })
    const response = await buy()
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: {
        code: 'insufficient_funds',
        message: 'Not enough USDC. This trade needs 0.000001 USDC more than this wallet has.',
      },
    })
  })
  it('refuses when the wallet has to pay network fees and has no SOL', async () => {
    stubChain({ usdc: '10000000', lamports: 0 })
    expect(await errorCode(await buy())).toBe('insufficient_sol')
  })
  it('allows a wallet without SOL when someone else pays the fees', async () => {
    stubChain({ usdc: '10000000', lamports: 0, feePayer: OTHER })
    expect((await buy()).status).toBe(200)
  })
  it('allows a funded wallet', async () => {
    stubChain({ usdc: '10000000', lamports: 1e7 })
    expect((await buy()).status).toBe(200)
  })
  it('says what the wallet lacks when Jupiter refuses it', async () => {
    stubChain({ usdc: '0', lamports: 0, jupiter: 'refuses-wallet' })
    expect(await errorCode(await buy())).toBe('insufficient_funds')
    stubChain({ usdc: '10000000', lamports: 1_700_000, jupiter: 'refuses-wallet' })
    expect(await errorCode(await buy())).toBe('insufficient_sol')
  })
  it('reports no route only when nobody quotes the trade at all', async () => {
    stubChain({ usdc: '10000000', lamports: 1e7, jupiter: 'no-route' })
    // Another amount, because quotes are cached for 10 seconds.
    expect(await errorCode(await buy(9))).toBe('no_route')
  })
})

describe('Parity fee', () => {
  const REFERRAL = '9BB7Tt5uE5VdRsxA5XRqrjwNaq8XtgAUQW8czA6ymUPG'
  const jupiterUrls: URL[] = []
  const tokens = { mint: 'm', tokenAmount: { amount: '1000000000000', decimals: 6 } }

  async function order(settings: Partial<Env>, usd: number) {
    jupiterUrls.length = 0
    const answers: Record<string, unknown> = {
      getMultipleAccounts: { value: [{ owner: 'p', data: { parsed: { type: 'mint', info: { decimals: 8 } } } }] },
      getBalance: { value: 1e9 },
      getTokenAccountsByOwner: { value: [{ account: { data: { parsed: { info: tokens } } } }] },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url) === env.SOLANA_RPC_URL) {
          return Response.json({ result: answers[JSON.parse(String(init?.body)).method as string] })
        }
        if (String(url).includes('rwas/markets')) return Response.json(MARKETS)
        jupiterUrls.push(new URL(String(url)))
        return Response.json({ inAmount: '10000000', outAmount: '7833672', transaction: TX, requestId: 'r', gasless: true })
      }),
    )
    const body = JSON.stringify({ taker: WALLET, mint: nvidiaX, side: 'buy', usd })
    const request = new Request('http://api/v1/order', {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json' },
    })
    Object.defineProperty(request, 'cf', { value: { country: 'ZA' } })
    const response = await app.fetch(request, { ...env, ...settings })
    return ((await response.json()) as { parityFeeBps: number }).parityFeeBps
  }

  it('is off unless both settings are present', async () => {
    expect(await order({ JUPITER_REFERRAL_ACCOUNT: REFERRAL }, 21)).toBe(0)
    expect(jupiterUrls[0]!.searchParams.has('referralAccount')).toBe(false)
  })
  it('asks Jupiter for the fee and reports it', async () => {
    expect(await order({ JUPITER_REFERRAL_ACCOUNT: REFERRAL, PARITY_FEE_BPS: '50' }, 22)).toBe(50)
    expect(jupiterUrls[0]!.searchParams.get('referralAccount')).toBe(REFERRAL)
    expect(jupiterUrls[0]!.searchParams.get('referralFee')).toBe('50')
  })
  it.each(['2', '256', '50.5', 'abc'])('switches off a fee of %s basis points', async (bps) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await order({ JUPITER_REFERRAL_ACCOUNT: REFERRAL, PARITY_FEE_BPS: bps }, 23)).toBe(0)
    expect(jupiterUrls[0]!.searchParams.has('referralFee')).toBe(false)
  })
})

describe('trade size', () => {
  it.each([
    ['side=buy&units=1', 'bad_request'],
    ['side=sell&units=abc', 'bad_amount'],
    ['side=sell&units=-1', 'bad_amount'],
    ['side=buy&usd=0.5', 'bad_amount'],
  ])('refuses %s before contacting anyone', async (query, code) => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    expect(await errorCode(await call(`/v1/assets/nvidia/compare?${query}`))).toBe(code)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('/v1/portfolio', () => {
  it('adds one stock across issuers in real shares', async () => {
    const [first, second] = findAsset('sandisk')!.tokens
    const scaled = {
      extension: 'scaledUiAmountConfig',
      state: { multiplier: '1', newMultiplier: '8', newMultiplierEffectiveTimestamp: 1 },
    }
    const account = (mint: string, amount: string) => ({ account: { data: [tokenAccount(mint, amount), 'base64'] } })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const path = String(url)
        if (path === env.SOLANA_RPC_URL) {
          const { method, params } = JSON.parse(String(init?.body))
          if (method === 'getBalance') return Response.json({ result: { value: 2e9 } })
          if (method === 'getTokenAccountsByOwner') {
            const token2022 = params[1].programId.startsWith('Tokenz')
            const value = token2022 ? [account(first!.mint, '50000000'), account(second!.mint, '25000000')] : []
            return Response.json({ result: { value } })
          }
          const mint = { owner: 'p', data: { parsed: { type: 'mint', info: { decimals: 8, extensions: [scaled] } } } }
          return Response.json({ result: { value: params[0].map(() => mint) } })
        }
        if (path.includes('simple/price')) return Response.json({ solana: { usd: 50 } })
        if (path.includes('rwas/markets')) return Response.json(MARKETS)
        return Response.json({ data: { attributes: {} } })
      }),
    )
    const result = (await (await call(`/v1/portfolio/${WALLET}`)).json()) as Portfolio
    expect(result.positions).toHaveLength(1)
    // 0.5 + 0.25 tokens at 8 shares each
    expect(result.positions[0]).toMatchObject({ assetId: 'sandisk', units: 6, valueUsd: 522 })
    expect(result.positions[0]!.holdings).toHaveLength(2)
    expect(result.cash.find((c) => c.symbol === 'SOL')).toMatchObject({ amount: 2, valueUsd: 100 })
  })
})

describe('/v1/execute', () => {
  it('refuses an order Parity did not create', async () => {
    const orderToken = await seal(env, 'practice', 'abc')
    const response = await call('/v1/execute', { body: { signedTransaction: 'AA==', requestId: 'abc', orderToken } })
    expect(response.status).toBe(403)
  })
})

describe('/v1/practice/confirm', () => {
  async function signedPractice(overrides: Partial<PracticeQuote> = {}) {
    const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
    const quote: PracticeQuote = {
      nonce: 'n',
      wallet: base58(raw),
      assetId: 'nvidia',
      symbol: 'nvda',
      mint: nvidiaX,
      issuerName: 'xStocks',
      side: 'buy',
      usd: 100,
      units: 0.7885,
      truePrice: 126.83,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      ...overrides,
    }
    const message = new TextEncoder().encode(practiceReceiptText(quote))
    const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, message))
    return { quote, message, signature, token: await seal(env, 'practice', JSON.stringify(quote)) }
  }

  it('accepts a bare signature and a message with the signature appended', async () => {
    const { quote, message, signature, token } = await signedPractice()
    for (const signed of [signature, new Uint8Array([...message, ...signature])]) {
      const response = await call('/v1/practice/confirm', { body: { quote, token, signature: toBase64(signed) } })
      expect(response.status).toBe(200)
    }
  })
  it('refuses a changed quote, a wrong signature and an expired quote', async () => {
    const { quote, signature, token } = await signedPractice()
    const changed = await call('/v1/practice/confirm', {
      body: { quote: { ...quote, units: 99 }, token, signature: toBase64(signature) },
    })
    expect(await errorCode(changed)).toBe('bad_quote')

    const wrong = await call('/v1/practice/confirm', {
      body: { quote, token, signature: toBase64(new Uint8Array(64)) },
    })
    expect(await errorCode(wrong)).toBe('bad_signature')

    const old = await signedPractice({ expiresAt: Date.now() - 1 })
    const expired = await call('/v1/practice/confirm', {
      body: { quote: old.quote, token: old.token, signature: toBase64(old.signature) },
    })
    expect(await errorCode(expired)).toBe('quote_expired')
  })
})

describe('helpers', () => {
  it('only accepts 32-byte addresses', () => {
    expect(decodeAddress(WALLET)).toHaveLength(32)
    expect(decodeAddress('11111111111111111111111111111111')).toHaveLength(32)
    for (const bad of ['', 'abc', '0'.repeat(40), null, 5]) expect(decodeAddress(bad)).toBeNull()
  })
  it('binds a seal to its purpose', async () => {
    expect(await verifySeal(env, 'order', 'a', await seal(env, 'order', 'a'))).toBe(true)
    expect(await verifySeal(env, 'order', 'a', await seal(env, 'practice', 'a'))).toBe(false)
  })
})

/** The first 72 bytes of a token account: mint, owner, then the amount as a little-endian u64. */
function tokenAccount(mint: string, amount: string): string {
  const bytes = new Uint8Array(72)
  bytes.set(decodeAddress(mint)!, 0)
  new DataView(bytes.buffer).setBigUint64(64, BigInt(amount), true)
  return toBase64(bytes)
}

function base58(bytes: Uint8Array): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = bytes.reduce((sum, b) => sum * 256n + BigInt(b), 0n)
  let out = ''
  while (n > 0n) {
    out = alphabet[Number(n % 58n)] + out
    n /= 58n
  }
  return '1'.repeat(bytes.findIndex((b) => b !== 0)) + out
}
