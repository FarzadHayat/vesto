import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_OCCASIONS } from '../shared/settings.ts'
import { parseGarmentPatch } from '../shared/garments.ts'
import { parseTripPatch } from '../shared/trips.ts'
import { VestoDb } from './db.ts'
import { loadDemo, type DemoFile } from './demo.ts'

it('ships a demo wardrobe that is complete', () => {
  const demoDir = resolve(import.meta.dirname, '../demo')
  const demo = JSON.parse(readFileSync(join(demoDir, 'wardrobe.json'), 'utf8')) as DemoFile
  const ids = [...demo.garments, ...demo.outfits, demo.trip].map((x) => x.id)
  expect(ids.filter((id) => !id.startsWith('demo-'))).toEqual([])
  const occasions = [...demo.garments.flatMap((g) => g.occasions), ...demo.outfits.map((o) => o.occasion)]
  expect(DEFAULT_OCCASIONS.map((o) => o.id)).toEqual(expect.arrayContaining(occasions))
  for (const g of demo.garments) parseGarmentPatch(g)
  parseTripPatch(demo.trip)

  const dataDir = mkdtempSync(join(tmpdir(), 'vesto-demo-'))
  const db = new VestoDb(dataDir)
  try {
    loadDemo(db, demoDir)
    expect(db.listGarments()).toHaveLength(demo.garments.length)
    expect(db.listOutfits().map((o) => o.items.length).sort()).toEqual(demo.outfits.map((o) => o.items.length).sort())
    expect(db.getCollection(demo.trip.id)?.items).toHaveLength(demo.trip.items.length)
  } finally {
    db.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
