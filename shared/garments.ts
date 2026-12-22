import { CATEGORIES, CONDITIONS, FITS, PATTERNS, TRIAGE_STATUSES, WEIGHTS } from './types.ts'
import { isWebLink } from './links.ts'
import type { Garment } from './types.ts'

const CHOICES = {
  category: CATEGORIES,
  pattern: PATTERNS,
  fit: FITS,
  weight: WEIGHTS,
  condition: CONDITIONS,
  triageStatus: TRIAGE_STATUSES,
} as const
const REQUIRED_TEXTS = ['name', 'subcategory', 'colorName'] as const
const OPTIONAL_TEXTS = ['brand', 'size', 'fabric', 'conditionNote', 'dimensionsCm', 'notes', 'price'] as const
const NUMBERS = ['breathability', 'formality', 'quantity', 'wearCount'] as const

export type GarmentPatch = Partial<Omit<Garment, 'createdAt' | 'updatedAt' | 'photos'>>

const isText = (value: unknown) => typeof value === 'string' && value.length <= 2000
const isHex = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/** Validates an untrusted garment, whole or partial. Throws with a readable message. Other fields are ignored. */
export function parseGarmentPatch(input: unknown): GarmentPatch {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Expected an object')
  const body = input as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  const take = (key: string, valid: (value: unknown) => boolean, rule: string) => {
    if (body[key] === undefined) return
    if (!valid(body[key])) throw new Error(`${key} must be ${rule}`)
    patch[key] = body[key]
  }
  for (const [key, allowed] of Object.entries(CHOICES)) {
    take(key, (v) => (allowed as readonly unknown[]).includes(v), `one of: ${allowed.join(', ')}`)
  }
  take('id', (v) => typeof v === 'string' && v.length <= 200, 'a text')
  for (const key of REQUIRED_TEXTS) take(key, isText, 'a text')
  for (const key of OPTIONAL_TEXTS) take(key, (v) => v === null || isText(v), 'a text or null')
  for (const key of NUMBERS) take(key, (v) => Number.isInteger(v) && (v as number) >= 0, 'a whole number')
  take('colorHex', isHex, 'a color like #1F2A44')
  take('secondaryColorHex', (v) => v === null || isHex(v), 'a color like #1F2A44 or null')
  take('favorite', (v) => typeof v === 'boolean', 'true or false')
  take('owned', (v) => typeof v === 'boolean', 'true or false')
  take('shopUrl', (v) => v === null || isWebLink(v), 'a web address or null')
  take('occasions', (v) => Array.isArray(v) && v.length <= 50 && v.every((o) => typeof o === 'string' && o.length <= 40), 'a list of occasion ids')
  if (typeof patch.name === 'string' && !patch.name.trim()) throw new Error('name cannot be empty')
  return patch as GarmentPatch
}
