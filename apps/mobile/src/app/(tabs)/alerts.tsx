import { ALERT_SLOTS, formatUsd, type PriceAlert } from '@parity/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { rearmAlert, removeAlert, useAlerts } from '@/features/alerts/alert-store'
import { checkAlerts, lastAlertCheck } from '@/features/alerts/check-alerts'
import { useAlertSlots } from '@/features/alerts/use-alert-slots'
import { api } from '@/lib/api'
import { DataSource, Notice, Txt } from '@/ui'

export default function AlertsScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const alerts = useAlerts()
  const { isSeeker, slots } = useAlertSlots()
  const { data: assets } = useQuery({ queryFn: api.assets, queryKey: ['assets'], staleTime: 30_000 })
  const check = useMutation({ mutationFn: checkAlerts })
  const waiting = alerts.filter((alert) => alert.firedAt === null).length
  const last = lastAlertCheck()

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-4 pb-10"
      contentContainerStyle={{ paddingTop: insets.top + 16 }}
    >
      <View className="gap-2">
        <Txt className="text-2xl font-bold">Price alerts</Txt>
        <Txt className="text-muted">
          Get a notification when a price reaches your target. Tapping it opens the trade, ready to check and approve.
        </Txt>
      </View>

      {alerts.length ? (
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          {alerts.map((alert, index) => (
            <AlertRow
              alert={alert}
              first={index === 0}
              key={alert.id}
              price={assets?.find((asset) => asset.id === alert.assetId)?.price ?? null}
            />
          ))}
        </View>
      ) : (
        <Notice action={<Button onPress={() => router.navigate('/')}>Find a stock</Button>}>
          No alerts yet. Open a stock, ETF or metal and tap the bell at the top.
        </Notice>
      )}

      <View className="gap-2">
        <Button isDisabled={!waiting || check.isPending} onPress={() => check.mutate()} variant="secondary">
          {check.isPending ? 'Checking prices' : 'Check now'}
        </Button>
        {check.data !== undefined ? (
          <Txt className="text-sm">
            {check.data
              ? `${check.data} alert${check.data > 1 ? 's' : ''} went off.`
              : 'No alert has reached its price.'}
          </Txt>
        ) : null}
        <Txt className="text-sm text-muted">
          Android checks about every 15 minutes, and sometimes waits longer to save battery. Opening Parity checks too.
          {last
            ? ` Last checked at ${new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
            : ''}
        </Txt>
        <Txt className="text-sm text-muted">
          {alerts.length} of {slots} alerts used.
          {isSeeker
            ? ' Seeker Genesis Token holders get more.'
            : ` Seeker Genesis Token holders get ${ALERT_SLOTS.seeker}.`}
        </Txt>
      </View>
      <DataSource market />
    </ScrollView>
  )
}

function AlertRow({ alert, first, price }: { alert: PriceAlert; first: boolean; price: number | null }) {
  const router = useRouter()
  const fired = alert.firedAt !== null
  return (
    <View className={cn('gap-3 p-4', !first && 'border-t border-border')}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ params: { id: alert.assetId }, pathname: '/asset/[id]' })}
      >
        <Txt className="font-semibold">
          {alert.name} {alert.direction === 'below' ? 'falls to' : 'rises to'} {formatUsd(alert.target)}
        </Txt>
        <Txt className="text-sm text-muted">
          {fired
            ? `Went off ${new Date(alert.firedAt!).toLocaleString([], { day: 'numeric', hour: '2-digit', minute: '2-digit', month: 'short' })}`
            : `Waiting. Now ${formatUsd(price)}`}
          {`, then ${alert.direction === 'below' ? 'buy' : 'sell'} ${formatUsd(alert.usd)}`}
        </Txt>
      </Pressable>
      <View className="flex-row gap-2">
        {fired ? (
          <Button onPress={() => rearmAlert(alert.id)} size="sm" variant="secondary">
            Set again
          </Button>
        ) : null}
        <Button onPress={() => removeAlert(alert.id)} size="sm" variant="ghost">
          Delete
        </Button>
      </View>
    </View>
  )
}
