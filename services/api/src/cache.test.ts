import { describe, expect, it } from 'vitest'
import { cached } from './cache'

describe('F6: cache eviction', () => {
  it('keeps the asset list when a flood of chart keys fills the cache', async () => {
    let loads = 0
    const load = async () => ++loads
    await cached('assets', 60_000, load)
    for (let i = 0; i < 2000; i++) await cached(`chart:${i}:7`, 60_000, load)
    const before = loads
    await cached('assets', 60_000, load)
    expect(loads).toBe(before)
  })
  it('drops the least recently used entry of a kind, not every entry', async () => {
    let loads = 0
    const load = async () => ++loads
    await cached('quote:old', 60_000, load)
    await cached('quote:busy', 60_000, load)
    for (let i = 0; i < 498; i++) await cached(`quote:${i}`, 60_000, load)
    // Reading busy makes it the most recently used, so old is the one that goes.
    await cached('quote:busy', 60_000, load)
    await cached('quote:new', 60_000, load)
    const before = loads
    await cached('quote:busy', 60_000, load)
    expect(loads).toBe(before)
    await cached('quote:old', 60_000, load)
    expect(loads).toBe(before + 1)
  })
})
