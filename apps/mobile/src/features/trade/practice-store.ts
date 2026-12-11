import type { PracticeQuote } from '@parity/core'
import { useMMKVString } from 'react-native-mmkv'
import { useMemo } from 'react'

import { readJson, storage, writeJson } from '@/lib/storage'

export interface PracticeFill {
  quote: PracticeQuote
  confirmedAt: number
}

export interface PracticePosition {
  assetId: string
  symbol: string
  units: number
  /** USD paid for the units still held, at average cost. */
  costUsd: number
}

const key = (wallet: string) => `practice:${wallet}`

export function addPracticeFill(fill: PracticeFill) {
  writeJson(key(fill.quote.wallet), [...readJson<PracticeFill[]>(key(fill.quote.wallet), []), fill])
}

export function practicePositions(fills: PracticeFill[]): PracticePosition[] {
  const positions = new Map<string, PracticePosition>()
  for (const { quote } of fills) {
    const position = positions.get(quote.assetId) ?? {
      assetId: quote.assetId,
      costUsd: 0,
      symbol: quote.symbol,
      units: 0,
    }
    if (quote.side === 'buy') {
      position.units += quote.units
      position.costUsd += quote.usd
    } else {
      const sold = Math.min(quote.units, position.units)
      position.costUsd -= position.units > 0 ? position.costUsd * (sold / position.units) : 0
      position.units -= sold
    }
    positions.set(quote.assetId, position)
  }
  // Token amounts are rounded to whole raw units, so selling everything can leave a speck behind.
  return [...positions.values()].filter((position) => position.units > 1e-6)
}

export function usePracticePositions(wallet: string | undefined): PracticePosition[] {
  const [text] = useMMKVString(key(wallet ?? 'none'), storage)
  return useMemo(() => {
    if (!text) return []
    try {
      return practicePositions(JSON.parse(text) as PracticeFill[])
    } catch {
      return []
    }
  }, [text])
}
