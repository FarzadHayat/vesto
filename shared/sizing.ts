import { isDay } from './dates.ts'
import type { BodyMeasurements, Garment, SizeChart } from './types.ts'

export type MeasureKey = Exclude<keyof BodyMeasurements, 'measuredOn' | 'weighedOn'>

export const MEASURE_LABELS: Record<MeasureKey, string> = {
  heightCm: 'Height',
  weightKg: 'Weight',
  chestCm: 'Chest',
  waistCm: 'Waist',
  hipCm: 'Hip',
  shoulderCm: 'Shoulder width',
  sleeveCm: 'Sleeve length',
  inseamCm: 'Inseam',
  outseamCm: 'Outseam',
  footLeftCm: 'Left foot',
  footRightCm: 'Right foot',
}

export const MEASURE_KEYS = Object.keys(MEASURE_LABELS) as MeasureKey[]

export const EMPTY_MEASUREMENTS: BodyMeasurements = {
  heightCm: null,
  weightKg: null,
  chestCm: null,
  waistCm: null,
  hipCm: null,
  shoulderCm: null,
  sleeveCm: null,
  inseamCm: null,
  outseamCm: null,
  footLeftCm: null,
  footRightCm: null,
  measuredOn: null,
  weighedOn: null,
}

/** Validates an untrusted partial update. Throws with a readable message on bad input. */
export function parseMeasurementsPatch(input: unknown): Partial<BodyMeasurements> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Expected an object')
  const patch: Partial<BodyMeasurements> = {}
  for (const [key, value] of Object.entries(input)) {
    if (key === 'measuredOn' || key === 'weighedOn') {
      if (value !== null && !isDay(value)) {
        throw new Error(`${key} must be a YYYY-MM-DD date`)
      }
      patch[key] = value
    } else if (Object.hasOwn(MEASURE_LABELS, key)) {
      if (value !== null && !(typeof value === 'number' && value > 0 && value <= 300)) {
        throw new Error(`${key} must be a number between 0 and 300`)
      }
      patch[key as MeasureKey] = value
    } else {
      throw new Error(`Unknown measurement: ${key}`)
    }
  }
  return patch
}

const LEGWEAR = /(pants?|trousers|shorts|tights|joggers?|leggings?|skirts?|skorts?)\b|\b(short|tight)$/i
/** A "short-sleeve shirt" or "tight-fit top" is no pair of shorts or tights. */
const UPPER = /sleeve|shirts?\b|\btops?\b|\btees?\b/i

/** Worn on the legs, going by its category and, for sports clothes, by the words that name it. */
export function isLegwear(g: Pick<Garment, 'category' | 'subcategory'>): boolean {
  if (g.category === 'bottoms' || g.category === 'swimwear') return true
  return g.category === 'activewear' && LEGWEAR.test(g.subcategory.trim()) && !UPPER.test(g.subcategory)
}

const LETTERS = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL']
/** Typical body measurements in cm where each letter size starts, XS first, then where 3XL ends. Brands vary by a few cm. */
const CHARTS: Record<SizeChart, { chest: number[]; waist: number[] }> = {
  mens: { chest: [78, 86, 94, 102, 110, 118, 126, 134], waist: [63, 71, 79, 87, 95, 103, 111, 119] },
  womens: { chest: [78, 84, 90, 97, 104, 112, 120, 128], waist: [60, 66, 72, 79, 86, 94, 102, 110] },
}
const INCH_SIZE_STEP_CM = 8

const ALIASES: Record<string, string> = {
  'X-SMALL': 'XS', XSMALL: 'XS',
  SMALL: 'S', SM: 'S',
  MEDIUM: 'M', MD: 'M',
  LARGE: 'L', LG: 'L',
  'X-LARGE': 'XL', XLARGE: 'XL',
  XXL: '2XL', XXXL: '3XL',
}

/** Women's numbers such as 10 or 38 are dress sizes that differ by country, so only the usual jeans sizes count as inches. */
function isWaistInches(size: string, sizeChart: SizeChart): boolean {
  if (!/^\d{2}$/.test(size)) return false
  return sizeChart === 'mens' || (Number(size) >= 23 && Number(size) <= 33)
}

export interface FitCheck {
  verdict: 'good' | 'small' | 'large'
  /** How many sizes away from the body, 0 when good. */
  sizesOff: number
  text: string
}

/** Compares a tagged size with the wearer's chest or waist. Null when there is nothing to compare. */
export function checkFit(
  g: Pick<Garment, 'category' | 'subcategory' | 'size' | 'fit'>,
  body: BodyMeasurements | null,
  sizeChart: SizeChart,
): FitCheck | null {
  if (!body || !g.size) return null
  const usesWaist = isLegwear(g) || g.category === 'underwear'
  if (!usesWaist && !['tops', 'dresses', 'outerwear', 'activewear'].includes(g.category)) return null
  const part = usesWaist ? 'waist' : 'chest'
  const mine = usesWaist ? body.waistCm : body.chestCm
  if (mine == null) return null

  const raw = g.size.trim().toUpperCase()
  const index = LETTERS.indexOf(ALIASES[raw] ?? raw)
  let from: number
  let to: number
  let step: number
  if (index >= 0) {
    ;[from, to] = CHARTS[sizeChart][part].slice(index)
    step = to - from
  } else if (usesWaist && isWaistInches(raw, sizeChart)) {
    from = Math.round(Number(raw) * 2.54 - 2)
    to = from + 5
    step = INCH_SIZE_STEP_CM
  } else {
    return null
  }

  const text = `Size ${g.size} usually suits a ${from} to ${to} cm ${part}. Yours is ${mine} cm.`
  const gap = mine < from ? from - mine : mine > to ? mine - to : 0
  const sizesOff = Math.ceil(gap / step)
  if (sizesOff === 0) return { verdict: 'good', sizesOff, text }
  const verdict = mine < from ? 'large' : 'small'
  if (verdict === 'large' && sizesOff === 1 && (g.fit === 'relaxed' || g.fit === 'oversized')) {
    return { verdict: 'good', sizesOff: 0, text: `${text} One size up is normal for a ${g.fit} cut.` }
  }
  return { verdict, sizesOff, text }
}

/** One line for image prompts and agents. */
export function describeBody(b: BodyMeasurements): string {
  return MEASURE_KEYS.filter((k) => b[k] != null)
    .map((k) => `${MEASURE_LABELS[k].toLowerCase()} ${b[k]} ${k === 'weightKg' ? 'kg' : 'cm'}`)
    .join(', ')
}
