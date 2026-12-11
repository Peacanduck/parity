import { formatUsd } from '@parity/core'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Line, Path } from 'react-native-svg'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { api } from '@/lib/api'
import { DataSource, Segmented, Txt } from '@/ui'

const HEIGHT = 170
const PAD = 8
const RANGES = [
  { label: '1D', value: 1 },
  { label: '1W', value: 7 },
  { label: '1M', value: 30 },
  { label: '1Y', value: 365 },
]

export function PriceChart({ assetId }: { assetId: string }) {
  const { colors } = useTheme()
  const [days, setDays] = useState(7)
  const [width, setWidth] = useState(0)
  const [touchX, setTouchX] = useState<number | null>(null)
  const { data: points = [], isPending } = useQuery({
    queryFn: () => api.chart(assetId, days),
    queryKey: ['chart', assetId, days],
    staleTime: 120_000,
  })

  const prices = points.map((point) => point[1])
  const low = Math.min(...prices)
  const high = Math.max(...prices)
  const x = (index: number) => (index / Math.max(points.length - 1, 1)) * width
  const y = (price: number) => PAD + (1 - (price - low) / (high - low || 1)) * (HEIGHT - PAD * 2)
  const path = points.map((point, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(point[1]).toFixed(1)}`).join('')

  const ready = width > 0 && points.length > 1
  const touched =
    ready && touchX !== null
      ? Math.max(0, Math.min(points.length - 1, Math.round((touchX / width) * (points.length - 1))))
      : null
  const touchedPoint = touched === null ? null : points[touched]

  return (
    <View className="gap-2">
      <Txt className="h-5 text-sm text-muted">
        {touchedPoint
          ? `${formatUsd(touchedPoint[1])} on ${new Date(touchedPoint[0]).toLocaleString(undefined, { day: 'numeric', hour: days <= 7 ? '2-digit' : undefined, minute: days <= 7 ? '2-digit' : undefined, month: 'short' })}`
          : ready
            ? `${formatUsd(low)} to ${formatUsd(high)} in this period`
            : ''}
      </Txt>
      <View
        accessibilityLabel={ready ? `Price chart, ${formatUsd(low)} to ${formatUsd(high)}` : 'Price chart'}
        accessible
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(event) => setTouchX(event.nativeEvent.locationX)}
        onResponderMove={(event) => setTouchX(event.nativeEvent.locationX)}
        onResponderRelease={() => setTouchX(null)}
        onResponderTerminate={() => setTouchX(null)}
        onStartShouldSetResponder={() => true}
        style={{ height: HEIGHT }}
      >
        {ready ? (
          <Svg height={HEIGHT} pointerEvents="none" width={width}>
            <Path d={path} fill="none" stroke={colors.foreground} strokeLinejoin="round" strokeWidth={2} />
            {touched !== null && touchedPoint ? (
              <>
                <Line stroke={colors.muted} strokeWidth={1} x1={x(touched)} x2={x(touched)} y1={0} y2={HEIGHT} />
                <Circle
                  cx={x(touched)}
                  cy={y(touchedPoint[1])}
                  fill={colors.surface}
                  r={5}
                  stroke={colors.foreground}
                  strokeWidth={2}
                />
              </>
            ) : null}
          </Svg>
        ) : (
          <View className="flex-1 items-center justify-center">
            <Txt className="text-sm text-muted">{isPending ? 'Loading chart' : 'No price history for this period'}</Txt>
          </View>
        )}
      </View>
      <Segmented label="Chart period" onChange={setDays} options={RANGES} value={days} />
      <DataSource market />
    </View>
  )
}
