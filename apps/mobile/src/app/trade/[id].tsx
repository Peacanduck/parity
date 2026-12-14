import Ionicons from '@expo/vector-icons/Ionicons'
import { alertSide, formatPct, formatUnits, formatUsd, MAX_TRADE_USD, type PriceAlert, type Side } from '@parity/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { cn } from 'heroui-native/utils'
import { useState } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, View } from 'react-native'
import { useMMKVBoolean, useMMKVString } from 'react-native-mmkv'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { readAlerts } from '@/features/alerts/alert-store'
import { unitName, useComparison } from '@/features/market/issuer-comparison'
import { AmountField, useTradeAmount } from '@/features/trade/amount-field'
import { practiceTrade, realTrade, type TradeResult } from '@/features/trade/execute-trade'
import { usePracticePositions } from '@/features/trade/practice-store'
import { readTradeDraft } from '@/features/trade/trade-draft'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useWallet } from '@/features/wallet/data-access/use-wallet'
import { isNoWallet, isWalletCancel } from '@/features/wallet/util/wallet-errors'
import { api, type PayToken } from '@/lib/api'
import { storage } from '@/lib/storage'
import { Card, DataSource, Notice, Segmented, Txt } from '@/ui'

type Mode = 'practice' | 'real'
/** Practice has no balance to spend, so its slider stops here. Larger amounts can still be typed. */
const PRACTICE_SLIDER_USD = 1_000
/** Kept back when paying with SOL, because the wallet also pays network fees in SOL. */
const SOL_FOR_FEES = 0.005

/**
 * Anyone can open a trade link, so nothing in it is shown as Parity's own words or used as an amount. Amounts come
 * from the app: the comparison's `draft`, or a price alert saved on this phone.
 */
type Params = {
  id: string
  /** Left out by price alerts: the trade then uses the issuer with the best price when it opens. */
  mint?: string
  side?: Side
  /** Set by the comparison screen. Matches an amount held in memory, never read as a number. */
  draft?: string
  /** A price alert's id. Its target and amount are read from this phone. */
  alert?: string
}

/** A link opened while a trade is already on screen reuses that screen, so a new trade must start from scratch. */
export default function TradeScreen() {
  const params = useLocalSearchParams<Params>()
  return <TradeForm key={[params.id, params.mint, params.side, params.draft, params.alert].join(':')} params={params} />
}

/** An alert on this phone that went off for this asset. Anything else in a link is ignored. */
function firedAlert(params: Params): PriceAlert | null {
  if (!params.alert) return null
  return readAlerts().find((a) => a.id === params.alert && a.assetId === params.id && a.firedAt !== null) ?? null
}

function TradeForm({ params }: { params: Params }) {
  const [priceAlert] = useState(() => firedAlert(params))
  const side: Side = priceAlert ? alertSide(priceAlert) : params.side === 'sell' ? 'sell' : 'buy'
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const wallet = useWallet()
  const address = wallet.account?.address

  const [initialUsd] = useState(() => {
    const usd = priceAlert ? priceAlert.usd : readTradeDraft(params.draft, params.id, params.mint, side)
    return usd === null ? undefined : String(usd)
  })
  const amount = useTradeAmount({ initialUsd, side })
  const { size } = amount
  const [payWith, setPayWith] = useState<PayToken>('USDC')
  // Practice until the user chooses otherwise, so nobody spends money by accident.
  const [storedMode, setMode] = useMMKVString('trade-mode', storage)
  const [eligible, setEligible] = useMMKVBoolean('eligibility-confirmed', storage)

  const { data: asset } = useQuery({ queryFn: () => api.asset(params.id), queryKey: ['asset', params.id] })
  const { data: comparison, error: quoteError, isPlaceholderData, refetch } = useComparison(params.id, side, size)
  const { data: portfolio } = useQuery({
    enabled: !!address,
    queryFn: () => api.portfolio(address!),
    queryKey: ['portfolio', address],
  })
  const practiceHeld = usePracticePositions(address).find((position) => position.assetId === params.id)?.units ?? 0

  // Chosen once, so the issuer doesn't change under someone's thumb when prices refresh. A token can only be sold
  // where it was issued, so a sale uses the issuer whose tokens this wallet holds most of.
  const [bestAtOpen, setBestAtOpen] = useState<string | null>(null)
  const heldMint = portfolio?.positions
    .find((position) => position.assetId === params.id)
    ?.holdings.slice()
    .sort((a, b) => (b.units ?? 0) - (a.units ?? 0))[0]?.mint
  const waitForHoldings = side === 'sell' && !!address && !portfolio
  if (!params.mint && !bestAtOpen && comparison?.bestMint && !waitForHoldings) {
    setBestAtOpen(side === 'sell' ? (heldMint ?? comparison.bestMint) : comparison.bestMint)
  }
  const mint = params.mint ?? bestAtOpen ?? ''
  const row = comparison?.rows.find((item) => item.mint === mint)
  const best = comparison?.rows.find((item) => item.mint === comparison.bestMint)
  const access = comparison?.access[mint]
  const mode: Mode = storedMode === 'real' && access?.allowed ? 'real' : 'practice'
  const holding = portfolio?.positions.flatMap((position) => position.holdings).find((item) => item.mint === mint)
  const symbol = asset?.symbol.toUpperCase() ?? ''
  const quoteReady = row?.status === 'tradable' && !isPlaceholderData && !amount.pending

  const trade = useMutation({
    mutationFn: async (): Promise<TradeResult> => {
      if (!address || !row?.units || !row.tokenAmountRaw) throw new Error('Wait for a live price, then try again.')
      // Never trade a quote that isn't for the size on screen.
      if ('units' in size && Math.abs(row.units / size.units - 1) > 0.001) {
        throw new Error('The price is for a different amount. Change the amount and try again.')
      }
      if (mode === 'practice') {
        return practiceTrade({ address, mint: row.mint, side, signMessage: wallet.signMessage, size })
      }
      // Share counts are rounded, so sell the exact balance for "all" and never ask for more than is held.
      const sellRaw =
        side === 'sell' && holding
          ? amount.sellAll || BigInt(row.tokenAmountRaw) > BigInt(holding.tokenAmountRaw)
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
        usd: 'usd' in size && side === 'buy' ? size.usd : undefined,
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
    mode === 'real' && side === 'buy' && 'usd' in size && cash?.valueUsd != null && cash.valueUsd < size.usd
  const spendable =
    cash?.valueUsd != null ? cash.valueUsd - (payWith === 'SOL' ? SOL_FOR_FEES * (cash.priceUsd ?? 0) : 0) : null
  const maxAmount =
    side === 'sell'
      ? heldUnits
      : mode === 'practice'
        ? PRACTICE_SLIDER_USD
        : spendable === null
          ? null
          : Math.min(MAX_TRADE_USD, spendable)
  const price = row?.truePrice ?? comparison?.referencePrice ?? asset?.price ?? null
  const sizeLabel = 'usd' in size ? formatUsd(size.usd) : `${formatUnits(size.units)} ${symbol}`
  const verb = side === 'buy' ? 'Buy' : 'Sell'
  // Quotes include the fee in both modes, so practice shows what a real trade would cost.
  const parityFeeBps = comparison?.parityFeeBps ?? 0
  const tradeUsd = side === 'buy' && 'usd' in size ? size.usd : (row?.units ?? 0) * (row?.truePrice ?? 0)
  const actionError = trade.error ?? connect.error
  // A trade opened by an outside link starts with no amount.
  const noAmount = amount.text === '' && !amount.sellAll

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-6 px-4 pb-8 pt-2"
        keyboardShouldPersistTaps="handled"
      >
        <Stack.Screen
          options={{
            headerRight: () => (
              <View
                className={cn(
                  'rounded-full border px-3 py-1',
                  mode === 'practice' ? 'border-border bg-surface' : 'border-success/50 bg-success/15',
                )}
              >
                <Txt className={cn('text-xs font-semibold', mode === 'real' && 'text-success')}>
                  {mode === 'practice' ? 'Practice' : 'Real money'}
                </Txt>
              </View>
            ),
            title: `${verb} ${symbol}`,
          }}
        />

        {priceAlert && asset ? (
          <Notice>
            Price alert: {asset.name} reached your {formatUsd(priceAlert.target)} target.
            {asset.price === null ? '' : ` It's ${formatUsd(asset.price)} now.`}
            {params.mint
              ? ''
              : side === 'buy'
                ? ' This trade uses the issuer with the best price right now.'
                : ' This sale uses the issuer whose tokens you hold.'}
          </Notice>
        ) : null}
        {!params.mint && comparison && !comparison.bestMint ? (
          <Notice>No issuer is quoting this trade right now. Try another amount, or come back later.</Notice>
        ) : null}
        <AmountField amount={amount} max={maxAmount} price={price} side={side} symbol={symbol} />

        {quoteError && !comparison ? (
          <Notice action={<Button onPress={() => void refetch()}>Try again</Button>} tone="danger">
            {quoteError.message}
          </Notice>
        ) : null}
        {!comparison && !quoteError ? <ActivityIndicator /> : null}

        {row && asset && !noAmount ? (
          <Card className={cn('gap-3 p-4', !quoteReady && 'opacity-50')}>
            <Line
              label={side === 'buy' ? 'You get about' : 'You sell'}
              strong
              value={`${formatUnits(row.units)} ${symbol}`}
            />
            <Line
              label={side === 'buy' ? 'You pay' : 'You receive about'}
              strong
              value={formatUsd('usd' in size && side === 'buy' ? size.usd : (row.units ?? 0) * (row.truePrice ?? 0))}
            />
            <Line label={`Price per ${unitName(asset.type)}`} strong value={formatUsd(row.truePrice)} />
            <Line label="Against market price" value={formatPct(row.premiumPct)} />
            <Line label="Issued by" value={row.issuerName} />
            <Line
              label="Token"
              value={`${row.symbol.toUpperCase()}, ${formatUnits(row.unitsPerToken)} ${unitName(asset.type, 2)} each`}
            />
            <Line
              label="Jupiter fee"
              value={
                row.feeBps === null
                  ? 'Included in the price'
                  : `${(row.feeBps / 100).toFixed(2)}%, about ${formatUsd(feeUsd(row.feeBps, side === 'buy' && 'usd' in size ? size.usd : (row.units ?? 0) * (row.truePrice ?? 0)))}, included`
              }
            />
            {parityFeeBps > 0 ? (
              <Line
                label="Parity fee"
                value={`${(parityFeeBps / 100).toFixed(2)}%, about ${formatUsd(feeUsd(parityFeeBps, tradeUsd))}, included`}
              />
            ) : null}
          </Card>
        ) : null}
        {row && best && formatUsd(best.truePrice) !== formatUsd(row.truePrice) && row.status === 'tradable' ? (
          <Txt className="text-sm text-muted">
            {side === 'buy'
              ? `${best.issuerName} is cheaper at this size: ${formatUsd(best.truePrice)}`
              : `${best.issuerName}’s token sells for more at this size: ${formatUsd(best.truePrice)}`}{' '}
            per {asset ? unitName(asset.type) : 'share'}.
            {side === 'sell' ? ' A token can only be sold where it was issued.' : ''}
          </Txt>
        ) : null}
        {row && row.status !== 'tradable' ? <Notice>This token can’t be traded at this size right now.</Notice> : null}

        <View className="gap-2">
          <Segmented<Mode>
            label="Practice or real trade"
            onChange={(next) => {
              setMode(next)
              // What "all" means differs between practice and real holdings.
              amount.setSellAll(false)
            }}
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
                Tokenized stocks are not offered everywhere. Confirm that you are not a US person, that you are allowed
                to buy them where you live, and that you understand you could lose money.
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

        <DataSource market quotes />
      </ScrollView>
      <View
        className="gap-2 border-t border-border bg-background px-4 pt-3"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        {!address ? (
          <Button isDisabled={connect.isPending} onPress={() => connect.mutate()} size="lg">
            {connect.isPending ? 'Opening your wallet' : 'Connect wallet'}
          </Button>
        ) : (
          <Button
            isDisabled={
              !quoteReady || trade.isPending || notEnoughToSell || notEnoughCash || (mode === 'real' && !eligible)
            }
            onPress={() => trade.mutate()}
            size="lg"
          >
            {trade.isPending
              ? 'Approve in your wallet'
              : noAmount
                ? 'Enter an amount'
                : mode === 'practice'
                  ? `Practice ${verb.toLowerCase()} ${sizeLabel}`
                  : 'usd' in size
                    ? `${verb} ${sizeLabel} of ${symbol}`
                    : `${verb} ${sizeLabel}`}
          </Button>
        )}
      </View>
    </View>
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

/** Jupiter takes its fee from the trade itself, so the quoted price already includes it. */
const feeUsd = (bps: number, usd: number) => (usd * bps) / 10_000

function TradeDone({ result, symbol, unit }: { result: TradeResult; symbol: string; unit: string }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const practice = result.kind === 'practice'
  const side = practice ? result.quote.side : result.side
  const units = practice ? result.quote.units : result.units
  return (
    <View className="flex-1 justify-between bg-background px-4 pt-8" style={{ paddingBottom: insets.bottom + 24 }}>
      <Stack.Screen options={{ headerRight: () => null, title: practice ? 'Practice trade' : 'Trade complete' }} />
      <View className="gap-4">
        <View className="h-16 w-16 items-center justify-center rounded-full bg-success/15">
          <Ionicons color={colors.success} name="checkmark" size={34} />
        </View>
        <Txt className="text-3xl font-bold">
          {side === 'buy' ? 'You bought' : 'You sold'} {formatUnits(units)} {symbol}
        </Txt>
        <Txt className="text-muted">
          {practice
            ? `${result.quote.issuerName}, ${formatUsd(result.quote.truePrice)} each, ${formatUsd(result.quote.usd)} in total. This was practice: your wallet signed a receipt and no money moved.`
            : `${side === 'buy' ? 'Paid' : 'Received'} ${formatUnits(result.payAmount)} ${result.payWith}. The ${unit} are ${side === 'buy' ? 'in' : 'out of'} your wallet.`}
        </Txt>
        {result.kind === 'real' ? (
          <Txt className="text-sm text-muted">
            {result.feeBps === null
              ? 'Jupiter’s fee was included in the price.'
              : `Jupiter’s fee of ${(result.feeBps / 100).toFixed(2)}% was included in the price.`}{' '}
            {result.parityFeeBps > 0
              ? `Parity’s fee of ${(result.parityFeeBps / 100).toFixed(2)}% was included too. `
              : ''}
            {result.networkFeeSol === null
              ? ''
              : result.networkFeeSol > 0
                ? `Network fee: ${formatUnits(result.networkFeeSol)} SOL.`
                : 'Jupiter paid the network fee.'}
          </Txt>
        ) : null}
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
