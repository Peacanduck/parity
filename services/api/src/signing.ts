import { ApiError, type Env } from './env'

const encoder = new TextEncoder()

async function hmacKey(env: Env) {
  if (!env.QUOTE_SIGNING_SECRET || env.QUOTE_SIGNING_SECRET.length < 32) {
    throw new Error('QUOTE_SIGNING_SECRET must be at least 32 characters')
  }
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(env.QUOTE_SIGNING_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

export function fromBase64(text: string): Uint8Array {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  } catch {
    throw new ApiError(400, 'bad_request', 'Invalid base64 value.')
  }
}

/** `purpose` keeps a token issued for one use from being replayed for another. */
export async function seal(env: Env, purpose: string, payload: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(env), encoder.encode(`${purpose}\n${payload}`))
  return toBase64(new Uint8Array(mac))
}

export async function verifySeal(env: Env, purpose: string, payload: string, token: string): Promise<boolean> {
  return crypto.subtle.verify('HMAC', await hmacKey(env), fromBase64(token), encoder.encode(`${purpose}\n${payload}`))
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/** Decodes a base58 Solana address, or returns null if it is not exactly 32 bytes. */
export function decodeAddress(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return null
  let n = 0n
  for (const c of value) {
    const digit = ALPHABET.indexOf(c)
    if (digit < 0) return null
    n = n * 58n + BigInt(digit)
  }
  const zeros = value.match(/^1*/)![0].length
  const hex = n === 0n ? '' : n.toString(16)
  const body = (hex.padStart(hex.length + (hex.length % 2), '0').match(/../g) ?? []).map((b) => parseInt(b, 16))
  const bytes = new Uint8Array([...new Array<number>(zeros).fill(0), ...body])
  return bytes.length === 32 ? bytes : null
}

/**
 * Verifies a wallet's message signature. Mobile Wallet Adapter may return the message followed by
 * the 64-byte signature, while other wallets return the signature alone. Anything else is refused.
 */
export async function verifyWalletSignature(address: string, message: string, signed: Uint8Array): Promise<boolean> {
  const publicKey = decodeAddress(address)
  const text = encoder.encode(message)
  if (!publicKey) return false
  if (signed.length !== 64) {
    const prefix = signed.subarray(0, signed.length - 64)
    if (prefix.length !== text.length || prefix.some((byte, i) => byte !== text[i])) return false
  }
  const key = await crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'Ed25519' }, key, signed.slice(-64), text)
}
