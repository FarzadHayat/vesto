import sharp from 'sharp'
import { MAX_PIXELS, PLINTH } from './photo.ts'
import { writeAtomic } from './process.ts'

/** A transparent cutout on studio grey: picture models read see-through parts as black. */
export function flattenToPng(path: string): Promise<Buffer> {
  return sharp(path, { limitInputPixels: MAX_PIXELS }).flatten({ background: PLINTH }).png().toBuffer()
}

/** Store a finished look, small enough for a phone and never half written. */
export async function saveRender(raw: Buffer, dest: string): Promise<void> {
  const image = await sharp(raw, { limitInputPixels: MAX_PIXELS, autoOrient: true })
    .resize(1200, 1600, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: PLINTH })
    .webp({ quality: 88 })
    .toBuffer()
  await writeAtomic(dest, image)
}
