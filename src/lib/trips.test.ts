import { describe, expect, it } from 'vitest'
import type { Category, Collection } from '../../shared/types.ts'
import { defaultTrip, suggestCounts, toTargets, tripDays } from './trips.ts'

const trip = (id: string, startDate: string | null, endDate: string | null): Collection => ({
  id, name: id, description: null, startDate, endDate, location: null, gapsNote: null, targets: [], createdAt: '2026-01-01', items: [],
})

describe('defaultTrip', () => {
  const past = trip('past', '2026-01-01', '2026-01-05')
  const older = trip('older', '2025-01-01', '2025-01-05')
  const now = trip('now', '2026-05-01', '2026-05-20')
  const later = trip('later', '2026-08-01', '2026-08-05')

  it('takes the trip under way, then the next one', () => {
    expect(defaultTrip([later, past, now], '2026-05-10')?.id).toBe('now')
    expect(defaultTrip([later, past, now], '2026-06-10')?.id).toBe('later')
  })
  it('falls back to the latest, and to nothing', () => {
    expect(defaultTrip([older, past, trip('undated', null, null)], '2026-12-01')?.id).toBe('past')
    expect(defaultTrip([], '2026-12-01')).toBeNull()
  })
})

describe('tripDays', () => {
  it('counts the first and last day', () => {
    expect(tripDays('2026-03-01', '2026-03-01')).toBe(1)
    expect(tripDays('2026-02-27', '2026-03-02')).toBe(4)
    expect(tripDays('2026-03-02', '2026-03-01')).toBeNull()
    expect(tripDays('2026-03-02', null)).toBeNull()
  })
})

describe('suggestCounts', () => {
  const everything = new Set<Category>(['dresses', 'outerwear', 'activewear', 'swimwear'])

  it('grows with the trip and then levels off', () => {
    expect(suggestCounts(1, new Set())).toEqual({ tops: 1, bottoms: 1, underwear: 2, footwear: 1 })
    expect(suggestCounts(7, new Set())).toEqual({ tops: 7, bottoms: 3, underwear: 8, footwear: 2 })
    expect(suggestCounts(90, everything)).toEqual(suggestCounts(30, everything))
  })
  it('asks for extras only when the wardrobe has them', () => {
    expect(suggestCounts(7, everything)).toMatchObject({ dresses: 1, outerwear: 1, activewear: 2, swimwear: 1 })
    expect(suggestCounts(null, new Set())).toEqual(suggestCounts(7, new Set()))
  })
})

describe('toTargets', () => {
  it('keeps names, adds new lines and drops zeros', () => {
    const existing = [{ category: 'footwear' as const, target: 1, label: 'Walking shoes' }, { category: 'towels' as const, target: 1, label: 'Towel' }]
    expect(toTargets({ tops: 3, footwear: 2, towels: 0 }, existing)).toEqual([
      { category: 'tops', target: 3, label: 'Tops' },
      { category: 'footwear', target: 2, label: 'Walking shoes' },
    ])
  })
})
