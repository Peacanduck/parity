import * as Notifications from 'expo-notifications'
import { type Href, useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'

import { useAlerts } from '@/features/alerts/alert-store'
import { syncAlertTask } from '@/features/alerts/background'
import { checkAlerts, lastAlertCheck, setUpNotifications } from '@/features/alerts/check-alerts'

/** Opening the app checks alerts too, since Android may run the background check late. */
const RECHECK_MS = 60_000

/** Keeps alerts running: checks on open, schedules background checks, and opens the trade a notification points to. */
export function AlertsBridge() {
  const router = useRouter()
  const alerts = useAlerts()
  const response = Notifications.useLastNotificationResponse()
  const opened = useRef<string | null>(null)

  useEffect(() => {
    void setUpNotifications()
    const check = () => {
      const last = lastAlertCheck()
      if (last === null || Date.now() - last > RECHECK_MS) void checkAlerts().catch(() => undefined)
    }
    check()
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && check())
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    void syncAlertTask().catch(() => undefined)
  }, [alerts])

  useEffect(() => {
    const route = response?.notification.request.content.data?.route
    const id = response?.notification.request.identifier ?? null
    if (typeof route !== 'string' || !route.startsWith('/trade/') || opened.current === id) return
    opened.current = id
    router.push(route as Href)
    void Notifications.clearLastNotificationResponseAsync()
  }, [response, router])

  return null
}
