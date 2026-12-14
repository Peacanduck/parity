import {
  formatUnits,
  formatUsd,
  MAX_TRADE_USD,
  MIN_TRADE_USD,
  tradeSize,
  type Side,
  type TradeSize,
} from '@parity/core'
import { Slider } from 'heroui-native/slider'
import { cn } from 'heroui-native/utils'
import { useEffect, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'

import { Segmented, Txt } from '@/ui'

export type AmountUnit = 'asset' | 'usd'

const BUY_PRESETS = [10, 50, 100, 500]
const SELL_PRESETS = [25, 50, 75, 100]
/** Waits until someone stops typing or sliding, so they don't burn through the shared quote limit. */
const SETTLE_MS = 500

const toInput = (value: number, digits: number) => value.toFixed(digits).replace(/\.?0+$/, '')
// Rounded down, so "all of it" never asks for more than there is.
const floorTo = (value: number, digits: number) => Math.floor(value * 10 ** digits) / 10 ** digits

/**
 * Holds what the person is choosing, and the last settled size that prices are fetched for.
 * `max` is what they can spend in dollars when buying, or the shares they hold when selling.
 * Without `initialUsd` the field starts empty and stays pending, so nothing can be traded until an amount is entered.
 * Prices are still fetched for $100 meanwhile, to pick an issuer.
 */
export function useTradeAmount({ initialUsd, side }: { initialUsd: string | undefined; side: Side }) {
  const start = tradeSize({ price: null, side, unit: 'usd', value: Number(initialUsd ?? 100) }) ?? { usd: 100 }
  const [unit, setUnit] = useState<AmountUnit>('usd')
  const [text, setText] = useState(initialUsd ?? '')
  const [sellAll, setSellAll] = useState(false)
  const [pending, setPending] = useState(initialUsd === undefined)
  const [size, setSize] = useState<TradeSize>(start)
  return { pending, sellAll, setPending, setSellAll, setSize, setText, setUnit, size, text, unit }
}

export function AmountField({
  amount,
  max,
  price,
  side,
  symbol,
}: {
  amount: ReturnType<typeof useTradeAmount>
  max: number | null
  price: number | null
  side: Side
  symbol: string
}) {
  const { pending, sellAll, setPending, setSellAll, setSize, setText, setUnit, text, unit } = amount
  const value = Number(text)
  const next =
    sellAll && max
      ? tradeSize({ price, side, unit: 'asset', value: max })
      : tradeSize({ price, side, unit, value: text ? value : 0 })

  const nextKey = JSON.stringify(next)
  useEffect(() => {
    if (!pending || nextKey === 'null') return
    const timer = setTimeout(() => {
      setSize(JSON.parse(nextKey) as TradeSize)
      setPending(false)
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [nextKey, pending, setPending, setSize])

  function edit(nextText: string, all = false) {
    setText(nextText)
    setSellAll(all)
    setPending(true)
  }
  function changeUnit(nextUnit: AmountUnit) {
    if (nextUnit === unit || !price) return
    setUnit(nextUnit)
    if (!(value > 0)) return
    edit(nextUnit === 'asset' ? toInput(value / price, 6) : toInput(value * price, 2), sellAll)
  }
  function choosePercent(percent: number) {
    if (!max) return
    const worth = side === 'buy' ? max : max * (price ?? 0)
    const usd = Math.max(MIN_TRADE_USD, (worth * percent) / 100)
    if (unit === 'usd') edit(toInput(floorTo(usd, 2), 2), side === 'sell' && percent === 100)
    else if (price) edit(toInput(floorTo(usd / price, 6), 6), side === 'sell' && percent === 100)
  }

  const usdValue = unit === 'usd' ? value : price ? value * price : null
  const maxUsd = side === 'buy' ? max : max && price ? max * price : null
  const percent = maxUsd && usdValue ? Math.min(100, Math.round((usdValue / maxUsd) * 100)) : 0
  const canSlide = !!maxUsd && maxUsd >= MIN_TRADE_USD

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-4">
        <Txt className="text-sm text-muted">{side === 'buy' ? (unit === 'usd' ? 'Spend' : 'Buy about') : 'Sell'}</Txt>
        <View className="w-44">
          <Segmented<AmountUnit>
            label="Enter the amount in"
            onChange={changeUnit}
            options={[
              { label: 'USD', value: 'usd' },
              { disabled: !price, label: symbol || 'Shares', value: 'asset' },
            ]}
            value={unit}
          />
        </View>
      </View>
      <View className="rounded-2xl border border-border bg-surface px-4 pb-3">
        <View className="flex-row items-center">
          {unit === 'usd' ? <Txt className="text-4xl font-bold">$</Txt> : null}
          <TextInput
            accessibilityLabel={unit === 'usd' ? 'Amount in US dollars' : `Amount in ${symbol}`}
            className="min-h-16 flex-1 font-bold text-4xl text-foreground"
            inputMode="decimal"
            maxLength={12}
            onChangeText={(typed) => edit(typed.replace(',', '.').replace(/[^0-9.]/g, ''))}
            returnKeyType="done"
            value={text}
          />
          {unit === 'asset' ? <Txt className="text-xl font-semibold text-muted">{symbol}</Txt> : null}
        </View>
        {price && value > 0 ? (
          <Txt className="text-sm text-muted">
            About {unit === 'usd' ? `${formatUnits(value / price)} ${symbol}` : formatUsd(value * price)}
          </Txt>
        ) : null}
      </View>

      {canSlide ? (
        <View className="gap-1">
          <Slider
            accessibilityLabel={side === 'buy' ? 'Amount to spend' : 'Amount to sell'}
            maxValue={100}
            minValue={1}
            onChange={(position) => choosePercent(Array.isArray(position) ? position[0]! : position)}
            step={1}
            value={Math.max(1, percent)}
          >
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
          <View className="flex-row justify-between">
            <Txt className="text-xs text-muted">{side === 'buy' ? formatUsd(MIN_TRADE_USD) : `${percent}%`}</Txt>
            <Txt className="text-xs text-muted">
              {side === 'buy' ? `Up to ${formatUsd(max)}` : `You have ${formatUnits(max)} ${symbol}`}
            </Txt>
          </View>
        </View>
      ) : null}

      <View className="flex-row gap-2">
        {(side === 'buy' ? BUY_PRESETS : SELL_PRESETS).map((preset) => {
          const selected =
            side === 'buy' ? unit === 'usd' && value === preset : preset === 100 ? sellAll : percent === preset
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className={cn(
                'min-h-10 flex-1 items-center justify-center rounded-full border',
                selected ? 'border-foreground bg-foreground' : 'border-border bg-surface',
                side === 'sell' && !canSlide && 'opacity-40',
              )}
              disabled={side === 'sell' && !canSlide}
              key={preset}
              onPress={() => {
                if (side === 'sell') return choosePercent(preset)
                setUnit('usd')
                edit(String(preset))
              }}
            >
              <Txt className={cn('text-sm', selected ? 'font-semibold text-background' : 'font-medium')}>
                {side === 'buy' ? `$${preset}` : preset === 100 ? 'All' : `${preset}%`}
              </Txt>
            </Pressable>
          )
        })}
      </View>
      {text && !next && price ? (
        <Txt className="text-sm text-danger">
          Enter an amount worth ${MIN_TRADE_USD} to ${MAX_TRADE_USD.toLocaleString('en-US')}.
        </Txt>
      ) : null}
    </View>
  )
}
