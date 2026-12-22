import { checkFit } from './sizing.ts'
import { countPartners } from './stylist.ts'
import type { AuditFindingItem, AuditReport, BodyMeasurements, DuplicateGroup, Garment, Settings } from './types.ts'

function hexToRgb(hex: string): [number, number, number] {
  const c = hex.replace('#', '')
  return [
    parseInt(c.slice(0, 2), 16),
    parseInt(c.slice(2, 4), 16),
    parseInt(c.slice(4, 6), 16),
  ]
}

function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a)
  const [r2, g2, b2] = hexToRgb(b)
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2)
}

function conditionRank(g: Garment): number {
  switch (g.condition) {
    case 'like-new':
      return 4
    case 'good':
      return 3
    case 'worn':
      return 2
    case 'retire-candidate':
      return 1
  }
}

export function runAudit(
  all: Garment[],
  measurements: BodyMeasurements | null,
  { sizeChart, occasions }: Pick<Settings, 'sizeChart' | 'occasions'>,
): AuditReport {
  const garments = all.filter((g) => g.owned)
  const totalItems = garments.length
  const totalPieces = garments.reduce((sum, g) => sum + Math.max(1, g.quantity), 0)
  const cleared = garments.filter((g) => g.triageStatus === 'donate' || g.triageStatus === 'toss')
  const markedClearCount = cleared.length
  const markedClearPieces = cleared.reduce((sum, g) => sum + Math.max(1, g.quantity), 0)
  const reductionPercent = totalPieces > 0 ? Math.round((markedClearPieces / totalPieces) * 100) : 0

  // 1. Wear / aging candidates
  const wearCandidates: AuditFindingItem[] = garments
    .filter((g) => g.condition === 'worn' || g.condition === 'retire-candidate')
    .sort((a, b) => conditionRank(a) - conditionRank(b))
    .map((g) => ({
      garmentId: g.id,
      reason: g.conditionNote || (g.condition === 'retire-candidate' ? 'Shows heavy wear in photos' : 'Noticeable wear'),
      severity: g.condition === 'retire-candidate' ? 'high' : 'medium',
    }))

  // 2. Duplicate / overlapping role clusters (skip towels & underwear multi-packs from naive duplicate flagging)
  const duplicateGroups: DuplicateGroup[] = []
  const clusterPool = garments.filter((g) => g.category !== 'towels' && g.category !== 'underwear')
  const visited = new Set<string>()
  for (let i = 0; i < clusterPool.length; i++) {
    const base = clusterPool[i]
    if (visited.has(base.id)) continue
    const group: Garment[] = [base]
    for (let j = i + 1; j < clusterPool.length; j++) {
      const other = clusterPool[j]
      if (visited.has(other.id)) continue
      const sameSub =
        base.category === other.category &&
        base.subcategory.toLowerCase() === other.subcategory.toLowerCase()
      const closeColor = colorDistance(base.colorHex, other.colorHex) < 62
      const samePatternRole =
        base.pattern === other.pattern ||
        (base.pattern === 'solid' && other.pattern === 'textured') ||
        (base.pattern === 'textured' && other.pattern === 'solid')
      if (sameSub && closeColor && samePatternRole) {
        group.push(other)
        visited.add(other.id)
      }
    }
    if (group.length >= 2) {
      visited.add(base.id)
      const best = [...group].sort((a, b) => {
        const scoreA = conditionRank(a) * 10 + a.breathability + (a.favorite ? 5 : 0)
        const scoreB = conditionRank(b) * 10 + b.breathability + (b.favorite ? 5 : 0)
        return scoreB - scoreA
      })[0]
      duplicateGroups.push({
        id: `dup:${base.category}:${base.subcategory}:${base.id}`,
        label: `${base.colorName} ${base.subcategory}`,
        reason: `${group.length} very similar pieces in ${base.category}. Keep the best-condition one.`,
        garmentIds: group.map((g) => g.id),
        keepSuggestionId: best.id,
      })
    }
  }

  // 3. Orphans: tops & bottoms that rarely show up in strong outfits. A dress needs no partner.
  const pairable = garments.filter(
    (g) => (g.category === 'tops' || g.category === 'bottoms') && g.triageStatus !== 'donate' && g.triageStatus !== 'toss',
  )
  const pairableTops = pairable.filter((g) => g.category === 'tops')
  const pairableBottoms = pairable.filter((g) => g.category === 'bottoms')
  const strongMatches = (g: Garment) => {
    const partners = g.category === 'tops' ? pairableBottoms : pairableTops
    return occasions.reduce((sum, occasion) => sum + countPartners(g, partners, occasion, 76, 3), 0)
  }
  // Fewer occasions give fewer chances to match, so "rarely" follows how many there are
  const rarely = Math.floor(occasions.length / 3)
  const orphans: AuditFindingItem[] = pairable
    .map((g) => ({ g, matches: strongMatches(g) }))
    .filter(({ matches }) => matches <= rarely)
    .sort((a, b) => a.matches - b.matches)
    .map(({ g, matches }) => ({
      garmentId: g.id,
      reason: `Only ${matches} strong outfit match(es) across active occasions.`,
      severity: matches === 0 ? 'high' : 'low',
    }))

  // 4. Tagged sizes that do not suit the wearer's measurements, worst first
  const sizeOutliers: AuditFindingItem[] = garments
    .flatMap((g) => {
      const fit = checkFit(g, measurements, sizeChart)
      return fit && fit.verdict !== 'good' ? [{ g, fit }] : []
    })
    .sort((a, b) => b.fit.sizesOff - a.fit.sizesOff)
    .map(({ g, fit }) => ({
      garmentId: g.id,
      reason: `Probably too ${fit.verdict}. ${fit.text}`,
      severity: fit.sizesOff >= 2 ? 'medium' : 'low',
    }))

  return {
    totalItems,
    totalPieces,
    markedClearCount,
    markedClearPieces,
    reductionPercent,
    wearCandidates,
    duplicateGroups,
    orphans,
    sizeOutliers,
  }
}

export interface PendingDecision {
  garmentId: string
  /** Why the audit flagged it. Empty when nothing is wrong and it just has no decision yet. */
  reasons: string[]
}

/** Every piece without a keep, donate or toss decision, flagged pieces first. */
export function pendingDecisions(garments: Garment[], audit: AuditReport): PendingDecision[] {
  const byId = new Map(garments.map((g) => [g.id, g]))
  const reasons = new Map<string, string[]>()
  for (const g of garments) if (g.owned && g.triageStatus === 'undecided') reasons.set(g.id, [])
  const add = (id: string, reason: string) => reasons.get(id)?.push(reason)

  for (const f of [...audit.wearCandidates, ...audit.sizeOutliers]) add(f.garmentId, f.reason)
  for (const group of audit.duplicateGroups) {
    const staying = group.garmentIds.filter((id) => !['donate', 'toss'].includes(byId.get(id)?.triageStatus ?? 'toss'))
    const others = staying.length - 1
    if (others < 1) continue
    for (const id of staying) {
      add(id, `Similar to ${others} other${others === 1 ? '' : 's'} you still have.${id === group.keepSuggestionId ? ' This is the best one.' : ''}`)
    }
  }
  for (const f of audit.orphans) add(f.garmentId, f.reason)

  const all = [...reasons].map(([garmentId, list]) => ({ garmentId, reasons: list }))
  return [...all.filter((p) => p.reasons.length > 0), ...all.filter((p) => p.reasons.length === 0)]
}
