import { fromBase64, toBase64 } from './signing'

/**
 * The message part of a serialized Solana transaction: what the signatures cover. It stays the same when a wallet
 * signs, so an order and its signed copy have the same message. Returns null when the bytes aren't a transaction.
 */
export function messageBytes(transaction: Uint8Array): Uint8Array | null {
  // The signature count is a compact-u16: up to 3 bytes, 7 bits each, low bits first.
  let count = 0
  let offset = 0
  for (;;) {
    if (offset > 2 || offset >= transaction.length) return null
    const byte = transaction[offset]!
    count |= (byte & 0x7f) << (7 * offset)
    offset++
    if (!(byte & 0x80)) break
  }
  const start = offset + count * 64
  if (count === 0 || start >= transaction.length) return null
  return transaction.subarray(start)
}

/** SHA-256 of a base64 transaction's message, in base64, or null when it isn't a transaction. */
export async function messageHash(base64Transaction: string): Promise<string | null> {
  const message = messageBytes(fromBase64(base64Transaction))
  if (!message) return null
  return toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', message)))
}
