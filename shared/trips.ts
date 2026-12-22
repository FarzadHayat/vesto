import { isDay } from './dates.ts'
import { CATEGORIES } from './types.ts'
import type { Collection, CollectionItem, CollectionTarget } from './types.ts'

const MAX_TARGETS = 30
const MAX_ITEMS = 1000
const MAX_ITEM_NOTE = 500
const TEXTS = { description: 2000, location: 200, gapsNote: 2000 } as const

export type TripPatch = Partial<Pick<Collection, 'name' | 'description' | 'startDate' | 'endDate' | 'location' | 'gapsNote' | 'targets'>>

/** Validates an untrusted trip, whole or partial. Throws with a readable message. Other fields of a trip are ignored. */
export function parseTripPatch(input: unknown): TripPatch {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Expected an object')
  const body = input as Record<string, unknown>
  const patch: TripPatch = {}
  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (name.length < 1 || name.length > 80) throw new Error('A trip name must be 1 to 80 characters')
    patch.name = name
  }
  for (const key of ['startDate', 'endDate'] as const) {
    const value = body[key]
    if (value === undefined) continue
    if (value !== null && !isDay(value)) throw new Error(`${key} must be a YYYY-MM-DD date`)
    patch[key] = value
  }
  for (const [key, max] of Object.entries(TEXTS) as Array<[keyof typeof TEXTS, number]>) {
    const value = body[key]
    if (value === undefined) continue
    if (value !== null && !(typeof value === 'string' && value.length <= max)) throw new Error(`${key} must be a text of at most ${max} characters`)
    patch[key] = value
  }
  if (body.targets !== undefined) patch.targets = parseTargets(body.targets)
  return patch
}

function parseTargets(value: unknown): CollectionTarget[] {
  if (!Array.isArray(value) || value.length > MAX_TARGETS) throw new Error(`targets must be a list of at most ${MAX_TARGETS}`)
  return value.map((entry) => {
    const { category, target, label } = (entry ?? {}) as Partial<CollectionTarget>
    if (!category || !CATEGORIES.includes(category)) throw new Error('Every target needs a known category')
    if (!Number.isInteger(target) || target! < 0 || target! > 999) throw new Error(`The target for ${category} must be a whole number`)
    if (typeof label !== 'string' || label.length > 80) throw new Error(`The target for ${category} needs a label`)
    return { category, target: target!, label }
  })
}

/** A change to one line of a packing list. What is left out stays as it is. */
export type TripItemPatch = Pick<CollectionItem, 'garmentId'> & Partial<Omit<CollectionItem, 'garmentId'>>

/** Validates untrusted packing list items. Throws with a readable message. */
export function parseTripItems(value: unknown): TripItemPatch[] {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) throw new Error(`items must be a list of at most ${MAX_ITEMS}`)
  return value.map((entry) => {
    const { garmentId, packed, qtyPacked, notes } = (entry ?? {}) as Record<string, unknown>
    if (typeof garmentId !== 'string' || !garmentId || garmentId.length > 200) throw new Error('Every item needs a garmentId')
    const item: TripItemPatch = { garmentId }
    if (packed !== undefined) {
      if (typeof packed !== 'boolean') throw new Error('packed must be true or false')
      item.packed = packed
    }
    if (qtyPacked !== undefined) {
      if (!Number.isInteger(qtyPacked) || (qtyPacked as number) < 0 || (qtyPacked as number) > 999) throw new Error('qtyPacked must be a whole number')
      item.qtyPacked = qtyPacked as number
    }
    if (notes !== undefined) {
      if (notes !== null && !(typeof notes === 'string' && notes.length <= MAX_ITEM_NOTE)) throw new Error(`notes must be a text of at most ${MAX_ITEM_NOTE} characters`)
      item.notes = notes
    }
    return item
  })
}

export function checkTripDates({ startDate, endDate }: Pick<TripPatch, 'startDate' | 'endDate'>) {
  if (startDate && endDate && endDate < startDate) throw new Error('A trip cannot end before it starts')
}

/** The trip under way or coming up next. */
export function nextTrip<T extends Pick<Collection, 'startDate' | 'endDate'>>(trips: T[], day: string): T | null {
  const ahead = trips.filter((t) => (t.endDate ?? t.startDate ?? '') >= day)
  return ahead.sort((a, b) => (a.startDate ?? a.endDate ?? '').localeCompare(b.startDate ?? b.endDate ?? ''))[0] ?? null
}
