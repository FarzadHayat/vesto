import type { Hono } from 'hono'
import { checkTripDates, parseTripItems, parseTripPatch } from '../../shared/trips.ts'
import { badRequest, readObject, valid, type AppContext } from './context.ts'

export function tripRoutes(app: Hono, { db }: AppContext) {
  app.get('/api/collections', (c) => c.json({ collections: db.listCollections() }))

  app.get('/api/collections/:id', (c) => {
    const collection = db.getCollection(c.req.param('id'))
    if (!collection) return c.json({ error: 'Not found' }, 404)
    return c.json({ collection })
  })

  app.post('/api/collections', async (c) => {
    const body = await readObject(c)
    const trip = valid(() => {
      const parsed = parseTripPatch(body)
      checkTripDates(parsed)
      return parsed
    })
    const name = trip.name ?? badRequest('name is required')
    return c.json({ collection: db.createCollection({ ...trip, name, id: typeof body.id === 'string' ? body.id : undefined }) }, 201)
  })

  app.patch('/api/collections/:id', async (c) => {
    const id = c.req.param('id')
    const existing = db.getCollection(id)
    if (!existing) return c.json({ error: 'Not found' }, 404)
    const body = await readObject(c)
    const patch = valid(() => {
      const parsed = parseTripPatch(body)
      checkTripDates({ ...existing, ...parsed })
      return parsed
    })
    return c.json({ collection: db.updateCollection(id, patch) })
  })

  app.put('/api/collections/:id/items', async (c) => {
    const { items, mode } = await readObject(c)
    const collection = db.setCollectionItems(c.req.param('id'), valid(() => parseTripItems(items)), mode === 'replace' ? 'replace' : 'merge')
    if (!collection) return c.json({ error: 'Not found' }, 404)
    return c.json({ collection })
  })

  app.delete('/api/collections/:id/items/:garmentId', (c) => {
    const collection = db.removeCollectionItem(c.req.param('id'), c.req.param('garmentId'))
    if (!collection) return c.json({ error: 'Not found' }, 404)
    return c.json({ collection })
  })

  app.delete('/api/collections/:id', (c) => {
    if (!db.deleteCollection(c.req.param('id'))) return c.json({ error: 'Not found' }, 404)
    return c.json({ ok: true })
  })
}
