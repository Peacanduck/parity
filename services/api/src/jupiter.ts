import { cached } from './cache'
import { ApiError, type Env } from './env'
import { allowed, type Spend } from './limits'
import { decodeAddress } from './signing'

const BASE = 'https://api.jup.ag/swap/v2'

export const PAY_TOKENS = {
  USDC: { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
  SOL: { mint: 'So11111111111111111111111111111111111111112', decimals: 9 },
  SKR: { mint: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', decimals: 6 },
} as const
export type PayToken = keyof typeof PAY_TOKENS

export interface JupiterOrder {
  inAmount: string
  outAmount: string
  priceImpact?: number
  router?: string
  feeBps?: number
  gasless?: boolean
  signatureFeeLamports?: number
  signatureFeePayer?: string | null
  prioritizationFeeLamports?: number
  prioritizationFeePayer?: string | null
  rentFeeLamports?: number
  rentFeePayer?: string | null
  transaction: string | null
  requestId: string
  errorCode?: number
  errorMessage?: string
}

const headers = (env: Env): Record<string, string> =>
  env.JUPITER_API_KEY ? { 'x-api-key': env.JUPITER_API_KEY.trim() } : {}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Jupiter's referral program accepts fees in this range only. */
export const REFERRAL_FEE_BPS = { min: 50, max: 255 } as const

/**
 * Parity's own fee, or null when it is switched off. A setting outside Jupiter's limits switches it off rather than
 * breaking every quote.
 */
export function parityFee(env: Env): { account: string; bps: number } | null {
  const account = env.JUPITER_REFERRAL_ACCOUNT?.trim()
  const bps = Number(env.PARITY_FEE_BPS)
  if (!account || !env.PARITY_FEE_BPS) return null
  const inRange = Number.isInteger(bps) && bps >= REFERRAL_FEE_BPS.min && bps <= REFERRAL_FEE_BPS.max
  if (!decodeAddress(account) || !inRange) {
    console.error('parity fee ignored: needs a referral account and 50 to 255 basis points')
    return null
  }
  return { account, bps }
}

/** Returns null when Jupiter has no route. Throws when it could not be asked. */
async function requestOrder(env: Env, params: Record<string, string>): Promise<JupiterOrder | null> {
  // Quotes carry the fee too, so the prices people compare are the prices they would pay.
  const fee = parityFee(env)
  if (fee) Object.assign(params, { referralAccount: fee.account, referralFee: String(fee.bps) })
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${BASE}/order?${new URLSearchParams(params)}`, {
      headers: headers(env),
      signal: AbortSignal.timeout(10_000),
    })
    if (response.ok) return response.json<JupiterOrder>()
    if (response.status === 400) return null
    // Retry once only: waiting longer holds the person up and adds load while the key is already over its limit.
    if (response.status === 429 && attempt < 1) {
      await sleep(1000)
      continue
    }
    console.error('jupiter order', response.status)
    throw quotesBusy()
  }
}

const quotesBusy = () => new ApiError(503, 'quotes_busy', 'Live quotes are busy. Try again in a few seconds.')

/**
 * A price quote, cached for 10 seconds. `spend` charges the visitor, and only when Jupiter is really called. Quotes
 * also share a budget that leaves part of the key's minute free for real orders.
 */
export function quote(
  env: Env,
  inputMint: string,
  outputMint: string,
  amount: string,
  spend?: Spend,
): Promise<JupiterOrder | null> {
  return cached(`quote:${inputMint}:${outputMint}:${amount}`, 10_000, async () => {
    await spend?.()
    if (!(await allowed(env.JUPITER_BUDGET, 'quotes'))) {
      console.error('jupiter quote budget spent')
      throw quotesBusy()
    }
    return requestOrder(env, { inputMint, outputMint, amount })
  })
}

export async function order(
  env: Env,
  inputMint: string,
  outputMint: string,
  amount: string,
  taker: string,
  spend?: Spend,
) {
  await spend?.()
  return requestOrder(env, { inputMint, outputMint, amount, taker })
}

/**
 * SOL the taker itself has to pay on top of the trade. Zero when a market maker or Jupiter covers it. When Jupiter
 * doesn't say who pays, the taker is assumed to, unless the order is gasless: an empty wallet must never be asked to
 * sign a trade that then fails.
 */
export function takerFeeLamports(result: JupiterOrder, taker: string): bigint {
  const fees = [
    [result.signatureFeePayer, result.signatureFeeLamports],
    [result.prioritizationFeePayer, result.prioritizationFeeLamports],
    [result.rentFeePayer, result.rentFeeLamports],
  ] as const
  const takerPays = (payer: string | null | undefined) => payer === taker || (payer == null && !result.gasless)
  return fees.reduce((sum, [payer, lamports]) => (takerPays(payer) ? sum + BigInt(lamports ?? 0) : sum), 0n)
}

export interface ExecuteResult {
  status: 'Success' | 'Failed'
  signature?: string
  code: number
  error?: string
  inputAmountResult?: string
  outputAmountResult?: string
}

/** Jupiter waits for the trade to land before it answers, so this is generous. */
const EXECUTE_TIMEOUT_MS = 60_000

export async function execute(env: Env, signedTransaction: string, requestId: string): Promise<ExecuteResult> {
  const unknown = () =>
    new ApiError(502, 'execute_unknown', "We couldn't confirm this trade. Check your wallet before trying again.")
  // A timeout or dropped connection doesn't mean the trade failed: it may have landed, so never say it did not.
  const response = await fetch(`${BASE}/execute`, {
    method: 'POST',
    headers: { ...headers(env), 'content-type': 'application/json' },
    body: JSON.stringify({ signedTransaction, requestId }),
    signal: AbortSignal.timeout(EXECUTE_TIMEOUT_MS),
  }).catch((error: Error) => {
    console.error('jupiter execute', error.name)
    throw unknown()
  })
  const body = await response.json<ExecuteResult>().catch(() => null)
  if (!body) throw unknown()
  return { ...body, status: response.ok ? body.status : 'Failed' }
}
