import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type { CatalogResponse } from '../shared/types.ts'
import { AiError, createAi, type Ai } from './ai/index.ts'
import { loadConfig, type VestoConfig } from './config.ts'
import { VestoDb } from './db.ts'
import { requestGuard, securityHeaders } from './guard.ts'
import { createImageProcessor, CutoutModelError, UnreadableImageError, type ImageProcessor } from './images/process.ts'
import { WorkshopStopped } from './images/workshop.ts'
import { getPerson } from './person.ts'
import { createRenderer } from './render.ts'
import { RenderQueue } from './renderQueue.ts'
import { limitPhotos, MAX_UPLOAD_BYTES, type AppContext } from './routes/context.ts'
import { garmentRoutes } from './routes/garments.ts'
import { describeForAgents } from './routes/llms.ts'
import { outfitRoutes } from './routes/outfits.ts'
import { shopRoutes } from './routes/shop.ts'
import { settingsRoutes } from './routes/settings.ts'
import { tripRoutes } from './routes/trips.ts'
import { fetchPublic, ShopError, type Web } from './shop/web.ts'

const MIME_MAP: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
}

/** Room for the form around the photo itself. */
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024

export interface CreateAppOptions {
  dataDir: string
  distDir: string
  repoRoot: string
  demoDir?: string
  config?: VestoConfig
  ai?: Ai
  images?: ImageProcessor
  renders?: RenderQueue
  web?: Web
}

export function createApp(opts: CreateAppOptions) {
  const dataDir = resolve(opts.dataDir)
  const distDir = resolve(opts.distDir)
  const config = opts.config ?? loadConfig(dataDir)
  const images = opts.images ?? createImageProcessor({ dataDir, model: config.cutoutModel })

  const db = new VestoDb(dataDir)
  const ai = opts.ai ?? createAi({ dataDir, config, getSettings: () => db.getSettings().ai })
  const renders = opts.renders ?? new RenderQueue()
  const context: AppContext = {
    db,
    dataDir,
    demoDir: opts.demoDir ?? join(resolve(opts.repoRoot), 'demo'),
    config,
    ai,
    images,
    renderer: createRenderer({ db, dataDir, ai }),
    renders,
    web: opts.web ?? fetchPublic,
    turn: limitPhotos(),
  }

  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
    if (err instanceof UnreadableImageError) return c.json({ error: err.message }, 400)
    if (err instanceof ShopError) return c.json({ error: err.message }, 422)
    if (err instanceof AiError) return c.json({ error: err.message }, 502)
    if (err instanceof CutoutModelError || err instanceof WorkshopStopped) return c.json({ error: err.message }, 503)
    console.error(err)
    return c.json({ error: 'Something went wrong. The server log has the details.' }, 500)
  })

  app.use('*', securityHeaders)
  app.use('*', requestGuard(config))
  app.use('/api/*', bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: (c) => c.json({ error: 'A photo can be at most 30 MB' }, 413) }))

  app.get('/llms.txt', (c) => c.text(describeForAgents(db)))
  app.get('/api/health', (c) => c.json({ ok: true }))
  app.get('/api/catalog', (c) => c.json({ ...db.getCatalog(), person: getPerson(dataDir), ai: ai.status() } satisfies CatalogResponse))
  app.get('/api/audit', (c) => c.json({ audit: db.getAudit() }))
  garmentRoutes(app, context)
  shopRoutes(app, context)
  outfitRoutes(app, context)
  tripRoutes(app, context)
  settingsRoutes(app, context)

  // Pictures from dataDir/media/*, and nothing else
  const mediaRoot = join(dataDir, 'media')
  app.get('/media/*', async (c) => {
    const full = resolve(mediaRoot, normalize(c.req.path.replace(/^\/media\//, '')).replace(/^\/+/, ''))
    const mime = MIME_MAP[extname(full).toLowerCase()]
    const picture = mime && full.startsWith(mediaRoot + sep) ? await readFile(full).catch(() => null) : null
    if (!picture) return c.text('Not found', 404)
    return c.body(picture, 200, {
      'Content-Type': mime,
      'Cache-Control': 'private, no-transform, max-age=86400',
    })
  })

  // Static built frontend + SPA fallback
  if (existsSync(distDir)) {
    // Built files carry a content hash in their name, so a browser can keep them for good.
    // A missing one falls through to the HTML page below, which must not be kept.
    app.use('/assets/*', async (c, next) => {
      await next()
      if (c.res.ok && !c.res.headers.get('Content-Type')?.startsWith('text/html')) {
        c.header('Cache-Control', 'private, max-age=31536000, immutable')
      }
    })
    app.use('/*', serveStatic({ root: distDir }))
    app.get('*', (c) => {
      if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/media/')) {
        return c.json({ error: 'Not found' }, 404)
      }
      const index = join(distDir, 'index.html')
      if (!existsSync(index)) return c.text('Frontend not built yet', 503)
      return c.html(readFileSync(index, 'utf8'))
    })
  }

  return {
    app,
    db,
    isRendering: () => renders.busy,
    close: async () => {
      await images.close()
      db.close()
    },
  }
}
