import type { OccasionDef, OccasionRule } from '../../shared/types.ts'

export { MAX_OCCASIONS } from '../../shared/settings.ts'
export const MAX_NAME = 30

/** The id comes from the name, so adding a removed occasion again finds the clothes that still carry it. */
export function occasionId(label: string, taken: string[]): string {
  const slug = label.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'occasion'
  let id = slug
  for (let n = 2; taken.includes(id); n++) id = `${slug}-${n}`
  return id
}

/** What is wrong with a name, or null. `others` are the names already in use. */
export function nameProblem(label: string, others: string[]): string | null {
  const name = label.trim()
  if (!name) return 'Give it a name.'
  if (name.length > MAX_NAME) return `Use at most ${MAX_NAME} characters.`
  if (others.some((o) => o.toLowerCase() === name.toLowerCase())) return 'There is already one with this name.'
  return null
}

export function newOccasion(label: string, occasions: OccasionDef[]): OccasionDef {
  const rule: OccasionRule = { weather: 'mild', activewear: false, swimwear: false, tuck: false }
  return { id: occasionId(label, occasions.map((o) => o.id)), label: label.trim(), rule }
}
