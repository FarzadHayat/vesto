import { isLegwear } from './sizing.ts'
import { recommendOutfits } from './stylist.ts'
import type { Garment, OccasionDef, OutfitItemRef, OutfitSlot, Weather } from './types.ts'

/** The same clothes worn the same way always give the same key, whatever order they are listed in. */
export function lookKey(items: OutfitItemRef[]): string {
  return items
    .map((i) => `${i.slot}=${i.garmentId}:${i.tucked ? 1 : 0}`)
    .sort()
    .join('|')
}

export function slotFor(garment: Garment): OutfitSlot {
  if (isLegwear(garment)) return 'bottom'
  if (garment.category === 'dresses') return 'dress'
  if (garment.category === 'outerwear') return 'layer'
  if (garment.category === 'footwear') return 'footwear'
  if (garment.category === 'accessories') return 'accessory'
  return 'top'
}

/** Can this piece be worn there. A shirt can also go over another top, and nearly anything can be an extra. */
function suits(garment: Garment, slot: OutfitSlot): boolean {
  const usual = slotFor(garment)
  if (slot === usual) return true
  if (usual === 'dress') return false
  return slot === 'accessory' || (slot === 'layer' && usual === 'top') || (slot === 'top' && usual === 'layer')
}

/** The rules every look follows. Throws with a readable message when a piece is somewhere it cannot be worn. */
export function checkLook(items: OutfitItemRef[], byId: (id: string) => Garment | null): OutfitItemRef[] {
  const filled = new Set<OutfitSlot>()
  for (const { garmentId, slot } of items) {
    const garment = byId(garmentId)
    if (!garment) throw new Error('Unknown garment')
    if (!suits(garment, slot)) throw new Error(`${garment.name} cannot be worn as ${slot}`)
    if (slot !== 'accessory' && filled.has(slot)) throw new Error(`Only one piece can be the ${slot}`)
    filled.add(slot)
  }
  return filled.has('dress') ? items.filter((i) => i.slot !== 'top' && i.slot !== 'bottom') : items
}

/** Puts a piece on, taking off whatever it replaces. A dress takes the place of both the top and the bottom. */
export function putOn(look: OutfitItemRef[], piece: OutfitItemRef): OutfitItemRef[] {
  const replaced: OutfitSlot[] = piece.slot === 'dress' ? ['dress', 'top', 'bottom'] : [piece.slot]
  if (piece.slot === 'top' || piece.slot === 'bottom') replaced.push('dress')
  return [...look.filter((i) => !replaced.includes(i.slot)), piece]
}

/** The best full look built around one garment, or just that garment when nothing pairs with it. */
export function lookAround(garment: Garment, garments: Garment[], occasions: OccasionDef[]): OutfitItemRef[] {
  const piece = { garmentId: garment.id, slot: slotFor(garment) }
  // Shoes and extras go with a look, they do not make one
  const isExtra = piece.slot === 'footwear' || piece.slot === 'accessory'
  const weather: Weather = garment.category === 'outerwear' ? 'cool' : 'hot'
  for (const occasion of garment.occasions) {
    const [best] = recommendOutfits(garments, { occasion, weather, anchorItemId: garment.id, limit: 1 }, null, occasions)
    if (best && isExtra) return putOn(best.items, piece)
    if (best?.items.some((i) => i.garmentId === garment.id)) return best.items
  }
  return [piece]
}
