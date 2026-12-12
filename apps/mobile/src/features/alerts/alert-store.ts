import type { PriceAlert } from '@parity/core'
import { useMemo } from 'react'
import { useMMKVString } from 'react-native-mmkv'

import { readJson, storage, writeJson } from '@/lib/storage'

/** Alerts live on this phone only. They are checked here too, so no server keeps a list of them. */
const KEY = 'alerts'

export const readAlerts = () => readJson<PriceAlert[]>(KEY, [])
const writeAlerts = (alerts: PriceAlert[]) => writeJson(KEY, alerts)

export function addAlert(alert: Omit<PriceAlert, 'createdAt' | 'firedAt' | 'id'>) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  writeAlerts([...readAlerts(), { ...alert, createdAt: Date.now(), firedAt: null, id }])
}

export function removeAlert(id: string) {
  writeAlerts(readAlerts().filter((alert) => alert.id !== id))
}

/** Sets an alert that went off to wait for its price again. */
export function rearmAlert(id: string) {
  writeAlerts(readAlerts().map((alert) => (alert.id === id ? { ...alert, firedAt: null } : alert)))
}

export function markFired(ids: string[], at: number) {
  writeAlerts(readAlerts().map((alert) => (ids.includes(alert.id) ? { ...alert, firedAt: at } : alert)))
}

export function useAlerts(): PriceAlert[] {
  const [text] = useMMKVString(KEY, storage)
  return useMemo(() => {
    try {
      return text ? (JSON.parse(text) as PriceAlert[]) : []
    } catch {
      return []
    }
  }, [text])
}
