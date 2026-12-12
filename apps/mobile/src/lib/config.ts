const LIVE_API = 'https://parityapp.pydigital.xyz'

/**
 * The Parity API holds every key. The app only ever knows its address.
 * In development, `adb reverse tcp:8787 tcp:8787` makes localhost reach your computer.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? (__DEV__ ? 'http://localhost:8787' : LIVE_API)).replace(
  /\/$/,
  '',
)

/**
 * Wallets show this when asking for approval, and read its /.well-known/assetlinks.json to verify the app.
 * It must be https: Seeker's wallet can end the session for a custom scheme.
 */
export const IDENTITY_URI = LIVE_API

/** How the app names itself to wallets. The icon path is relative to the identity address, served by the API. */
export const IDENTITY = { name: 'Parity', uri: IDENTITY_URI, icon: 'icon.png' }
