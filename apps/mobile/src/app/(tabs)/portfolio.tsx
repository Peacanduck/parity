import { formatPct, formatUnits, formatUsd, type Position } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { usePracticePositions, type PracticePosition } from '@/features/trade/practice-store'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { api } from '@/lib/api'
import { AssetIcon, changeClass, DataSource, Notice, Txt } from '@/ui'

export default function PortfolioScreen() {
  const insets = useSafeAreaInsets()
  const wallet = useMobileWallet()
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
      <Txt className="text-3xl font-bold">Portfolio</Txt>

      {!wallet.account ? (
        <View className="gap-4 rounded-lg bg-surface p-5">
          <Txt className="text-lg font-semibold">See what you own in real shares</Txt>
          <Txt className="text-muted">
            Connect a Solana wallet to add up the same stock across issuers, and to place practice or real trades.
          </Txt>
          <WalletUiConnectButton connect={wallet.connect} size="lg">
            Connect wallet
          </WalletUiConnectButton>
        </View>
      ) : (
        <>
          <WalletFeatureAccount account={wallet.account} disconnect={wallet.disconnect} />
          {error && !data ? (
            <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
              {error.message}
            </Notice>
          ) : null}
          {!data && !error ? <ActivityIndicator /> : null}
          {data ? (
            <View className="gap-4">
              <View>
                <Txt className="text-sm text-muted">Tokenized assets</Txt>
                <Txt className="text-4xl font-bold">{formatUsd(data.totalUsd)}</Txt>
              </View>
              {data.positions.length ? (
                <View className="overflow-hidden rounded-lg bg-surface">
                  {data.positions.map((position, index) => (
                    <PositionRow first={index === 0} key={position.assetId} position={position} />
                  ))}
                </View>
              ) : (
                <Notice>No tokenized stocks, ETFs or metals in this wallet yet. Find one in Discover.</Notice>
              )}
              <View className="gap-2">
                <Txt className="font-semibold">Ready to spend</Txt>
                {data.cash.map((item) => (
                  <View className="flex-row justify-between" key={item.symbol}>
                    <Txt className="text-sm text-muted">
                      {formatUnits(item.amount)} {item.symbol}
                    </Txt>
                    <Txt className="text-sm">{formatUsd(item.valueUsd)}</Txt>
                  </View>
                ))}
              </View>
              <DataSource market onchain />
            </View>
          ) : null}
          {practice.length ? <PracticeSection positions={practice} /> : null}
        </>
      )}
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
      <View className="items-end">
        <Txt className="font-semibold">{formatUsd(position.valueUsd)}</Txt>
        <Txt className={cn('text-sm', changeClass(position.change24hPct))}>{formatPct(position.change24hPct)}</Txt>
      </View>
    </Pressable>
  )
}

function PracticeSection({ positions }: { positions: PracticePosition[] }) {
  const router = useRouter()
  const { data: assets } = useQuery({ queryFn: api.assets, queryKey: ['assets'], staleTime: 30_000 })
  return (
    <View className="gap-2">
      <Txt className="text-xl font-bold">Practice trades</Txt>
      <Txt className="text-sm text-muted">Not real holdings. Saved on this phone only.</Txt>
      <View className="overflow-hidden rounded-lg border border-border">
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
