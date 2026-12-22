import { describe, expect, it } from 'vitest'
import { checkFit, EMPTY_MEASUREMENTS, isLegwear, parseMeasurementsPatch } from './sizing.ts'
import type { Garment } from './types.ts'

const body = { ...EMPTY_MEASUREMENTS, chestCm: 102, waistCm: 82 }
const g = (category: Garment['category'], size: string | null, fit: Garment['fit'] = 'regular', subcategory = 'x') => ({ category, size, fit, subcategory })

describe('checkFit', () => {
  it('accepts both sizes when the body sits on the boundary', () => {
    expect(checkFit(g('tops', 'M'), body, 'mens')?.verdict).toBe('good')
    expect(checkFit(g('tops', 'Large'), body, 'mens')?.verdict).toBe('good')
  })

  it('flags tops that are too small or too large', () => {
    expect(checkFit(g('tops', 'S'), body, 'mens')).toMatchObject({ verdict: 'small', sizesOff: 1 })
    expect(checkFit(g('tops', 'XL'), body, 'mens')).toMatchObject({ verdict: 'large', sizesOff: 1 })
  })

  it('lets a relaxed cut run one size up but not down', () => {
    expect(checkFit(g('tops', 'XL', 'relaxed'), body, 'mens')?.verdict).toBe('good')
    expect(checkFit(g('tops', 'S', 'relaxed'), body, 'mens')?.verdict).toBe('small')
  })

  it('uses the waist for legwear, including inch sizes', () => {
    expect(checkFit(g('bottoms', '32'), body, 'mens')?.verdict).toBe('good')
    expect(checkFit(g('bottoms', '36'), body, 'mens')?.verdict).toBe('large')
    expect(checkFit(g('activewear', '3XL', 'athletic', 'tights'), body, 'mens')).toMatchObject({ verdict: 'large', sizesOff: 4 })
  })

  it('stays silent when there is nothing to compare', () => {
    expect(checkFit(g('towels', 'Small'), body, 'mens')).toBeNull()
    expect(checkFit(g('tops', null), body, 'mens')).toBeNull()
    expect(checkFit(g('tops', 'M'), null, 'mens')).toBeNull()
  })
})

describe("checkFit with women's sizes", () => {
  const her = { ...EMPTY_MEASUREMENTS, chestCm: 92, waistCm: 74 }

  it('reads letters by the chosen chart, and a dress by the chest', () => {
    expect(checkFit(g('dresses', 'M'), her, 'womens')?.verdict).toBe('good')
    expect(checkFit(g('dresses', 'M'), her, 'mens')?.verdict).toBe('large')
    expect(checkFit(g('dresses', 'XS'), her, 'womens')).toMatchObject({ verdict: 'small', sizesOff: 2 })
    expect(checkFit(g('bottoms', 'M'), her, 'womens')?.verdict).toBe('good')
  })

  it('compares jeans inches but not numbers that differ by country', () => {
    expect(checkFit(g('bottoms', '29'), her, 'womens')?.verdict).toBe('good')
    for (const size of ['8', '12', '38', '44']) expect(checkFit(g('bottoms', size), her, 'womens')).toBeNull()
    expect(checkFit(g('dresses', '12'), her, 'womens')).toBeNull()
  })
})

describe('isLegwear', () => {
  it.each(['short-sleeve shirt', 'short sleeve', 'tight-fit top', 'tee', 'sports bra', 'sweatshirt', 'jersey'])('is not a sports %s', (subcategory) => {
    expect(isLegwear({ category: 'activewear', subcategory })).toBe(false)
  })
  it.each(['shorts', 'Running Shorts', 'running short', 'tights', 'sweatpants', 'track pant', 'joggers', 'leggings', 'tennis skirt'])('is sports %s', (subcategory) => {
    expect(isLegwear({ category: 'activewear', subcategory })).toBe(true)
  })
})

describe('parseMeasurementsPatch', () => {
  it('rejects unknown fields and bad values', () => {
    expect(() => parseMeasurementsPatch({ neck: 40 })).toThrow('Unknown')
    expect(() => parseMeasurementsPatch({ chestCm: '102' })).toThrow('chestCm')
    expect(() => parseMeasurementsPatch({ measuredOn: 'June' })).toThrow('measuredOn')
    expect(() => parseMeasurementsPatch({ measuredOn: '2026-02-30' })).toThrow('measuredOn')
    expect(parseMeasurementsPatch({ chestCm: 102, hipCm: null })).toEqual({ chestCm: 102, hipCm: null })
  })
})
