import { formatPct, formatUsd, isTradeValue, type PriceAlert } from '@parity/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { useState } from 'react'
import { ActivityIndicator, ScrollView, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { addAlert, useAlerts } from '@/features/alerts/alert-store'
import { allowNotifications } from '@/features/alerts/check-alerts'
import { useAlertSlots } from '@/features/alerts/use-alert-slots'
import { api } from '@/lib/api'
import { DataSource, Notice, Segmented, Txt } from '@/ui'

type Direction = PriceAlert['direction']

/** A starting target a little away from today's price, in the direction chosen. */
const suggest = (price: number, direction: Direction) =>
  (Math.round(price * (direction === 'below' ? 0.98 : 1.02) * 100) / 100).toFixed(2)

const clean = (typed: string) => typed.replace(',', '.').replace(/[^0-9.]/g, '')

export default function NewAlertScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const alerts = useAlerts()
  const { slots } = useAlertSlots()
  const { data: asset } = useQuery({ queryFn: () => api.asset(id), queryKey: ['asset', id] })

  const [direction, setDirection] = useState<Direction>('below')
  const [target, setTarget] = useState<string | null>(null)
  const [usd, setUsd] = useState('50')

  const save = useMutation({
    mutationFn: async () => {
      if (!asset) return
      // Saved even if notifications are refused: the Alerts tab still shows when one is met.
      const allowed = await allowNotifications()
      addAlert({
        assetId: asset.id,
        direction,
        name: asset.name,
        symbol: asset.symbol,
        target: Number(targetText),
        usd: Number(usd),
      })
      return allowed
    },
    onSuccess: (allowed) => {
      if (allowed !== false) router.replace('/alerts')
    },
  })

  if (!asset) return <ActivityIndicator className="mt-16" />

  const price = asset.price
  const targetText = target ?? (price ? suggest(price, direction) : '')
  const targetValue = Number(targetText)
  const distance = price && targetValue > 0 ? (targetValue / price - 1) * 100 : null
  const metAlready =
    price !== null && targetValue > 0 && (direction === 'below' ? price <= targetValue : price >= targetValue)
  const full = alerts.length >= slots
  const valid = targetValue > 0 && isTradeValue(Number(usd)) && !full

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-4 pt-2"
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-1">
        <Txt className="text-2xl font-bold">{asset.name}</Txt>
        <Txt className="text-muted">Now {formatUsd(price)}, the average across tokenized markets</Txt>
      </View>

      <View className="gap-2">
        <Txt className="text-sm text-muted">Tell me when the price</Txt>
        <Segmented<Direction>
          label="Direction"
          onChange={(next) => {
            setDirection(next)
            setTarget(null)
          }}
          options={[
            { label: 'Falls to', value: 'below' },
            { label: 'Rises to', value: 'above' },
          ]}
          value={direction}
        />
        <View className="flex-row items-center rounded-2xl border border-border bg-surface px-4">
          <Txt className="text-4xl font-bold">$</Txt>
          <TextInput
            accessibilityLabel="Target price in US dollars"
            className="min-h-16 flex-1 font-bold text-4xl text-foreground"
            inputMode="decimal"
            maxLength={10}
            onChangeText={(typed) => setTarget(clean(typed))}
            value={targetText}
          />
        </View>
        {distance !== null ? (
          <Txt className="text-sm text-muted">
            {metAlready
              ? 'Today’s price is already past this, so it will go off at the next check.'
              : `${formatPct(distance)} from today’s price`}
          </Txt>
        ) : null}
      </View>

      <View className="gap-2">
        <Txt className="text-sm text-muted">Then open a {direction === 'below' ? 'buy' : 'sale'} of</Txt>
        <View className="flex-row items-center rounded-2xl border border-border bg-surface px-4">
          <Txt className="text-2xl font-bold">$</Txt>
          <TextInput
            accessibilityLabel="Trade amount in US dollars"
            className="min-h-14 flex-1 font-bold text-2xl text-foreground"
            inputMode="decimal"
            maxLength={8}
            onChangeText={(typed) => setUsd(clean(typed))}
            value={usd}
          />
        </View>
        <Txt className="text-sm text-muted">
          Nothing is traded by itself. The alert opens the trade, and you approve it in your wallet.
        </Txt>
      </View>

      {full ? <Notice>You are using all {slots} alerts. Delete one in the Alerts tab to set another.</Notice> : null}
      {save.data === false ? (
        <Notice tone="danger">
          Alert saved, but notifications are off for Parity. Turn them on in Android settings, or check the Alerts tab.
        </Notice>
      ) : null}
      <Button isDisabled={!valid || save.isPending} onPress={() => save.mutate()} size="lg">
        Set alert
      </Button>
      <DataSource market />
    </ScrollView>
  )
}
