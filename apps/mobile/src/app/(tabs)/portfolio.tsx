import { formatPct, formatUnits, formatUsd, type Position } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { usePracticePositions, type PracticePosition } from '@/features/trade/practice-store'
import { useWallet } from '@/features/wallet/data-access/use-wallet'
import { WalletUiConnect } from '@/features/wallet/ui/wallet-ui-connect'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { api } from '@/lib/api'
import {
  AssetIcon,
  Card,
  ChangePill,
  changeClass,
  DataSource,
  LegalLinks,
  Notice,
  SectionTitle,
  Skeleton,
  Txt,
} from '@/ui'

export default function PortfolioScreen() {
  const insets = useSafeAreaInsets()
  const wallet = useWallet()
  const address = wallet.account?.address
  const { data, error, isRefetching, refetch } = useQuery({
    enabled: !!address,
    queryFn: () => api.portfolio(address!),
    queryKey: ['portfolio', address],
    refetchInterval: 60_000,
  })
  const practice = usePracticePositions(address)

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-4 pb-10"
      contentContainerStyle={{ paddingTop: insets.top + 16 }}
      refreshControl={
        address ? <RefreshControl onRefresh={() => void refetch()} refreshing={isRefetching} /> : undefined
      }
    >
      <Txt className="text-2xl font-bold">Portfolio</Txt>

      {!wallet.account ? (
        <Card className="gap-4 p-5">
          <Txt className="text-lg font-semibold">See what you own in real shares</Txt>
          <Txt className="text-muted">
            Connect a Solana wallet to add up the same stock across issuers, and to place practice or real trades.
          </Txt>
          <WalletUiConnect wallet={wallet} />
        </Card>
      ) : (
        <>
          <WalletFeatureAccount account={wallet.account} disconnect={wallet.disconnect} />
          {error && !data ? (
            <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
              {error.message}
            </Notice>
          ) : null}
          {!data && !error ? (
            <View accessibilityLabel="Loading your portfolio" className="gap-3">
              <Skeleton className="h-28 w-full rounded-2xl" />
              <Skeleton className="h-40 w-full rounded-2xl" />
            </View>
          ) : null}
          {data ? (
            <View className="gap-4">
              <Card className="gap-1 p-5">
                <Txt className="text-sm text-muted">Tokenized assets</Txt>
                <Txt className="text-4xl font-bold">{formatUsd(data.totalUsd)}</Txt>
                {data.positions.length ? (
                  <Txt className="text-sm text-muted">
                    {data.positions.length === 1 ? '1 holding' : `${data.positions.length} holdings`}, valued in real
                    shares
                  </Txt>
                ) : null}
              </Card>
              {data.positions.length ? (
                <Card className="overflow-hidden">
                  {data.positions.map((position, index) => (
                    <PositionRow first={index === 0} key={position.assetId} position={position} />
                  ))}
                </Card>
              ) : (
                <Notice>No tokenized stocks, ETFs or metals in this wallet yet. Find one in Discover.</Notice>
              )}
              <View className="gap-3">
                <SectionTitle>Ready to spend</SectionTitle>
                <Card>
                  {data.cash.map((item, index) => (
                    <View
                      className={cn('flex-row justify-between px-4 py-3', index > 0 && 'border-t border-border')}
                      key={item.symbol}
                    >
                      <Txt className="text-sm">
                        {formatUnits(item.amount)} <Txt className="text-sm text-muted">{item.symbol}</Txt>
                      </Txt>
                      <Txt className="text-sm font-medium">{formatUsd(item.valueUsd)}</Txt>
                    </View>
                  ))}
                </Card>
              </View>
              <DataSource market onchain />
            </View>
          ) : null}
          {practice.length ? <PracticeSection positions={practice} /> : null}
        </>
      )}
      <LegalLinks />
    </ScrollView>
  )
}

function PositionRow({ first, position }: { first: boolean; position: Position }) {
  const router = useRouter()
  const issuers = new Set(position.holdings.map((holding) => holding.issuerId)).size
  return (
    <Pressable
      accessibilityRole="button"
      className={cn('flex-row items-center gap-3 p-4 active:bg-surface-secondary', !first && 'border-t border-border')}
      onPress={() => router.push({ params: { id: position.assetId }, pathname: '/asset/[id]' })}
    >
      <AssetIcon image={position.image} symbol={position.symbol} />
      <View className="flex-1">
        <Txt className="font-semibold">{position.name}</Txt>
        <Txt className="text-sm text-muted">
          {position.units === null
            ? 'Pre-IPO tokens'
            : `${formatUnits(position.units)} ${position.symbol.toUpperCase()}`}
          {issuers > 1 ? ` across ${issuers} issuers` : `, ${position.holdings[0]?.issuerName}`}
        </Txt>
      </View>
      <View className="items-end gap-1">
        <Txt className="font-semibold">{formatUsd(position.valueUsd)}</Txt>
        <ChangePill value={position.change24hPct} />
      </View>
    </Pressable>
  )
}

function PracticeSection({ positions }: { positions: PracticePosition[] }) {
  const router = useRouter()
  const { data: assets } = useQuery({ queryFn: api.assets, queryKey: ['assets'], staleTime: 30_000 })
  return (
    <View className="gap-2">
      <SectionTitle>Practice trades</SectionTitle>
      <Txt className="text-sm text-muted">Not real holdings. Saved on this phone only.</Txt>
      <View className="overflow-hidden rounded-2xl border border-dashed border-border">
        {positions.map((position, index) => {
          const price = assets?.find((asset) => asset.id === position.assetId)?.price ?? null
          const value = price === null ? null : price * position.units
          const gain = value === null || position.costUsd <= 0 ? null : (value / position.costUsd - 1) * 100
          return (
            <Pressable
              accessibilityRole="button"
              className={cn('flex-row items-center justify-between p-4', index > 0 && 'border-t border-border')}
              key={position.assetId}
              onPress={() => router.push({ params: { id: position.assetId }, pathname: '/asset/[id]' })}
            >
              <Txt className="font-semibold">
                {formatUnits(position.units)} {position.symbol.toUpperCase()}
              </Txt>
              <View className="items-end">
                <Txt className="font-semibold">{formatUsd(value)}</Txt>
                <Txt className={cn('text-sm', changeClass(gain))}>{formatPct(gain)}</Txt>
              </View>
            </Pressable>
          )
        })}
      </View>
      <DataSource market />
    </View>
  )
}
