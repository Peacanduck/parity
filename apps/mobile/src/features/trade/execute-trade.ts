import type { PracticeQuote, Side } from '@parity/core'
import { getBase64Decoder, getBase64EncodedWireTransaction, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import { addPracticeFill } from '@/features/trade/practice-store'
import { api, type PayToken } from '@/lib/api'

type Wallet = ReturnType<typeof useMobileWallet>

/** Refuse a real order whose price is this much worse than the one on screen. */
const MAX_PRICE_MOVE_PCT = 1

export type TradeResult =
  | { kind: 'practice'; quote: PracticeQuote }
  | { kind: 'real'; payAmount: number; payWith: PayToken; side: Side; signature: string; units: number }

export async function practiceTrade(input: {
  address: string
  mint: string
  side: Side
  signMessages: Wallet['signMessages']
  usd: number
}): Promise<TradeResult> {
  const offer = await api.practiceQuote({ mint: input.mint, side: input.side, usd: input.usd, wallet: input.address })
  const signed = await input.signMessages(new TextEncoder().encode(offer.message))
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
  signTransactions: Wallet['signTransactions']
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

  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(order.transaction))
  const signed = await input.signTransactions(transaction)
  const result = await api.execute({
    orderToken: order.orderToken,
    requestId: order.requestId,
    signedTransaction: getBase64EncodedWireTransaction(signed),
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

export function isWalletCancel(error: unknown) {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  return /cancel|declin|reject|not signed/i.test(text) || code === 'ERROR_ASSOCIATION_CANCELLED'
}

export function isNoWallet(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  return (
    code === 'ERROR_WALLET_NOT_FOUND' || (error instanceof Error && /no.*wallet|wallet.*not found/i.test(error.message))
  )
}
