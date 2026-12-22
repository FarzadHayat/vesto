import { useMemo } from 'react'
import { lookKey } from '../../shared/looks.ts'
import { useVestoStore } from '../store.ts'

/** Looks by their pieces: the finished photo and the one being made, if any. */
export function useLooks() {
  const garments = useVestoStore((s) => s.garments)
  const outfits = useVestoStore((s) => s.outfits)
  const jobs = useVestoStore((s) => s.renderJobs)
  return useMemo(
    () => ({
      byId: new Map(garments.map((g) => [g.id, g])),
      photos: new Map(outfits.filter((o) => o.renderUrl).map((o) => [lookKey(o.items), o])),
      jobs: new Map(jobs.map((j) => [lookKey(j.items), j])),
    }),
    [garments, outfits, jobs],
  )
}
