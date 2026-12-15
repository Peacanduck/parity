import { decodeAddress, fromBase64, toBase64 } from './signing'

/** Reads a compact-u16: up to 3 bytes, 7 bits each, low bits first. Returns the value and the next offset. */
function compactU16(bytes: Uint8Array, start: number): [value: number, next: number] | null {
  let value = 0
  for (let i = 0; i < 3; i++) {
    const byte = bytes[start + i]
    if (byte === undefined) return null
    value |= (byte & 0x7f) << (7 * i)
    if (!(byte & 0x80)) return [value, start + i + 1]
  }
  return null
}

export interface ParsedTransaction {
  /** What the signatures cover. */
  message: Uint8Array
  /** One for each signer, in the same order. All zeros until that signer has signed. */
  signatures: Uint8Array[]
  /** Public keys of the accounts that must sign. */
  signers: Uint8Array[]
  /** Public keys of the programs called, one for each instruction. */
  programs: Uint8Array[]
}

/** Reads a legacy or version 0 Solana transaction. Returns null for anything else. */
export function parseTransaction(bytes: Uint8Array): ParsedTransaction | null {
  const slots = compactU16(bytes, 0)
  if (!slots || slots[0] === 0) return null
  const [count, firstSignature] = slots
  const message = bytes.subarray(firstSignature + count * 64)
  // Version 0 messages start with 0x80. Legacy ones start with the signer count, which is always below that.
  if (message[0] === undefined || message[0] > 0x80) return null
  const header = message[0] === 0x80 ? 1 : 0
  const keys = compactU16(message, header + 3)
  if (message[header] !== count || !keys || keys[0] < count) return null
  const [keyCount, firstKey] = keys
  const key = (i: number) => message.subarray(firstKey + i * 32, firstKey + (i + 1) * 32)

  // After the keys comes a 32-byte blockhash, then the instructions.
  const instructions = compactU16(message, firstKey + keyCount * 32 + 32)
  if (!instructions) return null
  const programs: Uint8Array[] = []
  let offset = instructions[1]
  for (let i = 0; i < instructions[0]; i++) {
    const program = message[offset++]
    if (program === undefined || program >= keyCount) return null
    programs.push(key(program))
    // Skip the account indexes, then the data. Each is a length and that many bytes.
    for (let part = 0; part < 2; part++) {
      const length = compactU16(message, offset)
      if (!length) return null
      offset = length[1] + length[0]
    }
  }
  if (offset > message.length) return null
  return {
    message,
    signatures: Array.from({ length: count }, (_, i) =>
      bytes.subarray(firstSignature + i * 64, firstSignature + (i + 1) * 64),
    ),
    signers: Array.from({ length: count }, (_, i) => key(i)),
    programs,
  }
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i])

function signerIndex(transaction: ParsedTransaction, wallet: string): number {
  const key = decodeAddress(wallet)
  return key ? transaction.signers.findIndex((signer) => same(signer, key)) : -1
}

/** True when the transaction needs this wallet's signature. */
export const needsSignature = (transaction: ParsedTransaction, wallet: string) => signerIndex(transaction, wallet) >= 0

/** True when this wallet has signed exactly this transaction. Other signers, such as a market maker, may be missing. */
export async function isSignedBy(transaction: ParsedTransaction, wallet: string): Promise<boolean> {
  const index = signerIndex(transaction, wallet)
  if (index < 0) return false
  const key = await crypto.subtle.importKey('raw', transaction.signers[index]!, { name: 'Ed25519' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'Ed25519' }, key, transaction.signatures[index]!, transaction.message)
}

export const decodeTransaction = (base64: string) => parseTransaction(fromBase64(base64))

/** SHA-256 of a transaction's message, in base64. */
export async function messageHash({ message }: ParsedTransaction): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', message)))
}
