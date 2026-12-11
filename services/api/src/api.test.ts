import { afterEach, describe, expect, it, vi } from 'vitest'
import { practiceReceiptText, type PracticeQuote } from '@parity/core'
import app from './index'
import type { Env } from './env'
import { findAsset } from './registry'
import { decodeAddress, seal, toBase64, verifySeal } from './signing'

const env: Env = { COIN_GECKO_API: 'test', SOLANA_RPC_URL: 'http://rpc', QUOTE_SIGNING_SECRET: 'x'.repeat(32) }
const WALLET = 'S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS'
const nvidiaX = findAsset('nvidia')!.tokens.find((t) => t.issuerId === 'xstocks-ecosystem')!.mint

function call(path: string, options: { body?: unknown; cf?: unknown } = {}) {
  const request = new Request(`http://api${path}`, {
    method: options.body ? 'POST' : 'GET',
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  Object.defineProperty(request, 'cf', { value: options.cf })
  return app.fetch(request, env)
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
      headers: { 'cf-ipcountry': 'DE' },
    })
    Object.defineProperty(request, 'cf', { value: { country: 'US' } })
    expect((await app.fetch(request, env)).status).toBe(403)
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
