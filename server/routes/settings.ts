import type { Context, Hono } from 'hono'
import { parseSettingsPatch } from '../../shared/settings.ts'
import { parseMeasurementsPatch } from '../../shared/sizing.ts'
import { AiError } from '../ai/index.ts'
import { loadDemo, unloadDemo } from '../demo.ts'
import { getPerson, removePerson } from '../person.ts'
import { badRequest, readObject, readPhoto, valid, type AppContext } from './context.ts'

export function settingsRoutes(app: Hono, { db, ai, images, dataDir, demoDir, turn }: AppContext) {
  app.get('/api/settings', (c) => c.json({ settings: db.getSettings() }))
  app.patch('/api/settings', async (c) => {
    const body = await readObject(c)
    const patch = valid(() => parseSettingsPatch(body))
    const known = ai.status().providers.map((p) => p.id)
    for (const id of [patch.ai?.provider, patch.ai?.fallback]) if (id && !known.includes(id)) return badRequest(`Unknown AI service: ${id}`)
    return c.json({ settings: db.updateSettings(patch) })
  })

  app.get('/api/measurements', (c) => c.json({ measurements: db.getMeasurements() }))
  app.patch('/api/measurements', async (c) => {
    const body = await readObject(c)
    const measurements = db.updateMeasurements(valid(() => parseMeasurementsPatch(body)))
    return c.json({ measurements, audit: db.getAudit() })
  })

  app.put('/api/person/photo', turn, async (c) => {
    const { photo } = await readPhoto(c)
    await images.personPhoto(photo)
    return c.json({ person: getPerson(dataDir) })
  })
  app.delete('/api/person/photo', (c) => {
    removePerson(dataDir)
    return c.json({ person: null })
  })
  // The cutout model is downloaded with the first photo, which takes a while
  app.get('/api/images/status', (c) => c.json(images.modelStatus()))

  const isKeyProvider = (c: Context) => ai.status().providers.some((p) => p.id === c.req.param('id') && p.kind === 'key')
  app.get('/api/ai', (c) => c.json(ai.status()))
  app.put('/api/ai/:id/key', async (c) => {
    if (!isKeyProvider(c)) return c.json({ error: 'Not found' }, 404)
    const { key } = await readObject(c)
    if (typeof key !== 'string' || !key.trim()) return badRequest('Paste a key first')
    try {
      await ai.saveKey(c.req.param('id'), key.trim())
    } catch (err) {
      if (err instanceof AiError && err.kind === 'key') return badRequest(err.message)
      throw err
    }
    return c.json(ai.status())
  })
  app.delete('/api/ai/:id/key', (c) => {
    if (!isKeyProvider(c)) return c.json({ error: 'Not found' }, 404)
    ai.removeKey(c.req.param('id'))
    return c.json(ai.status())
  })

  app.post('/api/demo', (c) => {
    if (!db.isEmpty()) return c.json({ error: 'The demo can only be added to an empty wardrobe' }, 409)
    loadDemo(db, demoDir)
    return c.json({ ok: true }, 201)
  })
  app.delete('/api/demo', (c) => {
    if (!unloadDemo(db)) return c.json({ error: 'The demo wardrobe is not loaded' }, 404)
    return c.json({ ok: true })
  })
}
