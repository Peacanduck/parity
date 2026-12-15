import { toBase64 } from './signing'

// Test helpers only: nothing in the Worker imports this file.

const COMPUTE_BUDGET = new Uint8Array(32).fill(3)

/**
 * A version 0 transaction that `signers` must sign, calling each of `programs` once. `signature` fills the slot of
 * the signer at the same position; the rest stay empty.
 */
export function buildTransaction(
  signers: Uint8Array[],
  options: { programs?: Uint8Array[]; signatures?: (Uint8Array | undefined)[] } = {},
): { base64: string; message: Uint8Array } {
  const programs = options.programs ?? [COMPUTE_BUDGET]
  const message = new Uint8Array([
    ...[0x80, signers.length, 0, programs.length],
    ...[signers.length + programs.length, ...signers.flatMap((k) => [...k]), ...programs.flatMap((k) => [...k])],
    ...new Array<number>(32).fill(9), // blockhash
    // Each instruction: program index, one account, two bytes of data.
    ...[programs.length, ...programs.flatMap((_, i) => [signers.length + i, 1, 0, 2, 7, 7])],
    0, // address lookup tables
  ])
  const signatures = signers.flatMap((_, i) => [...(options.signatures?.[i] ?? new Uint8Array(64))])
  return { base64: toBase64(new Uint8Array([signers.length, ...signatures, ...message])), message }
}

export async function newWallet() {
  const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const key = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
  const sign = async (message: Uint8Array) =>
    new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, message))
  return { key, address: base58(key), sign }
}

export function base58(bytes: Uint8Array): string {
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
