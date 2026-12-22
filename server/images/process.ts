import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PhotoRole } from '../../shared/types.ts'
import { createModelStore, CutoutModelError, modelsDir, requireModel } from './models.ts'
import type { ModelStatus } from './models.ts'
import { createWorkshop, WorkshopStopped } from './workshop.ts'

export { UnreadableImageError } from './errors.ts'
export { CUTOUT_MODELS, CutoutModelError, DEFAULT_CUTOUT_MODEL } from './models.ts'

export interface ProcessedPhoto {
  url: string
  thumbUrl: string
  originalUrl: string
  width: number
  height: number
}

export interface ImageProcessor {
  /** Orient, archive as webp, cut out (front/back/scale) or crop (detail/tag), thumbnail. */
  garmentPhoto(input: Buffer, stem: string, role: PhotoRole): Promise<ProcessedPhoto>
  /** Cut the person out and write media/body/front.webp atomically. */
  personPhoto(input: Buffer): Promise<void>
  /** Is the cutout model on disk, and download progress. */
  modelStatus(): ModelStatus
  close(): Promise<void>
}

let writes = 0

/** Readers see the old file or the new one, never half of one. */
export async function writeAtomic(path: string, data: Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}-${++writes}.tmp`
  try {
    await writeFile(temporary, data)
    await rename(temporary, path)
  } catch (err) {
    await rm(temporary, { force: true })
    throw err
  }
}

export function createImageProcessor(opts: { dataDir: string; model: string }): ImageProcessor {
  const model = requireModel(opts.model)
  const store = createModelStore({ dir: modelsDir(opts.dataDir), name: opts.model, model })
  const workshop = createWorkshop()
  const media = join(opts.dataDir, 'media')

  async function cutOut<K extends 'garment' | 'person'>(kind: K, input: Buffer) {
    // Say a photo is unreadable at once, not after a long download
    if (!store.status().ready) await workshop.run({ kind: 'check', input })
    const modelPath = await store.ensure()
    try {
      return await workshop.run<K>({ kind, input, model, modelPath })
    } catch (err) {
      if (err instanceof WorkshopStopped && err.killed) {
        const smaller = opts.model === 'u2net' ? '' : ', or set "cutoutModel": "u2net" in config.json, which needs 1 GB'
        throw new CutoutModelError(
          `Cutting out this photo needs about ${model.memoryGb} GB of free memory and this computer ran out. Close other programs${smaller}.`,
          { cause: err },
        )
      }
      throw err
    }
  }

  return {
    async garmentPhoto(input, stem, role) {
      if (!/^[\w-][\w.-]*$/.test(stem)) throw new Error('Invalid photo name')
      const cut = role === 'front' || role === 'back' || role === 'scale'
      const photo = cut ? await cutOut('garment', input) : await workshop.run({ kind: 'detail', input })
      const place = (folder: string) => `${folder}/${stem}.webp`
      await writeAtomic(join(media, place('originals')), photo.original)
      await writeAtomic(join(media, place('thumbs')), photo.thumb)
      await writeAtomic(join(media, place('cutouts')), photo.image)
      return {
        url: `/media/${place('cutouts')}`,
        thumbUrl: `/media/${place('thumbs')}`,
        originalUrl: `/media/${place('originals')}`,
        width: photo.width,
        height: photo.height,
      }
    },
    async personPhoto(input) {
      await writeAtomic(join(media, 'body/front.webp'), await cutOut('person', input))
    },
    modelStatus: () => store.status(),
    async close() {
      store.close()
      workshop.close()
    },
  }
}
