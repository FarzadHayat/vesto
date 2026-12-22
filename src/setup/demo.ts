import type { Collection, Garment, Outfit } from '../../shared/types.ts'

const isDemo = ({ id }: { id: string }) => id.startsWith('demo-')

/** Only the demo uses ids that start like this. */
export const hasDemo = (s: { garments: Garment[]; outfits: Outfit[]; collections: Collection[] }) =>
  s.garments.some(isDemo) || s.outfits.some(isDemo) || s.collections.some(isDemo)
