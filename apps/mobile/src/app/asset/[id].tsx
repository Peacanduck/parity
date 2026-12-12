import Ionicons from '@expo/vector-icons/Ionicons'
import { formatCompactUsd, formatUsd, type AssetType } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Pressable, ScrollView, View } from 'react-native'

import { IssuerComparison } from '@/features/market/issuer-comparison'
import { PriceChart } from '@/features/market/price-chart'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { api } from '@/lib/api'
import { AssetIcon, Card, ChangePill, Notice, SectionTitle, Skeleton, Txt } from '@/ui'

const TYPE_LABEL: Record<AssetType, string> = { commodity: 'Metal', etf: 'ETF', stock: 'Stock' }

export default function AssetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { colors } = useTheme()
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
      <Stack.Screen
        options={{
          headerRight: asset
            ? () => (
                <Pressable
                  accessibilityLabel="Set price alert"
                  accessibilityRole="button"
                  className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:bg-surface-secondary"
                  hitSlop={6}
                  onPress={() => router.push({ params: { id: asset.id }, pathname: '/alert/[id]' })}
                >
                  <Ionicons color={colors.foreground} name="notifications-outline" size={18} />
                </Pressable>
              )
            : undefined,
          title: '',
        }}
      />
      {error && !asset ? (
        <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
          {error.message}
        </Notice>
      ) : null}
      {!asset && !error ? <HeaderSkeleton /> : null}
      {asset ? (
        <>
          <View className="gap-4">
            <View className="flex-row items-center gap-3">
              <AssetIcon image={asset.image} size={48} symbol={asset.symbol} />
              <View className="flex-1">
                <Txt className="text-2xl font-bold" numberOfLines={2}>
                  {asset.name}
                </Txt>
                <Txt className="text-sm text-muted">
                  {asset.symbol.toUpperCase()} · {TYPE_LABEL[asset.type]}
                </Txt>
              </View>
            </View>
            <View className="gap-1">
              <View className="flex-row items-center gap-3">
                <Txt className="text-4xl font-bold">{formatUsd(asset.price)}</Txt>
                <ChangePill large value={asset.change24hPct} />
              </View>
              <Txt className="text-sm text-muted">
                Average across tokenized markets · {formatCompactUsd(asset.volume24hUsd)} traded today
              </Txt>
            </View>
          </View>
          <IssuerComparison assetId={asset.id} type={asset.type} />
          <View className="gap-3">
            <SectionTitle>Price history</SectionTitle>
            <Card className="p-3">
              <PriceChart assetId={asset.id} />
            </Card>
          </View>
        </>
      ) : null}
    </ScrollView>
  )
}

function HeaderSkeleton() {
  return (
    <View accessibilityLabel="Loading" className="gap-4">
      <View className="flex-row items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-full" />
        <View className="gap-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-3 w-24" />
        </View>
      </View>
      <Skeleton className="h-10 w-48" />
      <Skeleton className="mt-6 h-48 w-full rounded-2xl" />
    </View>
  )
}
