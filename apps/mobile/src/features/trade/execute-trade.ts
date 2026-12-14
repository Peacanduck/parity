import { practiceReceiptText, type PracticeQuote, type Side, type TradeSize } from '@parity/core'
import { getBase64Decoder, getBase64Encoder } from '@solana/kit'

import { addPracticeFill } from '@/features/trade/practice-store'
import type { Wallet } from '@/features/wallet/data-access/use-wallet'
import { api, type PayToken } from '@/lib/api'

/** Refuse a real order whose price is this much worse than the one on screen. */
const MAX_PRICE_MOVE_PCT = 1

export type TradeResult =
  | { kind: 'practice'; quote: PracticeQuote }
  | {
      kind: 'real'
      payAmount: number
      payWith: PayToken
      side: Side
      signature: string
      units: number
      feeBps: number | null
      parityFeeBps: number
      networkFeeSol: number | null
    }

export async function practiceTrade(input: {
  address: string
  mint: string
  side: Side
  signMessage: Wallet['signMessage']
  size: TradeSize
}): Promise<TradeResult> {
  const offer = await api.practiceQuote({ mint: input.mint, side: input.side, wallet: input.address, ...input.size })
  // The wallet signs text built here, never text from the server, and only for the trade that was asked for.
  const text = practiceReceiptText(offer.quote)
  const { quote } = offer
  if (
    text !== offer.message ||
    quote.wallet !== input.address ||
    quote.mint !== input.mint ||
    quote.side !== input.side
  ) {
    throw new Error("The practice receipt didn't match this trade, so nothing was signed. Try again.")
  }
  const signed = await input.signMessage(new TextEncoder().encode(text))
  const fill = await api.practiceConfirm({
    quote: offer.quote,
    signature: getBase64Decoder().decode(signed),
    token: offer.token,
  })
  addPracticeFill({ confirmedAt: fill.confirmedAt, quote: fill.quote })
  return { kind: 'practice', quote: fill.quote }
}

/**
 * The wallet only signs. Jupiter lands the transaction, because market-maker routes
 * need a second signature that is added after ours.
 */
export async function realTrade(input: {
  address: string
  mint: string
  payWith: PayToken
  /** Units on screen when the user pressed the button, for the same order size. */
  expectedUnits: number
  side: Side
  signTransaction: Wallet['signTransaction']
  tokenAmountRaw?: string
  usd?: number
}): Promise<TradeResult> {
  const order = await api.order({
    mint: input.mint,
    payWith: input.payWith,
    side: input.side,
    taker: input.address,
    tokenAmountRaw: input.tokenAmountRaw,
    usd: input.usd,
  })
  if (input.side === 'buy' && order.units < input.expectedUnits * (1 - MAX_PRICE_MOVE_PCT / 100)) {
    throw new Error('The price moved against you before the order was ready. Check the new price and try again.')
  }

  const signed = await input.signTransaction(new Uint8Array(getBase64Encoder().encode(order.transaction)))
  const result = await api.execute({
    orderToken: order.orderToken,
    requestId: order.requestId,
    signedTransaction: getBase64Decoder().decode(signed),
  })
  if (result.status !== 'Success' || !result.signature) {
    throw new Error(describeFailure(result.code))
  }
  return {
    kind: 'real',
    payAmount: order.payAmount,
    payWith: order.payWith,
    side: input.side,
    signature: result.signature,
    units: order.units,
    feeBps: order.feeBps,
    parityFeeBps: order.parityFeeBps ?? 0,
    // Older API versions don't report it.
    networkFeeSol: order.networkFeeSol ?? null,
  }
}

function describeFailure(code: number) {
  if (code === -2003 || code === -1005)
    return 'The quote expired before it could be filled. Nothing was traded. Try again.'
  if (code === -2004)
    return 'The issuer’s market maker turned this trade down. Nothing was traded. Try again or pick another issuer.'
  if (code === -1000 || code === -2000) return 'The trade didn’t go through on Solana. Nothing was traded. Try again.'
  return 'We couldn’t confirm this trade. Check your wallet’s activity before trying again.'
}
