import type { Garment } from './types.ts'

/** An invented garment for tests: a white linen shirt unless told otherwise. */
export function garment(overrides: Partial<Garment> = {}): Garment {
  return {
    id: 'g1',
    name: 'Test item',
    category: 'tops',
    subcategory: 'short-sleeve shirt',
    brand: null,
    size: 'M',
    fabric: 'linen',
    colorName: 'White',
    colorHex: '#EFECE6',
    secondaryColorHex: null,
    pattern: 'solid',
    fit: 'regular',
    weight: 'light',
    breathability: 5,
    formality: 3,
    occasions: ['casual'],
    condition: 'good',
    conditionNote: null,
    triageStatus: 'undecided',
    quantity: 1,
    dimensionsCm: null,
    notes: null,
    favorite: false,
    wearCount: 0,
    owned: true,
    shopUrl: null,
    price: null,
    createdAt: '',
    updatedAt: '',
    photos: [],
    ...overrides,
  }
}
