function errorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
}

export function isWalletCancel(error: unknown) {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  // Mobile Wallet Adapter reports a declined connection as "authorization request failed".
  // Seeker Connect reports a wallet that was closed without an answer as `session-closed`.
  return /cancel|declin|reject|not signed|authorization request failed|session-closed/i.test(
    `${errorCode(error)} ${text}`,
  )
}

export function isNoWallet(error: unknown) {
  const code = errorCode(error)
  return (
    code === 'ERROR_WALLET_NOT_FOUND' ||
    code === 'no-wallet-found' ||
    (error instanceof Error && /no.*wallet|wallet.*not found/i.test(error.message))
  )
}
