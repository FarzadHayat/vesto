import { isLegwear } from '../../shared/sizing.ts'
import type { Garment } from '../../shared/types.ts'

/** How a piece is stored: on a hanger, clipped at the waist, over a towel bar, or laid flat. */
export type HangKind = 'hanger' | 'clips' | 'bar' | 'flat'

export function hangKind(g: Pick<Garment, 'category' | 'subcategory'>): HangKind {
  if (g.category === 'towels') return 'bar'
  if (g.category === 'underwear' || g.category === 'footwear' || g.category === 'accessories') return 'flat'
  return isLegwear(g) ? 'clips' : 'hanger'
}

export function needsReview(g: Pick<Garment, 'condition'>): boolean {
  return g.condition === 'worn' || g.condition === 'retire-candidate'
}
