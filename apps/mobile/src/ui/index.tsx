import { cn } from 'heroui-native/utils'
import { useState, type ReactNode } from 'react'
import { Image, Linking, Pressable, Text, View, type TextProps } from 'react-native'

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
      className="flex-row rounded-lg bg-surface-secondary p-1"
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled: option.disabled }}
            className={cn(
              'min-h-10 flex-1 items-center justify-center rounded-md px-2',
              selected && 'bg-surface dark:bg-muted/30',
              option.disabled && 'opacity-40',
            )}
            disabled={option.disabled}
            key={String(option.value)}
            onPress={() => onChange(option.value)}
          >
            <Txt className={cn('text-sm', selected ? 'font-semibold' : 'text-muted')}>{option.label}</Txt>
          </Pressable>
        )
      })}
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
      className={cn('gap-3 rounded-lg border border-border bg-surface p-4', tone === 'danger' && 'border-danger')}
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
