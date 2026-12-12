import type {
  AssetSummary,
  AssetType,
  Comparison,
  IssuerToken,
  Portfolio,
  PracticeQuote,
  Side,
  TradeSize,
} from '@parity/core'

import { API_URL } from '@/lib/config'

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

const TIMEOUT_MS = 25_000

const RETRY_DELAYS_MS = [500, 1500]
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function send(path: string, body: unknown): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(API_URL + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Android can drop connections while the app is behind the wallet, so the first request after
 * signing sometimes fails without leaving the phone. Repeating is safe for every route: a signed
 * transaction can only land once, and the others change nothing.
 */
async function sendWithRetry(path: string, body: unknown): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send(path, body)
    } catch (error) {
      if (__DEV__) console.log('request failed', path, attempt, String(error))
      const delay = RETRY_DELAYS_MS[attempt]
      const timedOut = error instanceof Error && error.name === 'AbortError'
      if (delay === undefined || timedOut) {
        throw new ApiRequestError(599, 'offline', "Can't reach Parity. Check your connection and try again.")
      }
      await sleep(delay)
    }
  }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await sendWithRetry(path, body)
  const json = await response.json().catch(() => null)
  if (!response.ok || json === null) {
    const error = json?.error
    throw new ApiRequestError(response.status, error?.code ?? 'bad_response', error?.message ?? 'Something went wrong.')
  }
  return json as T
}

export interface AssetDetail extends AssetSummary {
  type: AssetType
  high24h: number | null
  low24h: number | null
  updatedAt: string | null
  tokens: IssuerToken[]
}

export type Access = { allowed: true } | { allowed: false; reason: string; message: string }
export type ComparisonWithAccess = Comparison & { access: Record<string, Access> }
export type PayToken = 'USDC' | 'SOL' | 'SKR'

export interface Order {
  transaction: string
  requestId: string
  orderToken: string
  payAmount: number
  payWith: PayToken
  units: number
  feeBps: number | null
  /** Parity's own fee in basis points, included in the price. Missing from older API versions. */
  parityFeeBps?: number
  /** SOL this wallet pays for network fees. Zero when Jupiter covers them. */
  networkFeeSol?: number
  priceImpactPct: number | null
  gasless: boolean
}

export interface ExecuteResult {
  status: 'Success' | 'Failed'
  signature?: string
  code: number
  error?: string
}

export interface PracticeOffer {
  quote: PracticeQuote
  message: string
  token: string
}

export const api = {
  assets: () => request<{ assets: AssetSummary[] }>('/v1/assets').then((r) => r.assets),
  asset: (id: string) => request<AssetDetail>(`/v1/assets/${encodeURIComponent(id)}`),
  chart: (id: string, days: number) =>
    request<{ points: [number, number][] }>(`/v1/assets/${encodeURIComponent(id)}/chart?days=${days}`).then(
      (r) => r.points,
    ),
  compare: (id: string, side: Side, size: TradeSize) =>
    request<ComparisonWithAccess>(
      `/v1/assets/${encodeURIComponent(id)}/compare?side=${side}&${'usd' in size ? `usd=${size.usd}` : `units=${size.units}`}`,
    ),
  portfolio: (wallet: string) => request<Portfolio>(`/v1/portfolio/${wallet}`),
  order: (body: {
    taker: string
    mint: string
    side: Side
    payWith: PayToken
    usd?: number
    tokenAmountRaw?: string
  }) => request<Order>('/v1/order', body),
  execute: (body: { signedTransaction: string; requestId: string; orderToken: string }) =>
    request<ExecuteResult>('/v1/execute', body),
  practiceQuote: (body: { wallet: string; mint: string; side: Side } & TradeSize) =>
    request<PracticeOffer>('/v1/practice/quote', body),
  practiceConfirm: (body: { quote: PracticeQuote; token: string; signature: string }) =>
    request<{ status: 'filled'; quote: PracticeQuote; confirmedAt: number }>('/v1/practice/confirm', body),
}
