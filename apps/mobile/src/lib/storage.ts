import { createMMKV } from 'react-native-mmkv'

export const storage = createMMKV({ id: 'parity' })

export function readJson<T>(key: string, fallback: T): T {
  const text = storage.getString(key)
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown) {
  storage.set(key, JSON.stringify(value))
}
