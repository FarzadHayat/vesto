import sharp from 'sharp'
import { UnreadableImageError } from './errors.ts'
import { boundsOf, dropIslands, gentleWhiteBalance } from './mask.ts'
import type { Box, Raster } from './mask.ts'
import { fromRgb, loadUpright } from './photo.ts'
import type { Photo } from './photo.ts'

/** Works out how solid each pixel of an RGB picture is, 0 for background to 255. */
export type FindSubject = (rgb: Raster) => Promise<Uint8Array>

interface Size {
  width: number
  height: number
}

export interface StudioPhoto extends Size {
  image: Buffer
  thumb: Buffer
  original: Buffer
}

const STUDIO: Size = { width: 900, height: 1200 }
const STUDIO_THUMB: Size = { width: 360, height: 480 }
const DETAIL: Size = { width: 1200, height: 900 }
const DETAIL_THUMB: Size = { width: 480, height: 360 }

const archive = async (photo: Photo): Promise<Buffer> => fromRgb(await loadUpright(photo, 1600)).webp({ quality: 82 }).toBuffer()

const thumbnail = (image: Raster, channels: 3 | 4, size: Size): Promise<Buffer> =>
  sharp(image.data, { raw: { width: image.width, height: image.height, channels } })
    .resize(size.width, size.height, { fit: 'fill' })
    .webp({ quality: 82 })
    .toBuffer()

/** Clear stray specks from a mask and soften its edge by less than a pixel. */
async function cleanAlpha(mask: Raster, minShare: number): Promise<Raster> {
  dropIslands(mask, minShare)
  const data = await sharp(mask.data, { raw: { width: mask.width, height: mask.height, channels: 1 } })
    .blur(0.6)
    .extractChannel(0)
    .raw()
    .toBuffer()
  return { ...mask, data }
}

/** Centre the boxed part of a cutout on a transparent studio canvas. Returns RGBA. */
export async function frameStudio(rgb: Raster, alpha: Raster, box: Box, margin: number): Promise<Raster> {
  const pixels = new Uint8Array(box.width * box.height * 4)
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      const from = (box.top + y) * rgb.width + box.left + x
      const to = (y * box.width + x) * 4
      pixels[to] = rgb.data[from * 3]
      pixels[to + 1] = rgb.data[from * 3 + 1]
      pixels[to + 2] = rgb.data[from * 3 + 2]
      // Edge pixels still hold some of the floor's colour. Squaring pulls them in and leaves solid ones alone.
      pixels[to + 3] = Math.round(alpha.data[from] ** 2 / 255)
    }
  }
  const scale = Math.min(
    Math.floor(STUDIO.width * (1 - 2 * margin)) / box.width,
    Math.floor(STUDIO.height * (1 - 2 * margin)) / box.height,
  )
  const width = Math.max(1, Math.round(box.width * scale))
  const height = Math.max(1, Math.round(box.height * scale))
  const left = Math.floor((STUDIO.width - width) / 2)
  const top = Math.floor((STUDIO.height - height) / 2)
  const data = await sharp(pixels, { raw: { width: box.width, height: box.height, channels: 4 } })
    .resize(width, height, { fit: 'fill' })
    .extend({
      left,
      top,
      right: STUDIO.width - width - left,
      bottom: STUDIO.height - height - top,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .raw()
    .toBuffer()
  return { data, ...STUDIO }
}

const encodeCutout = (framed: Raster, quality: number): Promise<Buffer> =>
  sharp(framed.data, { raw: { width: framed.width, height: framed.height, channels: 4 } }).webp({ quality }).toBuffer()

export async function garmentCutout(photo: Photo, findSubject: FindSubject): Promise<StudioPhoto> {
  const rgb = await loadUpright(photo, 1400)
  const mask = await findSubject(rgb)
  const alpha = await cleanAlpha({ ...rgb, data: mask }, 0.02)
  const box = boundsOf(alpha, 40)
  if (!box) throw new UnreadableImageError('No clothing stood out in this photo. Lay it on a plain floor or bed and try again.')
  gentleWhiteBalance(rgb.data, alpha.data)
  const framed = await frameStudio(rgb, alpha, box, 0.06)
  const [image, thumb, original] = await Promise.all([encodeCutout(framed, 86), thumbnail(framed, 4, STUDIO_THUMB), archive(photo)])
  return { image, thumb, original, ...STUDIO }
}

/** Labels and close-ups keep their background: a centred 4:3 crop. */
export async function detailCrop(photo: Photo): Promise<StudioPhoto> {
  const upright = await loadUpright(photo, 1400)
  const data = await fromRgb(upright).resize(DETAIL.width, DETAIL.height, { fit: 'cover' }).raw().toBuffer()
  const crop: Raster = { data, ...DETAIL }
  const [image, thumb, original] = await Promise.all([
    fromRgb(crop).webp({ quality: 86 }).toBuffer(),
    thumbnail(crop, 3, DETAIL_THUMB),
    archive(photo),
  ])
  return { image, thumb, original, ...DETAIL }
}

/** The wearer, head to toe, with a little air around them. */
export async function personCutout(photo: Photo, findSubject: FindSubject): Promise<Buffer> {
  const rgb = await loadUpright(photo, 1400)
  const mask = await findSubject(rgb)
  const alpha = await cleanAlpha({ ...rgb, data: mask }, 0.05)
  const body = boundsOf(alpha, 64)
  if (!body) throw new UnreadableImageError('No person stood out in this photo. Stand in front of a plain wall and try again.')
  const padX = Math.floor((body.width - 1) * 0.14)
  const padY = Math.floor((body.height - 1) * 0.04)
  const left = Math.max(0, body.left - padX)
  const top = Math.max(0, body.top - padY)
  const right = Math.min(rgb.width, body.left + body.width - 1 + padX)
  const bottom = Math.min(rgb.height, body.top + body.height - 1 + Math.floor(padY * 0.5))
  // The padding only lets soft hair and hands through: the frame then hugs whatever is visible in it
  const inside = boundsOf(cropMask(alpha, left, top, right, bottom), 40)
  const framed = await frameStudio(rgb, alpha, inside ?? body, 0.04)
  return encodeCutout(framed, 88)
}

/** The same mask with everything outside the given edges cleared. */
function cropMask(mask: Raster, left: number, top: number, right: number, bottom: number): Raster {
  const data = mask.data.map((value, at) => {
    const x = at % mask.width
    const y = (at - x) / mask.width
    return x >= left && x < right && y >= top && y < bottom ? value : 0
  })
  return { ...mask, data }
}
