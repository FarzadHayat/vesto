import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { lookKey } from '../shared/looks.ts'
import { describeBody } from '../shared/sizing.ts'
import type { BodyMeasurements, Garment, Occasion, Outfit, OutfitItemRef, Weather } from '../shared/types.ts'
import { AiError, type Ai } from './ai/index.ts'
import type { VestoDb } from './db.ts'
import { flattenToPng, saveRender } from './images/refs.ts'
import { getPerson, personPath } from './person.ts'

export interface RenderRequest {
  items: OutfitItemRef[]
  outfitId?: string
  name?: string
  occasion?: Occasion
  weather?: Weather
  force?: boolean
}

interface Piece {
  garment: Garment
  tucked: boolean
  /** Path of its photo, when it has one. */
  photo: string | null
}

interface Reference {
  name: string
  path: string
}

/** A finished photo, and what the wearer should know about how it was made. */
export interface MadePhoto {
  outfit: Outfit
  notice: string | null
}

export type Renderer = ReturnType<typeof createRenderer>

export function createRenderer({ db, dataDir, ai }: { db: VestoDb; dataDir: string; ai: Pick<Ai, 'imageReady' | 'makeImage'> }) {
  const inflight = new Map<string, Promise<MadePhoto>>()

  /** Where a look's photo lives: an outfit already saved with exactly these pieces, the given one first, or a name derived from them. */
  function locate({ items, outfitId }: RenderRequest): { id: string; existing: Outfit | null } {
    const key = lookKey(items)
    const same = db.listOutfits().filter((o) => lookKey(o.items) === key)
    const existing = same.find((o) => o.id === outfitId) ?? same.find((o) => o.renderUrl) ?? same[0] ?? null
    return { id: existing?.id ?? `look-${createHash('sha256').update(key).digest('hex').slice(0, 12)}`, existing }
  }

  function save(id: string, renderUrl: string, { items, name, occasion, weather }: RenderRequest): Outfit {
    const existing = db.getOutfit(id)
    return db.saveOutfit({
      id,
      name: existing?.name || name || nameOf(items),
      occasion: existing?.occasion || occasion || db.getSettings().occasions[0].id,
      weather: existing?.weather || weather || 'mild',
      notes: existing?.notes ?? null,
      renderUrl,
      score: existing?.score ?? null,
      items: existing?.items ?? items,
    })
  }

  function nameOf(items: OutfitItemRef[]): string {
    const names = items.map((i) => db.getGarment(i.garmentId)).filter((g) => g !== null).map((g) => `${g.colorName} ${g.subcategory}`)
    return names.slice(0, 2).join(' + ') || 'New look'
  }

  function pieceOf(ref: OutfitItemRef): Piece[] {
    const garment = db.getGarment(ref.garmentId)
    if (!garment) return []
    const front = garment.photos.find((p) => p.role === 'front') ?? garment.photos[0]
    const path = front && join(dataDir, 'media', front.url.replace(/^\/media\//, ''))
    return [{ garment, tucked: Boolean(ref.tucked), photo: path && existsSync(path) ? path : null }]
  }

  async function draw(req: RenderRequest): Promise<MadePhoto> {
    const person: Reference = { name: '1-person.png', path: personPath(dataDir) }
    const pieces = req.items.flatMap(pieceOf).map((piece, i) => ({
      ...piece,
      reference: piece.photo ? { name: `${i + 2}-${piece.garment.category}.png`, path: piece.photo } : null,
    }))
    if (pieces.length === 0) throw new Error('Selected garments were not found')

    const references = [person, ...pieces.flatMap((p) => p.reference ?? [])]
    const { value: raw, notice } = await ai.makeImage({
      prompt: buildPrompt(person.name, db.getMeasurements(), pieces),
      images: await Promise.all(references.map(async ({ name, path }) => ({ name, png: await flattenToPng(path) }))),
    })
    // That took a while: clothes may be gone, and the look it was for may have changed
    const items = req.items.filter((i) => db.getGarment(i.garmentId))
    if (pieces.some((p) => !p.garment.owned && !db.getGarment(p.garment.id))) {
      throw new AiError('bad-response', 'You removed a piece while this photo was being made.')
    }
    if (items.length === 0) throw new AiError('bad-response', 'The clothes for this photo were deleted in the meantime.')
    const finished = { ...req, items }
    const { id } = locate(finished)
    // An id from an older version is not certain to be a safe file name
    const file = `${basename(id)}.webp`
    await saveRender(raw, join(dataDir, 'media/renders', file))
    return { outfit: save(id, `/media/renders/${file}?v=${Date.now()}`, finished), notice }
  }

  return {
    /** What still has to be set up before a photo can be made. */
    missing(): 'person' | 'ai' | null {
      if (!getPerson(dataDir)) return 'person'
      return ai.imageReady() ? null : 'ai'
    },

    /** The photo's id, plus the finished outfit when the photo has already been made. */
    find(req: RenderRequest): { id: string; ready: Outfit | null } {
      const { id, existing } = locate(req)
      if (req.force) return { id, ready: null }
      if (existing?.renderUrl) return { id, ready: existing }
      const file = `${basename(id)}.webp`
      if (!existsSync(join(dataDir, 'media/renders', file))) return { id, ready: null }
      return { id, ready: save(id, `/media/renders/${file}`, req) }
    },

    /** Makes the photo, or returns the one there is. Throws an AiError when the provider fails. */
    async make(req: RenderRequest): Promise<MadePhoto> {
      const { id, ready } = this.find(req)
      if (ready) return { outfit: ready, notice: null }
      const active = inflight.get(id)
      if (active) return active
      const job = draw(req).finally(() => inflight.delete(id))
      inflight.set(id, job)
      return job
    },
  }
}

function buildPrompt(
  personName: string,
  measurements: BodyMeasurements | null,
  pieces: Array<Piece & { reference: Reference | null }>,
): string {
  const lines = [
    `Generate a photorealistic full-body studio fashion portrait (3:4 vertical portrait aspect ratio) using these reference images:`,
    `1. Subject (keep the exact face, hair, skin tone, build, height and body proportions): ${personName}`,
  ]
  pieces.forEach(({ garment: g, tucked, reference }, i) => {
    const fitNote = g.category === 'tops' ? (tucked ? ', tucked in neatly' : ', untucked') : ''
    const details = `${g.colorName}, ${g.fabric ?? g.subcategory}${g.size ? `, tagged size ${g.size}` : ''}${fitNote}`
    lines.push(`${i + 2}. ${g.name} (${details}): ${reference?.name ?? 'no photo, follow the description'}`)
  })
  const body = measurements ? describeBody(measurements) : ''
  if (body) {
    lines.push(`Subject's real measurements: ${body}. Keep these proportions and show how each tagged size would really sit on this body.`)
  }
  const sold = pieces.filter((p) => p.reference && (p.garment.shopUrl || !p.garment.owned)).map((p) => p.reference?.name)
  if (sold.length > 0) {
    lines.push(`Shop pictures (${sold.join(', ')}) can show a model or other clothes. Take only the named item from them, never the model's face, hair, body, pose or other clothes.`)
  }
  const shoes = pieces.some((p) => p.garment.category === 'footwear') ? '' : ' barefoot or in minimal neutral shoes'
  lines.push(
    `Style: natural soft daylight editorial lookbook photography on a clean seamless light warm-grey studio backdrop (#ECECE8), standing relaxed, full body head to toe${shoes}, natural fabric folds and exact print fidelity, zero text or watermarks.`,
  )
  return lines.join('\n')
}
