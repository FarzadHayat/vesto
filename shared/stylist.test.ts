import { describe, expect, it } from 'vitest'
import { pendingDecisions, runAudit } from './audit.ts'
import { EMPTY_MEASUREMENTS } from './sizing.ts'
import { recommendOutfits } from './stylist.ts'
import { DEFAULT_OCCASIONS } from './settings.ts'
import { garment as mk } from './testing.ts'
import type { Garment, RecommendationQuery } from './types.ts'

const mens = { sizeChart: 'mens', occasions: DEFAULT_OCCASIONS } as const
const recommend = (garments: Garment[], query: RecommendationQuery, allowed: Set<string> | null = null) =>
  recommendOutfits(garments, query, allowed, DEFAULT_OCCASIONS)

describe('recommendOutfits', () => {
  const garments = [
    mk({ id: 'linen-shirt', name: 'White linen shirt', category: 'tops', colorName: 'White', colorHex: '#EFECE6', breathability: 5, weight: 'light', occasions: ['casual', 'beach'] }),
    mk({ id: 'heavy-flannel', name: 'Heavy flannel', category: 'tops', subcategory: 'flannel shirt', colorName: 'Navy', colorHex: '#2F4052', breathability: 1, weight: 'heavy', occasions: ['casual'] }),
    mk({ id: 'stone-pants', name: 'Stone pants', category: 'bottoms', subcategory: 'relaxed pants', colorName: 'Stone', colorHex: '#DBD4C5', breathability: 5, weight: 'light', occasions: ['casual', 'beach'] }),
    mk({ id: 'olive-chinos', name: 'Olive chinos', category: 'bottoms', subcategory: 'chinos', colorName: 'Olive', colorHex: '#555952', breathability: 3, weight: 'medium', occasions: ['casual', 'night-out'] }),
  ]

  it('prefers breathable lightweight tops for hot days', () => {
    const recs = recommend(garments, { occasion: 'casual', weather: 'hot', limit: 4 })
    expect(recs.length).toBeGreaterThan(0)
    expect(recs[0].items.find((i) => i.slot === 'top')?.garmentId).toBe('linen-shirt')
  })

  it('filters strictly to allowed collection IDs', () => {
    const allowed = new Set(['heavy-flannel', 'olive-chinos'])
    const recs = recommend(garments, { occasion: 'casual', weather: 'cool', limit: 4 }, allowed)
    expect(recs).toHaveLength(1)
    expect(recs[0].items.every((i) => allowed.has(i.garmentId))).toBe(true)
  })

  it('excludes items marked donate or toss', () => {
    const updated = garments.map((g) => (g.id === 'linen-shirt' ? { ...g, triageStatus: 'donate' as const } : g))
    const recs = recommend(updated, { occasion: 'casual', weather: 'hot', limit: 4 })
    expect(recs.some((r) => r.items.some((i) => i.garmentId === 'linen-shirt'))).toBe(false)
  })
})

describe('occasion rules', () => {
  const shirt = mk({ id: 'shirt', formality: 3 })
  const pants = mk({ id: 'pants', category: 'bottoms', subcategory: 'pants' })
  const jersey = mk({ id: 'jersey', category: 'activewear', subcategory: 'jersey' })
  const trunks = mk({ id: 'trunks', category: 'swimwear', subcategory: 'swim shorts' })
  const worn = (occasion: string) =>
    new Set(recommend([shirt, pants, jersey, trunks], { occasion, weather: 'mild', limit: 24 }).flatMap((r) => r.items.map((i) => i.garmentId)))

  it('lets the settings say what each occasion accepts', () => {
    expect(worn('casual')).toEqual(new Set(['shirt', 'pants', 'jersey', 'trunks']))
    expect(worn('training')).toEqual(new Set(['shirt', 'pants', 'jersey']))
    expect(worn('work')).toEqual(new Set(['shirt', 'pants']))
  })

  it('wears a short-sleeve sports shirt as a top', () => {
    const tee = mk({ id: 'tee', category: 'activewear', subcategory: 'short-sleeve shirt' })
    const [look] = recommend([tee, pants], { occasion: 'training', weather: 'mild' })
    expect(look.items.map((i) => `${i.slot}:${i.garmentId}`)).toEqual(['top:tee', 'bottom:pants'])
  })

  it('tucks a dressy top only where the occasion asks for it', () => {
    const tucked = (occasion: string) => recommend([shirt, pants], { occasion, weather: 'mild' })[0].items[0].tucked
    expect(tucked('night-out')).toBe(true)
    expect(tucked('casual')).toBe(false)
  })

  it('still works for an occasion that is no longer in the settings', () => {
    const [look] = recommend([shirt, pants, jersey], { occasion: 'garden-party', weather: 'mild' })
    expect(look.name).toBe('Garden party: White short-sleeve shirt + white pants')
  })
})

describe('dresses', () => {
  const dress = mk({ id: 'dress', category: 'dresses', subcategory: 'wrap dress', colorName: 'Green' })
  const pants = mk({ id: 'pants', category: 'bottoms', subcategory: 'pants' })
  const jacket = mk({ id: 'jacket', category: 'outerwear', subcategory: 'jacket', weight: 'medium' })
  const all = [mk({ id: 'shirt' }), pants, dress, jacket]
  const slots = (query: Partial<RecommendationQuery>) =>
    recommend(all, { occasion: 'casual', weather: 'mild', ...query }).map((r) => r.items.map((i) => `${i.slot}:${i.garmentId}`).join(' '))

  it('suggests a dress next to tops with bottoms, never together with them', () => {
    expect(slots({}).sort()).toEqual(['dress:dress', 'top:shirt bottom:pants'])
    expect(slots({ weather: 'cool' })).toContain('dress:dress layer:jacket')
  })

  it('builds only around the piece that was asked for', () => {
    expect(slots({ anchorItemId: 'dress' })).toEqual(['dress:dress'])
    expect(slots({ anchorItemId: 'pants' })).toEqual(['top:shirt bottom:pants'])
    expect(slots({ anchorItemId: 'jacket' }).sort()).toEqual(['dress:dress layer:jacket', 'top:shirt bottom:pants layer:jacket'])
  })

  it('scores a dress on the same scale', () => {
    const [look] = recommend([dress], { occasion: 'casual', weather: 'hot' })
    expect(look.score).toBeGreaterThan(80)
    expect(look.score).toBeLessThanOrEqual(100)
    expect(look.name).toBe('Casual: Green wrap dress')
  })

  it('is never reported as hard to combine', () => {
    expect(runAudit(all, null, mens).orphans.map((o) => o.garmentId)).not.toContain('dress')
  })
})

describe('runAudit', () => {
  it('flags worn items, duplicate clusters, and calculates reduction percent', () => {
    const garments = [
      mk({ id: 't1', category: 'tops', subcategory: 't-shirt', colorName: 'Black', colorHex: '#18191D', condition: 'good', quantity: 2 }),
      mk({ id: 't2', category: 'tops', subcategory: 't-shirt', colorName: 'Black', colorHex: '#1B1D20', condition: 'worn', conditionNote: 'Faded', triageStatus: 'donate' }),
      mk({ id: 't3', category: 'tops', subcategory: 't-shirt', colorName: 'White', colorHex: '#EFECE6', size: 'XL' }),
      mk({ id: 't4', category: 'tops', subcategory: 't-shirt', colorName: 'Navy', colorHex: '#1F2A44', size: 'M' }),
      mk({ id: 't5', category: 'tops', subcategory: 't-shirt', colorName: 'Sage', colorHex: '#7F8779', size: 'M' }),
    ]
    const report = runAudit(garments, { ...EMPTY_MEASUREMENTS, chestCm: 100 }, mens)
    expect(report.totalItems).toBe(5)
    expect(report.totalPieces).toBe(6)
    expect(report.markedClearPieces).toBe(1)
    expect(report.reductionPercent).toBe(17)
    expect(report.wearCandidates.map((w) => w.garmentId)).toEqual(['t2'])
    expect(report.duplicateGroups.length).toBe(1)
    expect(report.duplicateGroups[0].keepSuggestionId).toBe('t1')
    expect(report.sizeOutliers.map((s) => s.garmentId)).toContain('t3')
  })
})

describe('pendingDecisions', () => {
  const tee = (id: string, over: Partial<Garment> = {}) => mk({ id, category: 'tops', subcategory: 't-shirt', ...over })
  const pending = (garments: Garment[]) => pendingDecisions(garments, runAudit(garments, null, mens))

  it('lists a flagged piece once with every reason, and drops it once decided', () => {
    const worn = tee('a', { condition: 'worn', conditionNote: 'Faded.' })
    const entry = pending([worn, tee('b')]).find((p) => p.garmentId === 'a')
    expect(entry?.reasons.slice(0, 2)).toEqual(['Faded.', expect.stringContaining('Similar to 1 other')])
    expect(pending([{ ...worn, triageStatus: 'keep' }, tee('b')]).map((p) => p.garmentId)).not.toContain('a')
  })

  it('still lists a piece with nothing wrong, after the flagged ones', () => {
    const list = pending([tee('a', { category: 'towels' }), tee('b', { category: 'underwear', condition: 'worn' })])
    expect(list.map((p) => [p.garmentId, p.reasons.length])).toEqual([['b', 1], ['a', 0]])
  })

  it('stops calling a piece a duplicate when the others are leaving', () => {
    const list = pending([tee('a'), tee('b', { triageStatus: 'donate' })])
    expect(list.flatMap((p) => p.reasons).join()).not.toContain('Similar')
  })
})
