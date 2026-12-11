import { formatPct, formatUsd, type AssetSummary } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { useDeferredValue, useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { api } from '@/lib/api'
import { AssetIcon, changeClass, DataSource, Notice, Segmented, Txt } from '@/ui'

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

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="gap-3 px-4 pb-3 pt-4">
        <Txt className="text-3xl font-bold">Parity</Txt>
        <TextInput
          accessibilityLabel="Search stocks, ETFs and metals"
          autoCapitalize="none"
          autoCorrect={false}
          className="min-h-12 rounded-lg bg-surface px-4 font-sans text-base text-foreground"
          clearButtonMode="while-editing"
          onChangeText={setSearch}
          placeholder="Search stocks, ETFs and metals"
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          value={search}
        />
        <Segmented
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
        <View className="flex-1 items-center justify-center gap-3">
          <ActivityIndicator />
          <Txt className="text-sm text-muted">Loading prices</Txt>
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
        'flex-row items-center gap-3 bg-surface px-4 py-3 active:bg-surface-secondary',
        first ? 'rounded-t-lg' : 'border-t border-border',
        last && 'rounded-b-lg',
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
          {asset.solanaIssuers > 1 ? `, ${asset.solanaIssuers} issuers` : ''}
        </Txt>
      </View>
      <View className="items-end">
        <Txt className="font-semibold">{formatUsd(asset.price)}</Txt>
        <Txt className={cn('text-sm', changeClass(asset.change24hPct))}>{formatPct(asset.change24hPct)}</Txt>
      </View>
    </Pressable>
  )
}
