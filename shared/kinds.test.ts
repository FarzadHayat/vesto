import { describe, expect, it } from 'vitest'
import { nameColor } from './colors.ts'
import { guessKind } from './kinds.ts'
import { firstLink, isWebLink } from './links.ts'

describe('what a product name says it is', () => {
  it.each([
    ['Unisex AIRism Cotton Oversized Crew Neck T-Shirt', 'tops', 't-shirt'],
    ['Linen Shirt Dress', 'dresses', 'dress'],
    ['Slim Fit Dress Shirt', 'tops', 'shirt'],
    ['Denim Jacket with Shirt Collar', 'outerwear', 'jacket'],
    ['Printed swim shorts', 'swimwear', 'swim shorts'],
    ["501 Original Men's Jeans", 'bottoms', 'jeans'],
    ['Overshirt', 'tops', 'overshirt'],
  ])('%s', (name, category, subcategory) => expect(guessKind(name)).toEqual({ category, subcategory }))
  it('does not guess when it cannot tell', () => expect(guessKind('The Riviera')).toBeNull())
})

describe('links', () => {
  it('are found in what an app shares', () => {
    expect(firstLink('Look at this! https://shop.com/a?b=1. Nice')).toBe('https://shop.com/a?b=1')
    expect(firstLink(' shop.com/linen-shirt ')).toBe('https://shop.com/linen-shirt')
    expect(firstLink('a nice shirt')).toBeNull()
  })
  it('never run code', () => {
    expect(isWebLink('javascript:alert(1)')).toBe(false)
    expect(isWebLink('https://shop.com/a')).toBe(true)
  })
})

it('names a color', () => {
  expect(nameColor('#20283F')).toBe('Navy')
  expect(nameColor('#F5F5F0')).toBe('White')
})
