import type { Category, Condition, Garment, OutfitItemRef, TriageStatus, Weather } from '../../shared/types.ts'

export const CATEGORY_LABELS: Record<Category | 'all', string> = {
  all: 'All',
  tops: 'Tops',
  dresses: 'Dresses',
  bottoms: 'Bottoms',
  outerwear: 'Outerwear',
  activewear: 'Activewear',
  underwear: 'Underwear',
  swimwear: 'Swimwear',
  towels: 'Towels',
  footwear: 'Footwear',
  accessories: 'Extras',
}

export const WEATHER_LABELS: Record<Weather, string> = {
  hot: 'Hot',
  mild: 'Mild',
  cool: 'Cool',
}

export const CONDITION_LABELS: Record<Condition, string> = {
  'like-new': 'Like new',
  good: 'Good',
  worn: 'Worn',
  'retire-candidate': 'Replace',
}

export const TRIAGE_LABELS: Record<TriageStatus, string> = {
  undecided: 'Undecided',
  keep: 'Keep',
  donate: 'Donate',
  toss: 'Toss',
}

export const COLOR_SWATCHES = [
  { label: 'Black', hex: '#18191D' },
  { label: 'White', hex: '#EFECE6' },
  { label: 'Grey', hex: '#6E7175' },
  { label: 'Navy', hex: '#1F2A44' },
  { label: 'Blue', hex: '#4C5F7A' },
  { label: 'Olive', hex: '#6B725F' },
  { label: 'Rust', hex: '#A6463B' },
  { label: 'Sand', hex: '#BFA06B' },
]

export function hexDistance(a: string, b: string): number {
  const ca = a.replace('#', '')
  const cb = b.replace('#', '')
  const dr = parseInt(ca.slice(0, 2), 16) - parseInt(cb.slice(0, 2), 16)
  const dg = parseInt(ca.slice(2, 4), 16) - parseInt(cb.slice(2, 4), 16)
  const db = parseInt(ca.slice(4, 6), 16) - parseInt(cb.slice(4, 6), 16)
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

export function frontThumb(photos: Array<{ role: string; thumbUrl: string; url: string }>): string {
  const front = photos.find((p) => p.role === 'front') ?? photos[0]
  return front ? front.thumbUrl : ''
}

export function describeLook(items: OutfitItemRef[], byId: Map<string, Garment>): string {
  const piece = (slot: OutfitItemRef['slot']) => {
    const g = byId.get(items.find((i) => i.slot === slot)?.garmentId ?? '')
    return g && `${g.colorName} ${g.subcategory || g.category}`.toLowerCase()
  }
  const text = [piece('dress') ?? piece('top') ?? piece('layer'), piece('bottom')].filter(Boolean).join(' with ')
  return text ? text[0].toUpperCase() + text.slice(1) : 'Nothing on yet'
}

export const shopName = (link: string) => new URL(link).hostname.replace(/^www\./, '')
