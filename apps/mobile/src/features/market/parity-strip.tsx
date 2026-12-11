import { formatPct, type Comparison } from '@parity/core'
import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Line } from 'react-native-svg'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { Txt } from '@/ui'

const HEIGHT = 44
const EDGE = 14
const MIN_SCALE_PCT = 0.25

/**
 * Every issuer on one line, placed by how far its price per share sits from the reference.
 * The centre tick is parity: the same price as the market.
 */
export function ParityStrip({ comparison }: { comparison: Comparison }) {
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  const rows = comparison.rows.filter((row) => row.status === 'tradable' && row.premiumPct !== null)
  if (rows.length === 0) return null

  const scale = Math.max(MIN_SCALE_PCT, ...rows.map((row) => Math.abs(row.premiumPct ?? 0))) * 1.15
  const middle = width / 2
  const x = (premium: number) => middle + (premium / scale) * (middle - EDGE)
  // Draw the best row last so it is never hidden under another dot.
  const ordered = [...rows].sort(
    (a, b) => Number(a.mint === comparison.bestMint) - Number(b.mint === comparison.bestMint),
  )

  return (
    <View
      accessible
      accessibilityLabel={`Distance from market price. ${rows.map((row) => `${row.issuerName} ${formatPct(row.premiumPct)}`).join(', ')}`}
    >
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
        {width > 0 ? (
          <Svg height={HEIGHT} width={width}>
            <Line stroke={colors.border} strokeWidth={2} x1={EDGE} x2={width - EDGE} y1={HEIGHT / 2} y2={HEIGHT / 2} />
            <Line stroke={colors.foreground} strokeWidth={2} x1={middle} x2={middle} y1={6} y2={HEIGHT - 6} />
            {ordered.map((row) => {
              const best = row.mint === comparison.bestMint
              return (
                <Circle
                  cx={x(row.premiumPct ?? 0)}
                  cy={HEIGHT / 2}
                  fill={best ? colors.warning : colors.surface}
                  key={row.mint}
                  r={best ? 9 : 7}
                  stroke={best ? colors.foreground : colors.muted}
                  strokeWidth={2}
                />
              )
            })}
          </Svg>
        ) : null}
      </View>
      <View className="flex-row justify-between">
        <Txt className="text-xs text-muted">Below market</Txt>
        <Txt className="text-xs text-muted">Market price</Txt>
        <Txt className="text-xs text-muted">Above market</Txt>
      </View>
    </View>
  )
}
