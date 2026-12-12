import { alertRoute, dueAlerts, formatUsd } from '@parity/core'
import * as Notifications from 'expo-notifications'
// Named, because the linter can't follow the package's nested re-export of this enum.
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'

import { markFired, readAlerts } from '@/features/alerts/alert-store'
import { api } from '@/lib/api'
import { storage } from '@/lib/storage'

export const ALERT_CHANNEL = 'price-alerts'
const LAST_CHECK = 'alerts:last-check'

export async function setUpNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
      importance: AndroidImportance.HIGH,
      name: 'Price alerts',
    })
  }
}

/** Asks only when someone sets their first alert, so the reason is clear. */
export async function allowNotifications(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return true
  if (!current.canAskAgain) return false
  return (await Notifications.requestPermissionsAsync()).granted
}

export const lastAlertCheck = () => storage.getNumber(LAST_CHECK) ?? null

/**
 * Looks up the price of every asset with a waiting alert, and posts a notification for each one that is met.
 * Runs in the background every 15 minutes or so, and when the app opens. Returns how many went off.
 */
export async function checkAlerts(): Promise<number> {
  const waiting = readAlerts().filter((alert) => alert.firedAt === null)
  if (!waiting.length) return 0
  const ids = [...new Set(waiting.map((alert) => alert.assetId))]
  const prices = new Map<string, number | null>()
  for (const id of ids) {
    // One asset failing must not stop the others.
    const price = await api.asset(id).then(
      (asset) => asset.price,
      () => null,
    )
    prices.set(id, price)
  }
  storage.set(LAST_CHECK, Date.now())

  const due = dueAlerts(waiting, prices)
  for (const alert of due) {
    const price = prices.get(alert.assetId)!
    await Notifications.scheduleNotificationAsync({
      content: {
        body: `Now ${formatUsd(price)}. Tap to see each issuer's price and ${alert.direction === 'below' ? 'buy' : 'sell'}.`,
        data: { route: alertRoute(alert, price) },
        title: `${alert.name} ${alert.direction === 'below' ? 'fell to' : 'rose to'} ${formatUsd(alert.target)}`,
      },
      trigger: Platform.OS === 'android' ? { channelId: ALERT_CHANNEL } : null,
    })
  }
  if (due.length)
    markFired(
      due.map((alert) => alert.id),
      Date.now(),
    )
  return due.length
}
