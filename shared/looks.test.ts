import { describe, expect, it } from 'vitest'
import { lookAround, lookKey, putOn, slotFor } from './looks.ts'
import { DEFAULT_OCCASIONS } from './settings.ts'
import { garment } from './testing.ts'
import type { OutfitItemRef } from './types.ts'

const wardrobe = [
  garment({ id: 'shirt' }),
  garment({ id: 'jersey', category: 'activewear', subcategory: 'jersey', occasions: ['training'] }),
  garment({ id: 'leggings', category: 'activewear', subcategory: 'leggings', occasions: ['training'] }),
  garment({ id: 'chinos', category: 'bottoms', subcategory: 'chinos' }),
  garment({ id: 'trunks', category: 'swimwear', subcategory: 'swim shorts', occasions: ['beach'] }),
  garment({ id: 'dress', category: 'dresses', subcategory: 'sundress' }),
  garment({ id: 'coat', category: 'outerwear', subcategory: 'coat', weight: 'heavy' }),
  garment({ id: 'sneakers', category: 'footwear', subcategory: 'sneakers' }),
  garment({ id: 'odd-top', occasions: ['no-longer-there'] }),
]

describe('looks', () => {
  it('keys a look by its pieces and tuck, not their order', () => {
    const top = { garmentId: 'a', slot: 'top' as const }
    const bottom = { garmentId: 'b', slot: 'bottom' as const, tucked: false }
    expect(lookKey([top, bottom])).toBe(lookKey([bottom, { ...top, tucked: false }]))
    expect(lookKey([top, bottom])).not.toBe(lookKey([{ ...top, tucked: true }, bottom]))
  })

  it.each(wardrobe.map((g) => [g.id, g] as const))('builds a look that includes the %s', (_, g) => {
    expect(lookAround(g, wardrobe, DEFAULT_OCCASIONS).find((i) => i.garmentId === g.id)?.slot).toBe(slotFor(g))
  })

  it('adds shoes and extras to a full look', () => {
    const hat = garment({ id: 'hat', category: 'accessories', subcategory: 'sun hat' })
    expect(lookAround(hat, [...wardrobe, hat], DEFAULT_OCCASIONS).map((i) => i.slot)).toEqual(expect.arrayContaining(['top', 'bottom', 'accessory']))
  })

  it('puts a dress on in place of a top and bottom, and the other way around', () => {
    const piece = (garmentId: string, slot: OutfitItemRef['slot']) => ({ garmentId, slot })
    const ids = (look: OutfitItemRef[]) => look.map((i) => i.garmentId)
    const pair = [piece('shirt', 'top'), piece('chinos', 'bottom'), piece('coat', 'layer')]
    const dressed = putOn(pair, piece('dress', 'dress'))
    expect(ids(dressed)).toEqual(['coat', 'dress'])
    expect(ids(putOn(dressed, piece('chinos', 'bottom')))).toEqual(['coat', 'chinos'])
    expect(ids(putOn(pair, piece('jersey', 'top')))).toEqual(['chinos', 'coat', 'jersey'])
  })
})
