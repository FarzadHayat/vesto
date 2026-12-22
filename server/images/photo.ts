import decodeHeic from 'heic-decode'
import sharp from 'sharp'
import type { Sharp } from 'sharp'
import { UnreadableImageError } from './errors.ts'
import type { Raster } from './mask.ts'

/** Phones reach 108 megapixels. Anything larger is refused before it is unpacked into memory. */
export const MAX_PIXELS = 120_000_000
/** The studio grey, behind photos that arrive with transparent parts. */
export const PLINTH = '#EFEFED'

const FORMATS = new Set(['jpeg', 'png', 'webp', 'heif', 'tiff', 'gif'])
const HEVC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1'])

const UNREADABLE = 'This photo could not be read. It may be damaged. Try taking or exporting it again.'
const NOT_A_PHOTO = 'This file is not a photo Vesto can read. Use a JPEG, PNG, WebP, HEIC or AVIF photo.'

/** A decoded photo that can be read at any size. */
export interface Photo {
  open(): Sharp
  /** Pixels are in the wide P3 colours of phone cameras and still need converting. */
  wideGamut: boolean
}

/** The file's own word on what it is. Extensions lie: phones rename HEIC to .jpg when sharing. */
export function isHeic(input: Uint8Array): boolean {
  const text = Buffer.from(input.buffer, input.byteOffset, Math.min(input.byteLength, 128)).toString('latin1')
  if (text.slice(4, 8) !== 'ftyp') return false
  const end = Math.min(text.length, Buffer.from(input.buffer, input.byteOffset, 4).readUInt32BE(0))
  const brands = [text.slice(8, 12)]
  for (let at = 16; at + 4 <= end; at += 4) brands.push(text.slice(at, at + 4))
  // AVIF uses the same container and sharp reads it
  return !brands.some((brand) => brand === 'avif' || brand === 'avis') && brands.some((brand) => HEVC_BRANDS.has(brand))
}

function assertPixels(width: number, height: number): void {
  if (width * height <= MAX_PIXELS) return
  const size = Math.round((width * height) / 1e6)
  throw new UnreadableImageError(`This photo is too large (${size} megapixels). Use one under ${MAX_PIXELS / 1e6} megapixels.`)
}

/** Phone HEIC photos name their colour profile "Display P3" or similar, in UTF-16. */
function hasP3Profile(input: Buffer): boolean {
  const at = input.indexOf('colrprof', 0, 'latin1')
  return at >= 4 && input.subarray(at, at - 4 + input.readUInt32BE(at - 4)).includes('\0P\x003', 0, 'latin1')
}

/** P3 to sRGB in linear light. Skipping this leaves phone photos looking a little washed out. Changes `rgb` in place. */
export function p3ToSrgb(rgb: Uint8Array): void {
  const linear = Float32Array.from({ length: 256 }, (_, value) => {
    const v = value / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const encoded = Uint8ClampedArray.from({ length: 4096 }, (_, step) => {
    const v = step / 4095
    return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
  })
  const encode = (v: number) => encoded[Math.round(Math.min(1, Math.max(0, v)) * 4095)]
  for (let i = 0; i < rgb.length; i += 3) {
    const r = linear[rgb[i]]
    const g = linear[rgb[i + 1]]
    const b = linear[rgb[i + 2]]
    rgb[i] = encode(1.2249401 * r - 0.2249402 * g)
    rgb[i + 1] = encode(-0.0420569 * r + 1.0420571 * g)
    rgb[i + 2] = encode(-0.0196376 * r - 0.0786361 * g + 1.0982735 * b)
  }
}

/** libheif already turns the picture upright, so the EXIF orientation must not be applied again. */
async function openHeic(input: Buffer): Promise<Photo> {
  const images = await decodeHeic.all({ buffer: input })
  try {
    assertPixels(images[0].width, images[0].height)
    const { width, height, data } = await images[0].decode()
    const pixels = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    return {
      open: () => sharp(pixels, { raw: { width, height, channels: 4 }, limitInputPixels: MAX_PIXELS }),
      wideGamut: hasP3Profile(input),
    }
  } finally {
    images.dispose()
  }
}

export async function openPhoto(input: Buffer): Promise<Photo> {
  if (input.length === 0) throw new UnreadableImageError('This photo is empty.')
  try {
    if (isHeic(input)) return await openHeic(input)
    const { format, width, height } = await sharp(input, { limitInputPixels: false }).metadata()
    if (!FORMATS.has(format)) throw new UnreadableImageError(NOT_A_PHOTO)
    assertPixels(width, height)
    // sharp converts embedded colour profiles to sRGB by itself
    return { open: () => sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error', autoOrient: true }), wideGamut: false }
  } catch (err) {
    if (err instanceof UnreadableImageError) throw err
    const unknown = /unsupported image format/i.test(String(err))
    throw new UnreadableImageError(unknown ? NOT_A_PHOTO : UNREADABLE, { cause: err })
  }
}

/** Plain RGB pixels, upright, no side longer than `maxDim`. */
export async function loadUpright(photo: Photo, maxDim: number): Promise<Raster> {
  try {
    const { data, info } = await photo
      .open()
      .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true, fastShrinkOnLoad: false })
      .flatten({ background: PLINTH })
      .toColourspace('srgb')
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true })
    if (photo.wideGamut) p3ToSrgb(data)
    return { data, width: info.width, height: info.height }
  } catch (err) {
    throw new UnreadableImageError(UNREADABLE, { cause: err })
  }
}

export const fromRgb = ({ data, width, height }: Raster): Sharp => sharp(data, { raw: { width, height, channels: 3 } })
