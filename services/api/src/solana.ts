import { rawToTokens, type MintInfo } from '@parity/core'
import { cached } from './cache'
import { ApiError, type Env } from './env'

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

async function rpc<T>(env: Env, method: string, params: unknown[]): Promise<T> {
  const response = await fetch(env.SOLANA_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  })
  const body = response.ok ? await response.json<{ result?: T; error?: { message: string } }>() : null
  if (!body || body.error || body.result === undefined) {
    console.error('rpc', method, response.status, body?.error?.message)
    throw new ApiError(502, 'solana_unavailable', "Couldn't reach Solana. Try again in a moment.")
  }
  return body.result
}

interface ParsedMint {
  owner: string
  data: {
    parsed: {
      type: string
      info: { decimals: number; extensions?: { extension: string; state?: Record<string, unknown> }[] }
    }
  }
}

export function parseMint(mint: string, account: ParsedMint | null): MintInfo | null {
  if (account?.data?.parsed?.type !== 'mint') return null
  const { decimals, extensions = [] } = account.data.parsed.info
  const state = (name: string) => extensions.find((e) => e.extension === name)?.state
  const scaled = state('scaledUiAmountConfig')
  return {
    mint,
    decimals,
    tokenProgram: account.owner,
    scaledUi: scaled
      ? {
          multiplier: Number(scaled.multiplier),
          newMultiplier: Number(scaled.newMultiplier),
          newMultiplierEffectiveTimestamp: Number(scaled.newMultiplierEffectiveTimestamp),
        }
      : null,
    paused: state('pausableConfig')?.paused === true,
    defaultFrozen: state('defaultAccountState')?.accountState === 'frozen',
  }
}

export function mintInfos(env: Env, mints: string[]): Promise<Map<string, MintInfo | null>> {
  const sorted = [...mints].sort()
  return cached(`mints:${sorted.join(',')}`, 60_000, async () => {
    const out = new Map<string, MintInfo | null>()
    for (let i = 0; i < sorted.length; i += 100) {
      const chunk = sorted.slice(i, i + 100)
      const r = await rpc<{ value: (ParsedMint | null)[] }>(env, 'getMultipleAccounts', [
        chunk,
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ])
      chunk.forEach((mint, j) => out.set(mint, parseMint(mint, r.value[j] ?? null)))
    }
    return out
  })
}

interface ParsedTokenAccount {
  account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } }
}

export async function tokenBalances(env: Env, owner: string): Promise<Map<string, { raw: bigint; decimals: number }>> {
  const results = await Promise.all(
    [TOKEN_PROGRAM, TOKEN_2022_PROGRAM].map((programId) =>
      rpc<{ value: ParsedTokenAccount[] }>(env, 'getTokenAccountsByOwner', [
        owner,
        { programId },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]),
    ),
  )
  const balances = new Map<string, { raw: bigint; decimals: number }>()
  for (const { account } of results.flatMap((r) => r.value)) {
    const { mint, tokenAmount } = account.data.parsed.info
    const raw = BigInt(tokenAmount.amount) + (balances.get(mint)?.raw ?? 0n)
    if (raw > 0n) balances.set(mint, { raw, decimals: tokenAmount.decimals })
  }
  return balances
}

export async function solLamports(env: Env, owner: string): Promise<bigint> {
  const r = await rpc<{ value: number }>(env, 'getBalance', [owner, { commitment: 'confirmed' }])
  return BigInt(r.value)
}

export async function solBalance(env: Env, owner: string): Promise<number> {
  return rawToTokens(await solLamports(env, owner), 9)
}

/** How much of one token a wallet holds, in raw units. Native SOL is not counted: use solLamports. */
export async function tokenBalance(env: Env, owner: string, mint: string): Promise<bigint> {
  const r = await rpc<{ value: ParsedTokenAccount[] }>(env, 'getTokenAccountsByOwner', [
    owner,
    { mint },
    { encoding: 'jsonParsed', commitment: 'confirmed' },
  ])
  return r.value.reduce((sum, { account }) => sum + BigInt(account.data.parsed.info.tokenAmount.amount), 0n)
}
