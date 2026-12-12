import { formatPct } from '@parity/core'
import { cn } from 'heroui-native/utils'
import { useEffect, useState, type ReactNode } from 'react'
import {
  Animated,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  type TextProps,
  type ViewProps,
} from 'react-native'

import { IDENTITY_URI } from '@/lib/config'

/** Text in Parity's typeface. Numbers are tabular so prices line up and don't jitter. */
export function Txt({ className, style, ...props }: TextProps) {
  // Each weight is its own font family, and `font-sans` would win over `font-bold` if both were set.
  const weight = /\bfont-(medium|semibold|bold)\b/.test(className ?? '') ? '' : 'font-sans'
  return (
    <Text
      className={cn(weight, 'text-base text-foreground', className)}
      style={[{ fontVariant: ['tabular-nums'] }, style]}
      {...props}
    />
  )
}

export function Segmented<T extends string | number>({
  label,
  onChange,
  options,
  value,
}: {
  label: string
  onChange: (value: T) => void
  options: { disabled?: boolean; label: string; value: T }[]
  value: T
}) {
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="radiogroup"
      className="flex-row rounded-xl border border-border bg-surface p-1"
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled: option.disabled }}
            className={cn(
              'min-h-10 flex-1 items-center justify-center rounded-lg px-2',
              selected && 'bg-foreground',
              option.disabled && 'opacity-40',
            )}
            disabled={option.disabled}
            key={String(option.value)}
            onPress={() => onChange(option.value)}
          >
            <Txt className={cn('text-sm', selected ? 'font-semibold text-background' : 'text-muted')}>
              {option.label}
            </Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

/** A row of rounded choices that scrolls sideways when it doesn't fit. For filters and quick amounts. */
export function Pills<T extends string | number>({
  label,
  onChange,
  options,
  stretch,
  value,
}: {
  label: string
  onChange: (value: T) => void
  options: { label: string; value: T }[]
  /** Share the width equally instead of scrolling. */
  stretch?: boolean
  value: T | null
}) {
  const pills = options.map((option) => {
    const selected = option.value === value
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        className={cn(
          'min-h-10 items-center justify-center rounded-full border px-4',
          stretch && 'flex-1 px-2',
          selected ? 'border-foreground bg-foreground' : 'border-border bg-surface active:bg-surface-secondary',
        )}
        key={String(option.value)}
        onPress={() => onChange(option.value)}
      >
        <Txt className={cn('text-sm', selected ? 'font-semibold text-background' : 'font-medium')}>{option.label}</Txt>
      </Pressable>
    )
  })
  if (stretch) {
    return (
      <View accessibilityLabel={label} accessibilityRole="radiogroup" className="flex-row gap-2">
        {pills}
      </View>
    )
  }
  return (
    <ScrollView
      accessibilityLabel={label}
      accessibilityRole="radiogroup"
      contentContainerClassName="gap-2"
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {pills}
    </ScrollView>
  )
}

/** The raised surface every group of content sits on. */
export function Card({ className, ...props }: ViewProps) {
  return <View className={cn('rounded-2xl border border-border bg-surface', className)} {...props} />
}

/** A small heading above a card, with optional detail on the right. */
export function SectionTitle({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Txt className="text-lg font-bold">{children}</Txt>
      {typeof detail === 'string' ? <Txt className="text-sm text-muted">{detail}</Txt> : detail}
    </View>
  )
}

/** A 24h change as a tinted chip: green up, red down, grey unchanged or unknown. */
export function ChangePill({ value, large }: { value: number | null | undefined; large?: boolean }) {
  const tone = !value ? 'muted' : value > 0 ? 'success' : 'danger'
  return (
    <View
      className={cn(
        'self-end rounded-full px-2 py-0.5',
        tone === 'success' && 'bg-success/15',
        tone === 'danger' && 'bg-danger/15',
        tone === 'muted' && 'bg-surface-secondary',
        large && 'self-auto px-2.5 py-1',
      )}
    >
      <Txt className={cn(large ? 'text-sm font-semibold' : 'text-xs font-semibold', changeClass(value))}>
        {formatPct(value)}
      </Txt>
    </View>
  )
}

/** A grey block that pulses while content loads, shaped like what will replace it. */
export function Skeleton({ className }: { className?: string }) {
  const [opacity] = useState(() => new Animated.Value(0.5))
  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { duration: 700, toValue: 1, useNativeDriver: true }),
        Animated.timing(opacity, { duration: 700, toValue: 0.5, useNativeDriver: true }),
      ]),
    )
    pulse.start()
    return () => pulse.stop()
  }, [opacity])
  return (
    <Animated.View
      accessibilityElementsHidden
      className={cn('rounded-md bg-surface-secondary', className)}
      importantForAccessibility="no-hide-descendants"
      style={{ opacity }}
    />
  )
}

const MARK = require('../../assets/images/icon.png') as number

/** Parity's icon, for headers. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <View className="overflow-hidden border border-border" style={{ borderRadius: size * 0.28 }}>
      <Image accessibilityIgnoresInvertColors source={MARK} style={{ height: size, width: size }} />
    </View>
  )
}

export function AssetIcon({ image, size = 40, symbol }: { image: string | null; size?: number; symbol: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-full bg-surface-secondary"
      style={{ height: size, width: size }}
    >
      {image && !failed ? (
        <Image
          accessibilityIgnoresInvertColors
          onError={() => setFailed(true)}
          source={{ uri: image }}
          style={{ height: size, width: size }}
        />
      ) : (
        <Txt className="text-xs font-semibold text-muted">{symbol.slice(0, 4).toUpperCase()}</Txt>
      )}
    </View>
  )
}

export function Notice({
  action,
  children,
  tone = 'plain',
}: {
  action?: ReactNode
  children: ReactNode
  tone?: 'danger' | 'plain'
}) {
  return (
    <View
      className={cn('gap-3 rounded-2xl border border-border bg-surface p-4', tone === 'danger' && 'border-danger/60')}
      accessibilityLiveRegion="polite"
    >
      <Txt className="text-sm leading-5">{children}</Txt>
      {action}
    </View>
  )
}

const SOURCES = {
  market: { label: 'Data provided by', name: 'Coingecko', url: 'https://www.coingecko.com' },
  onchain: { label: 'On-chain data provided by', name: 'GeckoTerminal', url: 'https://www.geckoterminal.com' },
} as const

/**
 * Required wherever CoinGecko data is shown: https://brand.coingecko.com/resources/attribution-guide
 * Live quotes come from Jupiter and are credited to Jupiter, never to CoinGecko.
 */
export function DataSource({ market, onchain, quotes }: { market?: boolean; onchain?: boolean; quotes?: boolean }) {
  const shown = [market && SOURCES.market, onchain && SOURCES.onchain].filter((s) => !!s)
  return (
    <View className="flex-row flex-wrap gap-x-3">
      {shown.map((source) => (
        <Pressable
          accessibilityRole="link"
          className="min-h-8 justify-center"
          hitSlop={8}
          key={source.name}
          onPress={() => void Linking.openURL(`${source.url}?utm_source=parity&utm_medium=referral`)}
        >
          <Txt className="text-xs text-muted">
            {source.label} <Txt className="text-xs font-medium text-muted underline">{source.name}</Txt>
          </Txt>
        </Pressable>
      ))}
      {quotes ? (
        <View className="min-h-8 justify-center">
          <Txt className="text-xs text-muted">Live quotes from Jupiter</Txt>
        </View>
      ) : null}
    </View>
  )
}

const LEGAL = [
  { label: 'Privacy', path: '/privacy' },
  { label: 'Terms', path: '/terms' },
] as const

/** The privacy and terms pages, served by the Parity API. */
export function LegalLinks() {
  return (
    <View className="flex-row gap-4">
      {LEGAL.map((page) => (
        <Pressable
          accessibilityRole="link"
          className="min-h-8 justify-center"
          hitSlop={8}
          key={page.path}
          onPress={() => void Linking.openURL(IDENTITY_URI + page.path)}
        >
          <Txt className="text-xs text-muted underline">{page.label}</Txt>
        </Pressable>
      ))}
    </View>
  )
}

export function changeClass(value: number | null | undefined) {
  if (!value) return 'text-muted'
  return value > 0 ? 'text-success' : 'text-danger'
}
