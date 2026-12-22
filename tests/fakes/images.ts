/** Stands in for the photo workshop where no cutout model is installed. The photos of the check are cut out already. */
import { join } from 'node:path'
import sharp from 'sharp'
import { writeAtomic, type ImageProcessor } from '../../server/images/process.ts'

export { CutoutModelError, UnreadableImageError } from '../../server/images/process.ts'

const fit = (input: Buffer, width: number, height: number) => sharp(input).resize(width, height, { fit: 'contain', background: '#0000' }).webp().toBuffer()

export function createImageProcessor({ dataDir }: { dataDir: string }): ImageProcessor {
  const media = join(dataDir, 'media')
  return {
    async garmentPhoto(input, stem) {
      const place = (folder: string) => `${folder}/${stem}.webp`
      await writeAtomic(join(media, place('originals')), await sharp(input).webp().toBuffer())
      await writeAtomic(join(media, place('thumbs')), await fit(input, 360, 480))
      await writeAtomic(join(media, place('cutouts')), await fit(input, 900, 1200))
      return { url: `/media/${place('cutouts')}`, thumbUrl: `/media/${place('thumbs')}`, originalUrl: `/media/${place('originals')}`, width: 900, height: 1200 }
    },
    personPhoto: async (input) => writeAtomic(join(media, 'body/front.webp'), await fit(input, 900, 1200)),
    modelStatus: () => ({ ready: true, downloading: false, percent: null, sizeMb: 0 }),
    close: async () => {},
  }
}
