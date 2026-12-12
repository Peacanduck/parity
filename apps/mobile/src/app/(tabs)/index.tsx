import Ionicons from '@expo/vector-icons/Ionicons'
import { formatUsd, type AssetSummary } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { useDeferredValue, useMemo, useState } from 'react'
import { FlatList, Pressable, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { api } from '@/lib/api'
import { AssetIcon, BrandMark, Card, ChangePill, DataSource, Notice, Pills, Skeleton, Txt } from '@/ui'

type Filter = 'all' | 'commodity' | 'etf' | 'stock'

export default function DiscoverScreen() {
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const deferredSearch = useDeferredValue(search)
  const { data, error, isRefetching, refetch } = useQuery({
    queryFn: api.assets,
    queryKey: ['assets'],
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  const assets = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase()
    const matches = (data ?? []).filter(
      (asset) =>
        (filter === 'all' || asset.type === filter) &&
        (!query || asset.symbol.toLowerCase().includes(query) || asset.name.toLowerCase().includes(query)),
    )
    if (!query) return matches
    // Someone typing a ticker wants that ticker first.
    const score = (asset: AssetSummary) =>
      asset.symbol.toLowerCase() === query ? 0 : asset.symbol.toLowerCase().startsWith(query) ? 1 : 2
    return matches.sort((a, b) => score(a) - score(b))
  }, [data, deferredSearch, filter])
  const multiIssuer = useMemo(() => (data ?? []).filter((asset) => asset.solanaIssuers > 1).length, [data])

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="gap-4 px-4 pb-3 pt-4">
        <View className="flex-row items-center gap-3">
          <BrandMark />
          <Txt className="text-2xl font-bold">Parity</Txt>
        </View>
        {!search ? (
          <Card className="gap-3 p-4">
            <Txt className="text-sm text-muted">The real price per share, across every issuer</Txt>
            <View className="flex-row gap-8">
              <Stat label="assets on Solana" value={data ? String(data.length) : null} />
              <Stat label="with 2 or more issuers" value={data ? String(multiIssuer) : null} />
            </View>
          </Card>
        ) : null}
        <View className="min-h-12 flex-row items-center gap-2 rounded-2xl border border-border bg-surface px-4">
          <Ionicons color={colors.muted} name="search" size={18} />
          <TextInput
            accessibilityLabel="Search stocks, ETFs and metals"
            autoCapitalize="none"
            autoCorrect={false}
            className="min-h-12 flex-1 font-sans text-base text-foreground"
            clearButtonMode="while-editing"
            onChangeText={setSearch}
            placeholder="Search stocks, ETFs and metals"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            value={search}
          />
        </View>
        <Pills
          label="Asset type"
          onChange={setFilter}
          options={[
            { label: 'All', value: 'all' },
            { label: 'Stocks', value: 'stock' },
            { label: 'ETFs', value: 'etf' },
            { label: 'Metals', value: 'commodity' },
          ]}
          value={filter}
        />
        <DataSource market />
      </View>

      {error && !data ? (
        <View className="px-4">
          <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
            {error.message}
          </Notice>
        </View>
      ) : !data ? (
        <View accessibilityLabel="Loading prices" className="px-4">
          <Card>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <View
                className={cn('flex-row items-center gap-3 p-4', index > 0 && 'border-t border-border')}
                key={index}
              >
                <Skeleton className="h-10 w-10 rounded-full" />
                <View className="flex-1 gap-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-20" />
                </View>
                <Skeleton className="h-4 w-16" />
              </View>
            ))}
          </Card>
        </View>
      ) : (
        <FlatList
          contentContainerClassName="px-4 pb-6"
          data={assets}
          initialNumToRender={12}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(asset) => asset.id}
          ListEmptyComponent={
            <Notice>Nothing on Solana matches “{search.trim()}”. Try a ticker like NVDA or a company name.</Notice>
          }
          onRefresh={() => void refetch()}
          refreshing={isRefetching}
          renderItem={({ index, item }) => (
            <AssetRow asset={item} first={index === 0} last={index === assets.length - 1} />
          )}
        />
      )}
    </View>
  )
}

function AssetRow({ asset, first, last }: { asset: AssetSummary; first: boolean; last: boolean }) {
  const router = useRouter()
  return (
    <Pressable
      accessibilityRole="button"
      className={cn(
        'flex-row items-center gap-3 border-x border-border bg-surface px-4 py-3.5 active:bg-surface-secondary',
        first ? 'rounded-t-2xl border-t' : 'border-t',
        last && 'rounded-b-2xl border-b',
      )}
      onPress={() => router.push({ params: { id: asset.id }, pathname: '/asset/[id]' })}
    >
      <AssetIcon image={asset.image} symbol={asset.symbol} />
      <View className="flex-1">
        <Txt className="font-semibold" numberOfLines={1}>
          {asset.name}
        </Txt>
        <Txt className="text-sm text-muted">
          {asset.symbol.toUpperCase()}
          {asset.solanaIssuers > 1 ? ` · ${asset.solanaIssuers} issuers` : ''}
        </Txt>
      </View>
      <View className="items-end gap-1">
        <Txt className="font-semibold">{formatUsd(asset.price)}</Txt>
        <ChangePill value={asset.change24hPct} />
      </View>
    </Pressable>
  )
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <View className="gap-1">
      {value ? <Txt className="text-2xl font-bold">{value}</Txt> : <Skeleton className="h-7 w-14" />}
      <Txt className="text-xs text-muted">{label}</Txt>
    </View>
  )
}
