import { formatPct, formatUnits, formatUsd, type Side } from '@parity/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { useState } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, TextInput, View } from 'react-native'
import { useMMKVBoolean, useMMKVString } from 'react-native-mmkv'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { unitName, useComparison } from '@/features/market/issuer-comparison'
import { practiceTrade, realTrade, type TradeResult } from '@/features/trade/execute-trade'
import { usePracticePositions } from '@/features/trade/practice-store'
import { useWallet } from '@/features/wallet/data-access/use-wallet'
import { isNoWallet, isWalletCancel } from '@/features/wallet/util/wallet-errors'
import { api, type PayToken } from '@/lib/api'
import { storage } from '@/lib/storage'
import { DataSource, Notice, Segmented, Txt } from '@/ui'

type Mode = 'practice' | 'real'
const PRESETS = ['10', '50', '100', '500']

export default function TradeScreen() {
  const params = useLocalSearchParams<{ id: string; mint: string; side?: Side; usd?: string }>()
  const side: Side = params.side === 'sell' ? 'sell' : 'buy'
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const wallet = useWallet()
  const address = wallet.account?.address

  const [amount, setAmount] = useState(params.usd ?? '100')
  const [payWith, setPayWith] = useState<PayToken>('USDC')
  // Practice until the user chooses otherwise, so nobody spends money by accident.
  const [storedMode, setMode] = useMMKVString('trade-mode', storage)
  const [eligible, setEligible] = useMMKVBoolean('eligibility-confirmed', storage)

  const usd = Number(amount)
  const validAmount = Number.isFinite(usd) && usd >= 1 && usd <= 10_000
  // Only finished amounts are quoted, so typing doesn't burn through the shared quote limit.
  const [quotedUsd, setQuotedUsd] = useState(validAmount ? usd : 100)
  const { data: asset } = useQuery({ queryFn: () => api.asset(params.id), queryKey: ['asset', params.id] })
  const { data: comparison, error: quoteError, isPlaceholderData, refetch } = useComparison(params.id, side, quotedUsd)
  const { data: portfolio } = useQuery({
    enabled: !!address,
    queryFn: () => api.portfolio(address!),
    queryKey: ['portfolio', address],
  })
  const practiceHeld = usePracticePositions(address).find((position) => position.assetId === params.id)?.units ?? 0

  const row = comparison?.rows.find((item) => item.mint === params.mint)
  const best = comparison?.rows.find((item) => item.mint === comparison.bestMint)
  const access = comparison?.access[params.mint]
  const mode: Mode = storedMode === 'real' && access?.allowed ? 'real' : 'practice'
  const holding = portfolio?.positions
    .flatMap((position) => position.holdings)
    .find((item) => item.mint === params.mint)
  const symbol = asset?.symbol.toUpperCase() ?? ''
  const quoteReady = row?.status === 'tradable' && !isPlaceholderData && quotedUsd === usd

  const trade = useMutation({
    mutationFn: async (): Promise<TradeResult> => {
      if (!address || !row?.units || !row.tokenAmountRaw) throw new Error('Wait for a live price, then try again.')
      if (mode === 'practice') {
        return practiceTrade({ address, mint: row.mint, side, signMessage: wallet.signMessage, usd })
      }
      // Selling "all" can round a hair above the balance, so never ask for more than is held.
      const sellRaw =
        side === 'sell' && holding
          ? BigInt(row.tokenAmountRaw) > BigInt(holding.tokenAmountRaw)
            ? holding.tokenAmountRaw
            : row.tokenAmountRaw
          : undefined
      return realTrade({
        address,
        expectedUnits: row.units,
        mint: row.mint,
        payWith,
        side,
        signTransaction: wallet.signTransaction,
        tokenAmountRaw: sellRaw,
        usd: side === 'buy' ? usd : undefined,
      })
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['portfolio'] }),
  })
  const connect = useMutation({ mutationFn: () => wallet.connect() })

  if (trade.data && asset) return <TradeDone result={trade.data} symbol={symbol} unit={unitName(asset.type, 2)} />

  const heldUnits = mode === 'practice' ? practiceHeld : (holding?.units ?? 0)
  const notEnoughToSell = side === 'sell' && !!address && !!row?.units && heldUnits < row.units * 0.999
  // Jupiter can build an order the wallet can't pay for, so check before asking for a signature.
  const cash = portfolio?.cash.find((item) => item.symbol === payWith)
  const notEnoughCash =
    mode === 'real' && side === 'buy' && validAmount && cash?.valueUsd != null && cash.valueUsd < usd
  const verb = side === 'buy' ? 'Buy' : 'Sell'
  const actionError = trade.error ?? connect.error

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-4 pt-2"
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: `${verb} ${symbol}` }} />

      <View className="gap-2">
        <Txt className="text-sm text-muted">{side === 'buy' ? 'Spend' : 'Sell about'}</Txt>
        <View className="flex-row items-center rounded-lg bg-surface px-4">
          <Txt className="text-4xl font-bold">$</Txt>
          <TextInput
            accessibilityLabel="Amount in US dollars"
            className="min-h-16 flex-1 font-bold text-4xl text-foreground"
            inputMode="decimal"
            maxLength={8}
            onBlur={() => validAmount && setQuotedUsd(usd)}
            onChangeText={(text) => setAmount(text.replace(',', '.').replace(/[^0-9.]/g, ''))}
            onSubmitEditing={() => validAmount && setQuotedUsd(usd)}
            returnKeyType="done"
            value={amount}
          />
        </View>
        <View className="flex-row gap-2">
          {PRESETS.map((preset) => (
            <Pressable
              accessibilityRole="button"
              className={cn(
                'min-h-11 flex-1 items-center justify-center rounded-md border border-border',
                amount === preset && 'border-foreground',
              )}
              key={preset}
              onPress={() => {
                setAmount(preset)
                setQuotedUsd(Number(preset))
              }}
            >
              <Txt className="text-sm font-medium">${preset}</Txt>
            </Pressable>
          ))}
        </View>
        {amount && !validAmount ? (
          <Txt className="text-sm text-danger">Enter an amount from $1 to $10,000.</Txt>
        ) : validAmount && quotedUsd !== usd ? (
          <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => setQuotedUsd(usd)}>
            <Txt className="text-sm font-semibold underline">Get price for {formatUsd(usd)}</Txt>
          </Pressable>
        ) : null}
      </View>

      {quoteError && !comparison ? (
        <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
          {quoteError.message}
        </Notice>
      ) : null}
      {!comparison && !quoteError ? <ActivityIndicator /> : null}

      {row && asset ? (
        <View className={cn('gap-3 rounded-lg bg-surface p-4', !quoteReady && 'opacity-50')}>
          <Line label={side === 'buy' ? 'You get' : 'You sell'} strong value={`${formatUnits(row.units)} ${symbol}`} />
          <Line label={`Price per ${unitName(asset.type)}`} strong value={formatUsd(row.truePrice)} />
          <Line label="Against market price" value={formatPct(row.premiumPct)} />
          <Line label="Issued by" value={row.issuerName} />
          <Line
            label="Token"
            value={`${row.symbol.toUpperCase()}, ${formatUnits(row.unitsPerToken)} ${unitName(asset.type, 2)} each`}
          />
          <Line label="Fees" value="Included in the price" />
        </View>
      ) : null}
      {row && best && formatUsd(best.truePrice) !== formatUsd(row.truePrice) && row.status === 'tradable' ? (
        <Txt className="text-sm text-muted">
          {best.issuerName} is {side === 'buy' ? 'cheaper' : 'paying more'} at this size: {formatUsd(best.truePrice)}{' '}
          per {asset ? unitName(asset.type) : 'share'}.
        </Txt>
      ) : null}
      {row && row.status !== 'tradable' ? <Notice>This token can’t be traded at this size right now.</Notice> : null}

      <View className="gap-2">
        <Segmented<Mode>
          label="Practice or real trade"
          onChange={setMode}
          options={[
            { label: 'Practice', value: 'practice' },
            { disabled: !access?.allowed, label: 'Real money', value: 'real' },
          ]}
          value={mode}
        />
        <Txt className="text-sm text-muted">
          {access && !access.allowed
            ? access.message
            : mode === 'practice'
              ? 'Uses the live price and your wallet’s signature. No money moves.'
              : 'Swaps on Solana through Jupiter. Your wallet asks you to approve it.'}
        </Txt>
      </View>

      {mode === 'real' ? (
        <View className="gap-4">
          <View className="gap-2">
            <Txt className="text-sm text-muted">{side === 'buy' ? 'Pay with' : 'Receive'}</Txt>
            <Segmented<PayToken>
              label={side === 'buy' ? 'Pay with' : 'Receive'}
              onChange={setPayWith}
              options={[
                { label: 'USDC', value: 'USDC' },
                { label: 'SOL', value: 'SOL' },
                { label: 'SKR', value: 'SKR' },
              ]}
              value={payWith}
            />
          </View>
          {!eligible ? (
            <Notice
              action={
                <Button onPress={() => setEligible(true)} variant="secondary">
                  I confirm
                </Button>
              }
            >
              Tokenized stocks are not offered everywhere. Confirm that you are not a US person, that you are allowed to
              buy them where you live, and that you understand you could lose money.
            </Notice>
          ) : null}
        </View>
      ) : null}

      {notEnoughToSell ? (
        <Notice>
          {heldUnits > 0
            ? `You have ${formatUnits(heldUnits)} ${symbol} to sell${mode === 'practice' ? ' in practice' : ' from this issuer'}. Enter a smaller amount.`
            : `You don’t have any ${symbol} to sell${mode === 'practice' ? ' in practice' : ' from this issuer'} yet.`}
        </Notice>
      ) : null}

      {notEnoughCash && cash ? (
        <Notice>
          This wallet has {formatUnits(cash.amount)} {payWith}, worth {formatUsd(cash.valueUsd)}. Add more, enter a
          smaller amount, or use Practice.
        </Notice>
      ) : null}

      {actionError ? (
        <Notice
          action={
            isNoWallet(actionError) ? (
              <Button
                onPress={() =>
                  void Linking.openURL('https://play.google.com/store/apps/details?id=com.solflare.mobile')
                }
              >
                Get Solflare
              </Button>
            ) : undefined
          }
          tone="danger"
        >
          {isNoWallet(actionError)
            ? 'No Solana wallet was found on this phone. Install one, then come back here.'
            : isWalletCancel(actionError)
              ? 'You closed the wallet without approving. Nothing happened.'
              : actionError.message}
        </Notice>
      ) : null}

      {!address ? (
        <Button isDisabled={connect.isPending} onPress={() => connect.mutate()} size="lg">
          {connect.isPending ? 'Opening your wallet' : 'Connect wallet'}
        </Button>
      ) : (
        <Button
          isDisabled={
            !quoteReady ||
            !validAmount ||
            trade.isPending ||
            notEnoughToSell ||
            notEnoughCash ||
            (mode === 'real' && !eligible)
          }
          onPress={() => trade.mutate()}
          size="lg"
        >
          {trade.isPending
            ? 'Approve in your wallet'
            : mode === 'practice'
              ? `Practice ${verb.toLowerCase()} ${formatUsd(usd)}`
              : `${verb} ${formatUsd(usd)} of ${symbol}`}
        </Button>
      )}
      <DataSource market quotes />
    </ScrollView>
  )
}

function Line({ label, strong, value }: { label: string; strong?: boolean; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-4">
      <Txt className="text-sm text-muted">{label}</Txt>
      <Txt className={cn('flex-1 text-right', strong ? 'text-lg font-bold' : 'text-sm')}>{value}</Txt>
    </View>
  )
}

function TradeDone({ result, symbol, unit }: { result: TradeResult; symbol: string; unit: string }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const practice = result.kind === 'practice'
  const side = practice ? result.quote.side : result.side
  const units = practice ? result.quote.units : result.units
  return (
    <View className="flex-1 justify-between bg-background px-4 pt-8" style={{ paddingBottom: insets.bottom + 24 }}>
      <Stack.Screen options={{ title: practice ? 'Practice trade' : 'Trade complete' }} />
      <View className="gap-3">
        <Txt className="text-3xl font-bold">
          {side === 'buy' ? 'You bought' : 'You sold'} {formatUnits(units)} {symbol}
        </Txt>
        <Txt className="text-muted">
          {practice
            ? `${result.quote.issuerName}, ${formatUsd(result.quote.truePrice)} each, ${formatUsd(result.quote.usd)} in total. This was practice: your wallet signed a receipt and no money moved.`
            : `${side === 'buy' ? 'Paid' : 'Received'} ${formatUnits(result.payAmount)} ${result.payWith}. The ${unit} are ${side === 'buy' ? 'in' : 'out of'} your wallet.`}
        </Txt>
        {result.kind === 'real' ? (
          <Pressable
            accessibilityRole="link"
            className="min-h-11 justify-center"
            onPress={() => void Linking.openURL(`https://solscan.io/tx/${result.signature}`)}
          >
            <Txt className="font-semibold underline">See it on Solscan</Txt>
          </Pressable>
        ) : null}
      </View>
      <View className="gap-3">
        <Button onPress={() => router.dismissTo('/portfolio')} size="lg">
          See portfolio
        </Button>
        <Button onPress={() => router.back()} size="lg" variant="secondary">
          Done
        </Button>
      </View>
    </View>
  )
}
