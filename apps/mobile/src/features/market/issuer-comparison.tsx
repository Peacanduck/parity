import {
  formatCompactUsd,
  formatPct,
  formatUnits,
  formatUsd,
  type AssetType,
  type IssuerRow,
  type Side,
  type TradeSize,
} from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'

import { ParityStrip } from '@/features/market/parity-strip'
import { api } from '@/lib/api'
import { DataSource, Notice, Segmented, Txt } from '@/ui'

const AMOUNTS = [10, 50, 100, 500]
/** Below this, pool size says nothing about a trade that a market maker is quoting directly. */
const THIN_POOL_USD = 10_000

const STATUS_NOTE: Partial<Record<IssuerRow['status'], string>> = {
  unverified: 'Price is too far from the market to trust, so it isn’t ranked.',
  not_comparable: 'This issuer sets its own units, so it can’t be compared per share.',
  approval_required: 'The issuer must approve your wallet before you can hold this token.',
  paused: 'The issuer has paused this token.',
  no_quote: 'No one is quoting this token at this size right now.',
}

export function unitName(type: AssetType, count = 1) {
  if (type === 'commodity') return count === 1 ? 'ounce' : 'ounces'
  return count === 1 ? 'share' : 'shares'
}

export function useComparison(assetId: string, side: Side, size: TradeSize) {
  return useQuery({
    placeholderData: (previous) => previous,
    queryFn: () => api.compare(assetId, side, size),
    queryKey: ['compare', assetId, side, size],
    refetchInterval: 20_000,
    staleTime: 8_000,
  })
}

/** Explains the gap between what a token is listed at and what a share costs. */
function tokenNote(row: IssuerRow, type: AssetType) {
  if (row.pricePerToken === null) return null
  const symbol = row.symbol.toUpperCase()
  const units = row.unitsPerToken
  if (units === null || row.truePrice === null) return `1 ${symbol} costs ${formatUsd(row.pricePerToken)}`
  if (Math.abs(units - 1) < 0.0005) return `1 ${symbol} = 1 ${unitName(type)}`
  return `1 ${symbol} costs ${formatUsd(row.pricePerToken)} and holds ${formatUnits(Number(units.toPrecision(5)))} ${unitName(type, units)}`
}

export function IssuerComparison({ assetId, type }: { assetId: string; type: AssetType }) {
  const router = useRouter()
  const [side, setSide] = useState<Side>('buy')
  const [usd, setUsd] = useState(100)
  const { data, error, isFetching, isPlaceholderData, refetch } = useComparison(assetId, side, { usd })
  const ranked = data?.rows.filter((row) => row.status === 'tradable') ?? []
  const spread =
    ranked.length > 1
      ? Math.abs((ranked[ranked.length - 1]!.truePrice ?? 0) / (ranked[0]!.truePrice ?? 1) - 1) * 100
      : null

  function openTrade(row: IssuerRow) {
    router.push({ params: { id: assetId, mint: row.mint, side, usd: String(usd) }, pathname: '/trade/[id]' })
  }

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between">
        <Txt className="text-xl font-bold">Price per {unitName(type)}</Txt>
        {isFetching ? <ActivityIndicator size="small" /> : null}
      </View>

      <View className="gap-2">
        <Segmented
          label="Buy or sell"
          onChange={setSide}
          options={[
            { label: 'Buying', value: 'buy' },
            { label: 'Selling', value: 'sell' },
          ]}
          value={side}
        />
        <Segmented
          label="Trade size"
          onChange={setUsd}
          options={AMOUNTS.map((value) => ({ label: `$${value}`, value }))}
          value={usd}
        />
      </View>

      {error && !data ? (
        <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
          {error.message}
        </Notice>
      ) : null}

      {!data && !error ? (
        <View className="h-48 items-center justify-center rounded-lg bg-surface">
          <Txt className="text-sm text-muted">Getting live quotes from each issuer</Txt>
        </View>
      ) : null}

      {data ? (
        <View className={cn('gap-4', isPlaceholderData && 'opacity-50')}>
          <ParityStrip comparison={data} />
          <View className="overflow-hidden rounded-lg bg-surface">
            {data.rows.map((row, index) => {
              const best = row.mint === data.bestMint
              const note = STATUS_NOTE[row.status]
              const canOpen = row.status === 'tradable' && !isPlaceholderData
              return (
                <Pressable
                  accessibilityHint={canOpen ? 'Opens the trade screen' : undefined}
                  accessibilityRole="button"
                  className={cn(
                    'gap-1 p-4',
                    index > 0 && 'border-t border-border',
                    canOpen && 'active:bg-surface-secondary',
                  )}
                  disabled={!canOpen}
                  key={row.mint}
                  onPress={() => openTrade(row)}
                >
                  <View className="flex-row items-center justify-between gap-3">
                    <View className="flex-1 flex-row flex-wrap items-center gap-2">
                      <Txt className="font-semibold">{row.issuerName}</Txt>
                      {best ? (
                        <View className="rounded-sm bg-warning px-2 py-0.5">
                          <Txt className="text-xs font-semibold text-warning-foreground">
                            {side === 'buy' ? 'Lowest price' : 'Highest price'}
                          </Txt>
                        </View>
                      ) : null}
                    </View>
                    <Txt className={cn('text-lg font-bold', row.status !== 'tradable' && 'text-muted')}>
                      {formatUsd(row.truePrice)}
                    </Txt>
                  </View>
                  <View className="flex-row justify-between gap-3">
                    <Txt className="flex-1 text-sm text-muted">{tokenNote(row, type) ?? row.symbol.toUpperCase()}</Txt>
                    {row.status === 'tradable' ? (
                      <Txt className="text-sm text-muted">{formatPct(row.premiumPct)} vs market</Txt>
                    ) : null}
                  </View>
                  {note ? <Txt className="text-sm text-muted">{note}</Txt> : null}
                  <Txt className="text-xs text-muted">
                    {row.status === 'tradable' && row.router === 'jupiterz' && (row.liquidityUsd ?? 0) < THIN_POOL_USD
                      ? 'Filled by a market maker, not a pool'
                      : `${formatCompactUsd(row.liquidityUsd)} in pools, ${formatCompactUsd(row.volume24hUsd)} traded today`}
                  </Txt>
                </Pressable>
              )
            })}
          </View>
          {spread !== null && spread >= 0.01 ? (
            <Txt className="text-sm text-muted">
              The same {unitName(type)} costs up to {spread.toFixed(2)}% {side === 'buy' ? 'more' : 'less'} depending on
              the issuer.
            </Txt>
          ) : null}
          <DataSource market onchain quotes />
        </View>
      ) : null}
    </View>
  )
}
