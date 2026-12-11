/**
 * The Parity API holds every key. The app only ever knows its address.
 * In development, `adb reverse tcp:8787 tcp:8787` makes localhost reach your computer.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/$/, '')

/**
 * Shown by wallets when asking for approval. It must be https: Seeker's wallet can end the
 * session for a custom scheme. `.example` is a reserved domain used until the API is deployed.
 */
export const IDENTITY_URI = API_URL.startsWith('https://') ? API_URL : 'https://parity.example'
