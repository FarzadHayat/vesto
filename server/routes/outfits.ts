import type { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { checkLook } from '../../shared/looks.ts'
import { recommendOutfits } from '../../shared/stylist.ts'
import { occasionRule } from '../../shared/settings.ts'
import { OUTFIT_SLOTS, WEATHERS } from '../../shared/types.ts'
import type { Occasion, OutfitItemRef, Weather } from '../../shared/types.ts'
import { DEMO_PREFIX } from '../db.ts'
import type { RenderRequest } from '../render.ts'
import { badRequest, readObject, valid, type AppContext } from './context.ts'

export function outfitRoutes(app: Hono, { db, renderer, renders }: AppContext) {
  function readItems(value: unknown): OutfitItemRef[] {
    if (!Array.isArray(value) || value.length === 0 || value.length > 12) return badRequest('items must be a list of 1 to 12 garments')
    const items = value.map((entry) => {
      const { garmentId, slot, tucked } = (entry ?? {}) as Partial<OutfitItemRef>
      if (typeof garmentId !== 'string') return badRequest('Unknown garment')
      if (!slot || !OUTFIT_SLOTS.includes(slot)) return badRequest(`slot must be one of: ${OUTFIT_SLOTS.join(', ')}`)
      return { garmentId, slot, tucked: Boolean(tucked) }
    })
    return valid(() => checkLook(items, (id) => db.getGarment(id)))
  }

  const readText = (value: unknown, max = 200) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined)
  const readWeather = (value: unknown): Weather | undefined => WEATHERS.find((w) => w === value)
  const readScore = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null)

  /** Without a word on it: the wearer's first occasion, in its usual weather. */
  function setting(occasionInput: unknown, weatherInput: unknown): { occasion: Occasion; weather: Weather } {
    const { occasions } = db.getSettings()
    const occasion = readText(occasionInput) ?? occasions[0].id
    return { occasion, weather: readWeather(weatherInput) ?? occasionRule(occasion, occasions).weather }
  }

  app.get('/api/outfits', (c) => c.json({ outfits: db.listOutfits() }))

  app.get('/api/outfits/recommend', (c) => {
    const { occasion, weather } = setting(c.req.query('occasion'), c.req.query('weather'))
    const collectionId = c.req.query('collectionId') || undefined
    const anchorItemId = c.req.query('anchorItemId') || undefined
    const limit = Math.min(24, Math.max(1, Number(c.req.query('limit')) || 8))

    let allowedIds: Set<string> | null = null
    if (collectionId) {
      const col = db.getCollection(collectionId)
      if (!col) return c.json({ error: 'Collection not found' }, 404)
      allowedIds = new Set(col.items.map((it) => it.garmentId))
    }

    const query = { occasion, weather, collectionId, anchorItemId, limit }
    return c.json({ recommendations: recommendOutfits(db.listGarments(), query, allowedIds, db.getSettings().occasions) })
  })

  app.post('/api/outfits', async (c) => {
    const body = await readObject(c)
    const name = readText(body.name) ?? badRequest('name is required')
    const items = readItems(body.items)
    // The id also names the photo's file
    const { id } = body
    if (id !== undefined && !(typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id) && !id.startsWith(DEMO_PREFIX))) {
      return badRequest('id must be letters, numbers and dashes')
    }
    const outfit = db.saveOutfit({ id, name, items, ...setting(body.occasion, body.weather), notes: readText(body.notes, 2000) ?? null, score: readScore(body.score) })
    return c.json({ outfit }, 201)
  })

  app.patch('/api/outfits/:id', async (c) => {
    const existing = db.getOutfit(c.req.param('id'))
    if (!existing) return c.json({ error: 'Not found' }, 404)
    const body = await readObject(c)
    const outfit = db.saveOutfit({
      ...existing,
      // The saved look knows whether its picture still fits
      renderUrl: undefined,
      name: readText(body.name) ?? existing.name,
      occasion: readText(body.occasion) ?? existing.occasion,
      weather: readWeather(body.weather) ?? existing.weather,
      notes: body.notes === undefined ? existing.notes : (readText(body.notes, 2000) ?? null),
      score: body.score === undefined ? existing.score : readScore(body.score),
      items: body.items === undefined ? existing.items : readItems(body.items),
    })
    return c.json({ outfit })
  })

  app.delete('/api/outfits/:id', (c) => {
    if (!db.deleteOutfit(c.req.param('id'))) return c.json({ error: 'Not found' }, 404)
    return c.json({ ok: true })
  })

  function readRender(body: Record<string, unknown>): RenderRequest {
    return {
      items: readItems(body.items),
      outfitId: readText(body.outfitId),
      name: readText(body.name),
      occasion: readText(body.occasion),
      weather: readWeather(body.weather),
      force: body.force === true,
    }
  }

  const NEEDS = {
    person: 'Add a photo of yourself first.',
    ai: 'Connect an AI service in the settings first.',
  }

  const enqueue = (id: string, request: RenderRequest) => renders.add(id, request.name ?? 'New look', request.items, () => renderer.make(request))

  // Photos made in the background: ask for one, then check the list until its job is gone
  app.get('/api/renders', (c) => c.json({ jobs: renders.list(), notices: renders.notices(), outfits: db.listOutfits() }))

  app.post('/api/renders', async (c) => {
    const request = readRender(await readObject(c))
    const { id, ready } = renderer.find(request)
    if (ready) return c.json({ outfit: ready })
    const needs = renderer.missing()
    if (needs) return c.json({ error: NEEDS[needs], needs }, 409)
    return c.json({ job: enqueue(id, request) }, 202)
  })

  app.delete('/api/renders/:id', (c) => {
    if (!renders.remove(c.req.param('id'))) return c.json({ error: 'Not waiting' }, 409)
    return c.json({ ok: true })
  })

  // One photo in one long request, for agents. It waits its turn with the others.
  async function makeNow(request: RenderRequest) {
    const { id, ready } = renderer.find(request)
    if (ready) return Response.json({ status: 'ready', renderUrl: ready.renderUrl, outfit: ready })
    const needs = renderer.missing()
    if (needs) return Response.json({ error: NEEDS[needs], needs }, { status: 409 })
    enqueue(id, request)
    const made = await renders.finished(id)
    if (!made) throw new HTTPException(409, { message: 'This photo was cancelled.' })
    return Response.json({ status: 'ready', renderUrl: made.outfit.renderUrl, ...made })
  }

  app.post('/api/render', async (c) => makeNow(readRender(await readObject(c))))

  app.post('/api/outfits/:id/render', async (c) => {
    const outfit = db.getOutfit(c.req.param('id'))
    if (!outfit) return c.json({ error: 'Not found' }, 404)
    if (outfit.items.length === 0) return badRequest('This look has no garments left')
    return makeNow({ ...outfit, outfitId: outfit.id })
  })
}
