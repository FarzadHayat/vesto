import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { Context, MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { GarmentPhoto, PhotoRole } from '../../shared/types.ts'
import { AiError, type Ai, type GarmentDescription } from '../ai/index.ts'
import type { VestoConfig } from '../config.ts'
import type { VestoDb } from '../db.ts'
import type { ImageProcessor } from '../images/process.ts'
import type { Renderer } from '../render.ts'
import type { RenderQueue } from '../renderQueue.ts'
import type { Web } from '../shop/web.ts'

/** What the routes work with. */
export interface AppContext {
  db: VestoDb
  dataDir: string
  demoDir: string
  config: VestoConfig
  ai: Ai
  images: ImageProcessor
  renderer: Renderer
  renders: RenderQueue
  /** Opens pages and pictures of shops. */
  web: Web
  /** In front of every route that takes a photo. */
  turn: MiddlewareHandler
}

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024
export const PHOTO_EXTENSIONS = new Set(['.heic', '.heif', '.avif', '.jpg', '.jpeg', '.png', '.webp'])

export function badRequest(message: string): never {
  throw new HTTPException(400, { message })
}

/** Runs a validator from shared/ and answers 400 with its message when the input is bad. */
export function valid<T>(parse: () => T): T {
  try {
    return parse()
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : 'Invalid input')
  }
}

export async function readObject(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => badRequest('The request is not valid JSON'))
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return badRequest('Expected an object')
  return body as Record<string, unknown>
}

/** The uploaded photo, plus the other form fields. The file's own name is never used for a path. */
export async function readPhoto(c: Context): Promise<{ photo: Buffer; fields: Record<string, unknown> }> {
  const { file, ...fields } = await c.req.parseBody().catch(() => badRequest('Send the photo as a form with a file field'))
  if (!(file instanceof File)) return badRequest('Send the photo as a form with a file field')
  return { photo: await photoIn(file), fields }
}

export async function photoIn(file: File): Promise<Buffer> {
  // Browsers leave the type of a HEIC photo empty, so its extension counts too. The decoder has the final say.
  const isImage = file.type.startsWith('image/') || PHOTO_EXTENSIONS.has(extname(file.name).toLowerCase())
  if (!isImage || file.type === 'image/svg+xml') return badRequest('Only photos can be added')
  return Buffer.from(await file.arrayBuffer())
}

/** Each waiting photo stays in memory, so only a few may wait. Turned away before the photo is read. */
export function limitPhotos(max = 6): MiddlewareHandler {
  let inHand = 0
  return async (c, next) => {
    if (inHand >= max) {
      return c.json({ error: 'Several photos are already being worked on. Wait a minute, then try again.' }, 429, { 'Retry-After': '60' })
    }
    inHand++
    try {
      await next()
    } finally {
      inHand--
    }
  }
}

export const newStem = () => `up_${randomUUID()}`

/** Cuts a photo out and files it under a garment. `file` is the name it is remembered by. */
export async function addGarmentPhoto(
  { db, images }: Pick<AppContext, 'db' | 'images'>,
  photo: Buffer,
  { stem, role, file, garment }: { stem: string; role: PhotoRole; file: string; garment: () => { id: string; photos: unknown[] } },
) {
  const processed = await images.garmentPhoto(photo, stem, role)
  const { id, photos } = garment()
  return db.addPhoto({ id: `${id}:${stem}`, garmentId: id, file, role, ...processed, sortOrder: photos.length })
}

/** What AI makes of a photo that was just added. Never fails: a piece without details is still a piece. */
export async function describeAdded(
  { ai, db, dataDir }: Pick<AppContext, 'ai' | 'db' | 'dataDir'>,
  { garmentId, originalUrl }: GarmentPhoto,
): Promise<{ details: GarmentDescription | null; message?: string }> {
  if (!ai.describeReady()) return { details: null }
  try {
    const { value, notice } = await ai.describeGarment(await readFile(join(dataDir, originalUrl)), db.getSettings().occasions)
    return { details: value, message: notice ?? undefined }
  } catch (err) {
    console.error(`Describing ${garmentId} failed: ${err instanceof Error ? err.message : String(err)}`)
    return { details: null, message: err instanceof AiError ? err.message : 'The details could not be filled in. Add them yourself.' }
  }
}
