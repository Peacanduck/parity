/** A practice trade: the wallet signs this text. No transaction exists and no funds move. */
export interface PracticeQuote {
  nonce: string
  wallet: string
  assetId: string
  symbol: string
  mint: string
  issuerName: string
  side: 'buy' | 'sell'
  usd: number
  units: number
  truePrice: number
  issuedAt: number
  expiresAt: number
}

/** Must be byte-identical on device and server, so both build it from here. */
export function practiceReceiptText(q: PracticeQuote): string {
  return [
    'Parity practice trade',
    'This is a practice trade. No funds will move.',
    '',
    `Action: ${q.side === 'buy' ? 'Buy' : 'Sell'} ${q.units.toFixed(6)} ${q.symbol.toUpperCase()}`,
    `Issuer: ${q.issuerName}`,
    `Value: $${q.usd.toFixed(2)}`,
    `Price per share: $${q.truePrice.toFixed(4)}`,
    `Wallet: ${q.wallet}`,
    `Quoted: ${new Date(q.issuedAt).toISOString()}`,
    `Nonce: ${q.nonce}`,
  ].join('\n')
}
