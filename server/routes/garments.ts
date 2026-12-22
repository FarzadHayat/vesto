import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { Hono } from 'hono'
import { parseGarmentPatch } from '../../shared/garments.ts'
import { CATEGORIES, PHOTO_ROLES, TRIAGE_STATUSES } from '../../shared/types.ts'
import type { Garment } from '../../shared/types.ts'
import { AiError } from '../ai/index.ts'
import { addGarmentPhoto, badRequest, newStem, PHOTO_EXTENSIONS, readObject, readPhoto, valid, type AppContext } from './context.ts'

export function garmentRoutes(app: Hono, ctx: AppContext) {
  const { db, ai, dataDir, config, turn } = ctx

  app.get('/api/items', (c) => {
    const { category, occasion } = c.req.query()
    const q = (c.req.query('q') ?? '').trim().toLowerCase()
    let items = db.listGarments()
    if (category && category !== 'all') items = items.filter((g) => g.category === category)
    if (occasion) items = items.filter((g) => g.occasions.includes(occasion))
    if (q) {
      items = items.filter((g) =>
        [g.name, g.brand, g.colorName, g.subcategory, g.fabric, g.size, g.notes]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    }
    return c.json({ items })
  })

  app.get('/api/items/:id', (c) => {
    const item = db.getGarment(c.req.param('id'))
    if (!item) return c.json({ error: 'Not found' }, 404)
    return c.json({ item })
  })

  app.post('/api/items', async (c) => {
    const body = await readObject(c)
    const garment = valid(() => parseGarmentPatch(body))
    const { name, category } = garment
    if (!name || !category) return badRequest('name and category are required')
    return c.json({ item: db.createGarment({ ...garment, name, category }) }, 201)
  })

  app.patch('/api/items/:id', async (c) => {
    const body = await readObject(c)
    const item = db.updateGarment(c.req.param('id'), valid(() => parseGarmentPatch(body)))
    if (!item) return c.json({ error: 'Not found' }, 404)
    return c.json({ item, audit: db.getAudit() })
  })

  app.patch('/api/items/:id/triage', async (c) => {
    const { status } = await readObject(c)
    const triageStatus = TRIAGE_STATUSES.find((s) => s === status)
    if (!triageStatus) return badRequest('Invalid triage status')
    const item = db.updateGarment(c.req.param('id'), { triageStatus })
    if (!item) return c.json({ error: 'Not found' }, 404)
    return c.json({ item, audit: db.getAudit() })
  })

  app.delete('/api/items/:id', (c) => {
    if (!db.deleteGarment(c.req.param('id'))) return c.json({ error: 'Not found' }, 404)
    return c.json({ ok: true })
  })

  app.post('/api/items/:id/photos', turn, async (c) => {
    const id = c.req.param('id')
    if (!db.getGarment(id)) return c.json({ error: 'Not found' }, 404)
    const { photo, fields } = await readPhoto(c)
    const role = PHOTO_ROLES.find((r) => r === fields.role) ?? 'front'
    const stem = newStem()
    const garment = () => db.getGarment(id) ?? badRequest('This item was deleted in the meantime')
    const added = await addGarmentPhoto(ctx, photo, { stem, role, file: `${stem}.webp`, garment })
    return c.json({ photo: added, item: db.getGarment(id) }, 201)
  })

  app.delete('/api/items/:id/photos/:photoId', (c) => {
    if (!db.deletePhoto(c.req.param('id'), c.req.param('photoId'))) return c.json({ error: 'Not found' }, 404)
    return c.json({ ok: true })
  })

  // A new garment from nothing but its photo. The details come from AI when it is set up.
  app.post('/api/garments/from-photo', turn, async (c) => {
    const { photo, fields } = await readPhoto(c)
    const category = CATEGORIES.find((k) => k === fields.category) ?? 'tops'
    const stem = newStem()
    const added = await addGarmentPhoto(ctx, photo, { stem, role: 'front', file: `${stem}.webp`, garment: () => db.createGarment({ name: 'New item', category }) })

    let described = false
    let message: string | undefined
    if (ai.describeReady()) {
      try {
        const upright = await readFile(join(dataDir, added.originalUrl))
        const { value: details, notice } = await ai.describeGarment(upright, db.getSettings().occasions)
        db.updateGarment(added.garmentId, details)
        described = true
        message = notice ?? undefined
      } catch (err) {
        console.error(`Describing ${added.garmentId} failed: ${err instanceof Error ? err.message : String(err)}`)
        message = err instanceof AiError ? err.message : 'The details could not be filled in. Add them yourself.'
      }
    }
    return c.json({ item: db.getGarment(added.garmentId), described, message }, 201)
  })

  // One run at a time. A second request looks again afterwards, so it finds photos that came later and none twice.
  let lastImport: Promise<unknown> = Promise.resolve()
  app.post('/api/sync/inbox', async (c) => {
    const run = lastImport.then(importInbox)
    lastImport = run.catch(() => {})
    return c.json(await run)
  })

  async function importInbox() {
    const { inboxDir } = config
    mkdirSync(inboxDir, { recursive: true })
    const names = readdirSync(inboxDir).filter((name) => !name.startsWith('.') && PHOTO_EXTENSIONS.has(extname(name).toLowerCase()))
    const imported: string[] = []
    const failed: Array<{ file: string; error: string }> = []
    for (const name of names) {
      if (db.hasPhotoFile(name)) continue
      // Two names can look the same once cleaned up, so a mark of the real one goes with it
      const mark = createHash('sha256').update(name).digest('hex').slice(0, 8)
      const stem = `inbox_${name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}_${mark}`
      const garment = (): Garment =>
        db.createGarment({
          name: `New import (${name.replace(/\.[^.]+$/, '')})`,
          category: 'tops',
          subcategory: 'untagged',
          notes: 'Imported from the import folder. Check the category and details.',
        })
      try {
        const added = await addGarmentPhoto(ctx, readFileSync(join(inboxDir, name)), { stem, role: 'front', file: name, garment })
        imported.push(added.garmentId)
      } catch (err) {
        // The file stays in the folder, so it can be looked at and tried again
        failed.push({ file: name, error: err instanceof Error ? err.message : String(err) })
      }
    }
    return { inboxDir, scanned: names.length, imported, failed }
  }
}
