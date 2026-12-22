import { CATEGORIES } from '../../shared/types.ts'
import type { Category, Collection, CollectionTarget } from '../../shared/types.ts'
import { nextTrip } from '../../shared/trips.ts'
import { CATEGORY_LABELS } from './labels.ts'

/** With no dates yet, plan for a week. */
const USUAL_DAYS = 7

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
const show = (date: string) => day.format(new Date(date))

export function tripDates({ startDate, endDate }: Pick<Collection, 'startDate' | 'endDate'>): string | null {
  if (startDate && endDate) return startDate === endDate ? show(startDate) : `${show(startDate)} to ${show(endDate)}`
  if (startDate) return `From ${show(startDate)}`
  return endDate ? `Until ${show(endDate)}` : null
}

/** Both the first and the last day count. Null until there are two dates in the right order. */
export function tripDays(startDate: string | null, endDate: string | null): number | null {
  if (!startDate || !endDate) return null
  const days = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1
  return days >= 1 ? days : null
}

/** The trip under way or coming up next, else the latest one. */
export function defaultTrip(trips: Collection[], today: string): Collection | null {
  const when = (t: Collection) => t.endDate ?? t.startDate ?? ''
  const latest = () => [...trips].sort((a, b) => when(b).localeCompare(when(a)) || b.createdAt.localeCompare(a.createdAt))[0]
  return nextTrip(trips, today) ?? latest() ?? null
}

/** Soonest first, with undated trips at the end. */
export function byDate(trips: Collection[]): Collection[] {
  const when = (t: Collection) => t.startDate ?? t.endDate ?? '9999'
  return [...trips].sort((a, b) => when(a).localeCompare(when(b)) || a.name.localeCompare(b.name))
}

export type TargetCounts = Partial<Record<Category, number>>

/** How much to bring. Long trips assume a wash about once a week, and only the basics are asked of someone who owns none. */
export function suggestCounts(days: number | null, owned: Set<Category>): TargetCounts {
  const d = days ?? USUAL_DAYS
  const between = (low: number, n: number, high: number) => Math.min(high, Math.max(low, n))
  const counts: TargetCounts = {
    tops: between(1, d, 8),
    bottoms: between(1, Math.ceil(d / 3), 4),
    underwear: between(2, d + 1, 9),
    footwear: d > 3 ? 2 : 1,
  }
  if (owned.has('dresses') && d >= 3) counts.dresses = 1
  if (owned.has('outerwear')) counts.outerwear = 1
  if (owned.has('activewear') && d >= 4) counts.activewear = 2
  if (owned.has('swimwear') && d >= 2) counts.swimwear = 1
  return counts
}

export function countsOf(targets: CollectionTarget[]): TargetCounts {
  return Object.fromEntries(targets.map((t) => [t.category, t.target]))
}

/** Keeps the names already on the packing list. A count of zero takes the line off it. */
export function toTargets(counts: TargetCounts, existing: CollectionTarget[]): CollectionTarget[] {
  return CATEGORIES.flatMap((category) => {
    const target = counts[category] ?? 0
    const label = existing.find((t) => t.category === category)?.label ?? CATEGORY_LABELS[category]
    return target > 0 ? [{ category, target, label }] : []
  })
}
