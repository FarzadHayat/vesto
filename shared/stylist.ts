import { occasionLabel, occasionRule } from './settings.ts'
import { isLegwear } from './sizing.ts'
import type {
  Garment,
  OccasionDef,
  OccasionRule,
  OutfitItemRef,
  OutfitRecommendation,
  RecommendationQuery,
  Weather,
} from './types.ts'

interface HSL {
  h: number
  s: number
  l: number
}

function hexToHsl(hex: string): HSL {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0)
        break
      case g:
        h = (b - r) / d + 2
        break
      default:
        h = (r - g) / d + 4
    }
    h *= 60
  }
  return { h, s, l }
}

function isNeutral(hsl: HSL): boolean {
  return hsl.s < 0.14 || hsl.l < 0.16 || hsl.l > 0.89
}

function hueDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360
  return diff > 180 ? 360 - diff : diff
}

export function scoreColorPair(top: Garment, bottom: Garment): { score: number; note: string } {
  const a = hexToHsl(top.colorHex)
  const b = hexToHsl(bottom.colorHex)
  const na = isNeutral(a)
  const nb = isNeutral(b)

  if (na && nb) {
    const contrast = Math.abs(a.l - b.l)
    if (contrast >= 0.25) return { score: 96, note: 'clean neutral contrast' }
    if (a.l < 0.22 && b.l < 0.22) return { score: 92, note: 'sharp monochrome darks' }
    if (a.l > 0.8 && b.l > 0.8) return { score: 86, note: 'crisp tonal lights' }
    return { score: 80, note: 'soft neutral tone-on-tone' }
  }
  if (na || nb) {
    const statement = na ? bottom : top
    return { score: 94, note: `balanced neutral with ${statement.colorName.toLowerCase()}` }
  }

  const dh = hueDiff(a.h, b.h)
  if (dh <= 28) return { score: 85, note: 'analogous tonal harmony' }
  if (dh >= 150 && dh <= 180) return { score: 84, note: 'complementary contrast' }
  if (dh >= 105 && dh <= 145) return { score: 74, note: 'triadic color contrast' }
  if (Math.abs(a.l - b.l) >= 0.25) return { score: 70, note: 'value separation softens color clash' }
  return { score: 48, note: 'competing saturated tones' }
}

function scorePatternPair(top: Garment, bottom: Garment): number {
  const busy = (p: Garment['pattern']) => p === 'floral' || p === 'graphic' || p === 'check' || p === 'polka-dot'
  if (busy(top.pattern) && busy(bottom.pattern)) return -28
  if (top.pattern === 'solid' || bottom.pattern === 'solid' || top.pattern === 'textured' || bottom.pattern === 'textured') {
    return 6
  }
  return -6
}

function scoreWeather(item: Garment, weather: Weather): number {
  if (weather === 'hot') {
    let s = 40 + item.breathability * 12
    if (item.weight === 'light') s += 10
    if (item.weight === 'heavy') s -= 26
    if (item.subcategory.toLowerCase().includes('hoodie') || item.subcategory.toLowerCase().includes('jacket')) {
      s -= 35
    }
    return Math.max(0, Math.min(100, s))
  }
  if (weather === 'cool') {
    let s = 60
    if (item.weight === 'heavy') s += 30
    if (item.weight === 'medium') s += 18
    if (item.weight === 'light') s -= 10
    return Math.max(0, Math.min(100, s))
  }
  // mild
  if (item.weight === 'medium') return 94
  if (item.weight === 'light') return 84
  return 74
}

function scoreCondition(item: Garment): number {
  if (item.triageStatus === 'toss' || item.triageStatus === 'donate') return 15
  switch (item.condition) {
    case 'like-new':
      return 100
    case 'good':
      return 88
    case 'worn':
      return 60
    case 'retire-candidate':
      return 32
  }
}

function scoreFitPair(top: Garment, bottom: Garment): number {
  if (top.fit === 'oversized' && bottom.fit === 'oversized') return 64
  if (top.fit === 'athletic' && bottom.fit === 'athletic') return 96
  if ((top.fit === 'slim' || top.fit === 'regular') && (bottom.fit === 'relaxed' || bottom.fit === 'regular')) return 94
  if (top.fit === 'relaxed' && (bottom.fit === 'slim' || bottom.fit === 'regular')) return 92
  return 84
}

function isTopCandidate(g: Garment, rule: OccasionRule): boolean {
  return g.category === 'tops' || (g.category === 'activewear' && rule.activewear && !isLegwear(g))
}

function isBottomCandidate(g: Garment, rule: OccasionRule): boolean {
  return isLegwear(g) && (g.category !== 'swimwear' || rule.swimwear)
}

function isLayerCandidate(g: Garment, weather: Weather): boolean {
  if (g.category !== 'outerwear') return false
  if (weather === 'hot') return g.weight === 'light'
  return true
}

const ONE_COLOR_SCORE = 90
const ONE_PIECE_FIT_SCORE = 92

const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** The clothes that make a look on their own: a top with a bottom, or a dress. */
function basesFor(pool: Garment[], anchor: Garment | undefined, rule: OccasionRule): Garment[][] {
  const tops = pool.filter((g) => isTopCandidate(g, rule))
  const bottoms = pool.filter((g) => isBottomCandidate(g, rule))
  const dresses = pool.filter((g) => g.category === 'dresses')

  if (anchor?.category === 'dresses') return [[anchor]]
  const anchorTop = anchor && isTopCandidate(anchor, rule) ? [anchor] : null
  const anchorBottom = anchor && isBottomCandidate(anchor, rule) ? [anchor] : null

  const pairs = (anchorTop ?? tops).flatMap((top) =>
    (anchorBottom ?? bottoms).filter((bottom) => bottom.id !== top.id).map((bottom) => [top, bottom]),
  )
  return anchorTop || anchorBottom ? pairs : [...pairs, ...dresses.map((dress) => [dress])]
}

function scoreFormality(top: Garment, bottom: Garment): number {
  const gap = Math.abs(top.formality - bottom.formality)
  return gap >= 3 ? -28 : gap === 2 ? -12 : 0
}

function bestLayer(layers: Garment[], base: Garment[], occasion: string): Garment | undefined {
  const score = (layer: Garment) => scoreColorPair(layer, base[0]).score + (layer.occasions.includes(occasion) ? 20 : 0)
  return layers.filter((l) => !base.includes(l)).sort((a, b) => score(b) - score(a))[0]
}

interface BaseScore {
  score: number
  note: string
  breakdown: OutfitRecommendation['breakdown']
}

function scoreBase([main, bottom]: Garment[], occasion: string, weather: Weather): BaseScore {
  const base = bottom ? [main, bottom] : [main]
  const occasionScore = Math.max(
    0,
    Math.round(average(base.map((g) => (g.occasions.includes(occasion) ? 95 : 42))) + (bottom ? scoreFormality(main, bottom) : 0)),
  )
  const weatherScore = Math.round(average(base.map((g) => scoreWeather(g, weather))))
  const color = bottom ? scoreColorPair(main, bottom) : { score: ONE_COLOR_SCORE, note: 'one piece, nothing to match' }
  const colorScore = Math.max(0, Math.min(100, color.score + (bottom ? scorePatternPair(main, bottom) : 0)))
  const fitScore = bottom ? scoreFitPair(main, bottom) : ONE_PIECE_FIT_SCORE
  const conditionScore = Math.round(average(base.map(scoreCondition)))
  return {
    score: Math.round(occasionScore * 0.34 + weatherScore * 0.24 + colorScore * 0.22 + fitScore * 0.1 + conditionScore * 0.1),
    note: color.note,
    breakdown: { occasion: occasionScore, weather: weatherScore, color: colorScore, fit: fitScore, condition: conditionScore },
  }
}

/** How many partners make a look of at least `min` with this piece. Stops counting at `max`, which keeps it quick. */
export function countPartners(piece: Garment, partners: Garment[], { id, rule }: OccasionDef, min: number, max: number): number {
  let found = 0
  for (const partner of partners) {
    const pair = piece.category === 'bottoms' ? [partner, piece] : [piece, partner]
    if (scoreBase(pair, id, rule.weather).score >= min && ++found === max) break
  }
  return found
}

/** Only clothes the wearer owns, except the anchor: that can be something still in the shop. */
export function recommendOutfits(
  garments: Garment[],
  query: RecommendationQuery,
  allowedIds: Set<string> | null,
  occasions: OccasionDef[],
): OutfitRecommendation[] {
  const { occasion, weather } = query
  const rule = occasionRule(occasion, occasions)
  const label = occasionLabel(occasion, occasions)
  const pool = garments.filter((g) => {
    if (!g.owned) return false
    if (allowedIds && !allowedIds.has(g.id)) return false
    return g.triageStatus !== 'toss' && g.triageStatus !== 'donate'
  })

  const anchor = query.anchorItemId ? garments.find((g) => g.id === query.anchorItemId) : undefined
  const layers = pool.filter((g) => isLayerCandidate(g, weather))
  const footwear = pool.find((g) => g.category === 'footwear' && g.occasions.includes(occasion))

  const candidates = basesFor(pool, anchor, rule).map((base): OutfitRecommendation => {
    const [main, bottom] = base
    const { score, note, breakdown } = scoreBase(base, occasion, weather)

    const items: OutfitItemRef[] = bottom
      ? [
          { garmentId: main.id, slot: 'top', tucked: rule.tuck && main.formality >= 3 },
          { garmentId: bottom.id, slot: 'bottom' },
        ]
      : [{ garmentId: main.id, slot: 'dress' }]

    // Add a matching layer when weather calls for it or anchor is outerwear
    const layer = anchor?.category === 'outerwear' ? anchor : weather === 'cool' ? bestLayer(layers, base, occasion) : undefined
    if (layer) items.push({ garmentId: layer.id, slot: 'layer' })
    if (footwear) items.push({ garmentId: footwear.id, slot: 'footwear' })

    const breathPart =
      weather === 'hot' && Math.min(...base.map((g) => g.breathability)) >= 4
        ? 'breathable for heat'
        : weather === 'cool' && (layer || main.weight !== 'light')
          ? 'warm layered fit'
          : 'balanced weight'

    const title = bottom
      ? `${main.colorName.split(' ')[0]} ${main.subcategory || 'top'} + ${bottom.colorName.toLowerCase()} ${bottom.subcategory || 'bottom'}`
      : `${main.colorName} ${main.subcategory || 'dress'}`

    return {
      id: `rec:${base.map((g) => g.id).join(':')}`,
      name: `${label}: ${title}`,
      occasion,
      weather,
      score,
      rationale: `${note}; ${breathPart}.`,
      items,
      breakdown,
    }
  })

  candidates.sort((a, b) => b.score - a.score)
  const limit = query.limit ?? 8
  return pickVaried(candidates, limit, anchor ? limit : 2)
}

/** The best looks first, without the same top or bottom over and over, then topped up from the rest. */
function pickVaried(candidates: OutfitRecommendation[], limit: number, maxPerGarment: number): OutfitRecommendation[] {
  const picked = new Set<OutfitRecommendation>()
  const usage = new Map<string, number>()
  for (const c of candidates) {
    if (picked.size >= limit) break
    const worn = c.items.filter((i) => i.slot === 'top' || i.slot === 'bottom').map((i) => `${i.slot}:${i.garmentId}`)
    if (worn.some((id) => (usage.get(id) ?? 0) >= maxPerGarment)) continue
    picked.add(c)
    for (const id of worn) usage.set(id, (usage.get(id) ?? 0) + 1)
  }
  for (const c of candidates) {
    if (picked.size >= limit) break
    picked.add(c)
  }
  return [...picked]
}
