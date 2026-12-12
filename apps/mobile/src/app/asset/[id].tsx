import { formatCompactUsd, formatPct, formatUsd } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { ActivityIndicator, ScrollView, View } from 'react-native'

import { IssuerComparison } from '@/features/market/issuer-comparison'
import { PriceChart } from '@/features/market/price-chart'
import { api } from '@/lib/api'
import { AssetIcon, changeClass, Notice, Txt } from '@/ui'

export default function AssetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const {
    data: asset,
    error,
    refetch,
  } = useQuery({
    queryFn: () => api.asset(id),
    queryKey: ['asset', id],
    refetchInterval: 30_000,
  })

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-8 px-4 pb-12 pt-2">
      <Stack.Screen options={{ title: asset?.symbol.toUpperCase() ?? '' }} />
      {error && !asset ? (
        <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
          {error.message}
        </Notice>
      ) : null}
      {!asset && !error ? <ActivityIndicator className="mt-16" /> : null}
      {asset ? (
        <>
          <View className="gap-4">
            <View className="flex-row items-center gap-3">
              <AssetIcon image={asset.image} size={48} symbol={asset.symbol} />
              <Txt className="flex-1 text-2xl font-bold">{asset.name}</Txt>
            </View>
            <View>
              <View className="flex-row items-baseline gap-3">
                <Txt className="text-4xl font-bold">{formatUsd(asset.price)}</Txt>
                <Txt className={cn('font-semibold', changeClass(asset.change24hPct))}>
                  {formatPct(asset.change24hPct)}
                </Txt>
              </View>
              <Txt className="text-sm text-muted">
                Average across tokenized markets, {formatCompactUsd(asset.volume24hUsd)} traded today
              </Txt>
            </View>
          </View>
          <Button
            onPress={() => router.push({ params: { id: asset.id }, pathname: '/alert/[id]' })}
            variant="secondary"
          >
            Set price alert
          </Button>
          <IssuerComparison assetId={asset.id} type={asset.type} />
          <View className="gap-2">
            <Txt className="text-xl font-bold">Price history</Txt>
            <PriceChart assetId={asset.id} />
          </View>
        </>
      ) : null}
    </ScrollView>
  )
}
