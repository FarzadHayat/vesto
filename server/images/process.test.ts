import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { boundsOf } from './mask.ts'
import { CUTOUT_MODELS, createImageProcessor, UnreadableImageError } from './process.ts'
import type { ImageProcessor } from './process.ts'
import { flattenToPng, saveRender } from './refs.ts'

/** A one-step network in ONNX's protobuf format: whatever is bright is the subject. */
function brightnessModel(side: number): Buffer {
  const varint = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...varint(n >> 7)])
  const number = (field: number, value: number) => Buffer.from([...varint(field << 3), ...varint(value)])
  const part = (field: number, ...body: Array<Buffer | string>) => {
    const bytes = Buffer.concat(body.map((b) => Buffer.from(b as string)))
    return Buffer.concat([Buffer.from([...varint((field << 3) | 2), ...varint(bytes.length)]), bytes])
  }
  const tensor = (field: number, name: string, dims: number[]) =>
    part(field, part(1, name), part(2, part(1, number(1, 1), part(2, ...dims.map((d) => part(1, number(1, d)))))))
  const axes = part(5, part(1, 'axes'), number(8, 1), number(20, 7))
  const node = part(1, part(1, 'in'), part(2, 'out'), part(4, 'ReduceMax'), axes)
  const graph = part(7, node, part(2, 'g'), tensor(11, 'in', [1, 3, side, side]), tensor(12, 'out', [1, 1, side, side]))
  return Buffer.concat([number(1, 8), graph, part(8, number(2, 13))])
}

let dataDir: string
let images: ImageProcessor

const shape = (width: number, height: number, background = '#dc3c3c') => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()
/** A bright block lying on a black floor. */
const garment = async () =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: '#000' } })
    .composite([{ input: await shape(200, 300), left: 100, top: 150 }])
    .jpeg({ quality: 95 })
    .toBuffer()
const media = (path: string) => join(dataDir, 'media', path)

async function alphaBox(path: string) {
  const { data, info } = await sharp(path).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
  return boundsOf({ data, width: info.width, height: info.height }, 127)!
}

beforeAll(() => {
  const model = brightnessModel(256)
  CUTOUT_MODELS.test = {
    ...CUTOUT_MODELS.u2net,
    url: 'http://127.0.0.1:9/never',
    bytes: model.length,
    sha256: createHash('sha256').update(model).digest('hex'),
    inputSize: 256,
  }
  dataDir = mkdtempSync(join(tmpdir(), 'vesto-images-'))
  mkdirSync(join(dataDir, 'models'))
  writeFileSync(join(dataDir, 'models/test.onnx'), model)
  images = createImageProcessor({ dataDir, model: 'test' })
})
beforeEach(() => rmSync(join(dataDir, 'media'), { recursive: true, force: true }))
afterAll(async () => {
  await images.close()
  delete CUTOUT_MODELS.test
  rmSync(dataDir, { recursive: true, force: true })
})

describe('createImageProcessor', () => {
  it('cuts a garment out and centres it on the studio canvas', async () => {
    const photo = await images.garmentPhoto(await garment(), 'shirt', 'front')
    expect(photo).toEqual({
      url: '/media/cutouts/shirt.webp',
      thumbUrl: '/media/thumbs/shirt.webp',
      originalUrl: '/media/originals/shirt.webp',
      width: 900,
      height: 1200,
    })
    expect(await sharp(media('cutouts/shirt.webp')).metadata()).toMatchObject({ format: 'webp', width: 900, height: 1200, hasAlpha: true })
    expect(await sharp(media('thumbs/shirt.webp')).metadata()).toMatchObject({ width: 360, height: 480, hasAlpha: true })
    expect(await sharp(media('originals/shirt.webp')).metadata()).toMatchObject({ width: 800, height: 600, hasAlpha: false })

    // 6 percent margins: 792 wide for a 2:3 block, give or take the soft edge
    const box = await alphaBox(media('cutouts/shirt.webp'))
    expect(Math.abs(box.left + box.width / 2 - 450)).toBeLessThan(5)
    expect(Math.abs(box.top + box.height / 2 - 600)).toBeLessThan(5)
    expect(Math.abs(box.height - 1056)).toBeLessThan(25)
    expect(Math.abs(box.width - 704)).toBeLessThan(25)
  })

  it('keeps the background of close-ups in a centred 4:3 crop', async () => {
    const photo = await images.garmentPhoto(await shape(600, 1000, '#3c78b4'), 'label', 'tag')
    expect(photo).toMatchObject({ width: 1200, height: 900 })
    expect(await sharp(media('cutouts/label.webp')).metadata()).toMatchObject({ width: 1200, height: 900, hasAlpha: false })
    expect(await sharp(media('thumbs/label.webp')).metadata()).toMatchObject({ width: 480, height: 360 })
  })

  it('writes the person photo and leaves no temporary files', async () => {
    await images.personPhoto(await garment())
    const box = await alphaBox(media('body/front.webp'))
    expect(Math.abs(box.height - 1104)).toBeLessThan(25)
    expect(readdirSync(media('body'))).toEqual(['front.webp'])
  })

  it('works through photos sent together', async () => {
    const input = await garment()
    const photos = await Promise.all(['a', 'b', 'c'].map((stem) => images.garmentPhoto(input, stem, 'back')))
    expect(photos.map((p) => p.url)).toEqual(['/media/cutouts/a.webp', '/media/cutouts/b.webp', '/media/cutouts/c.webp'])
  })

  it('explains photos it cannot use, writes nothing and carries on', async () => {
    await expect(images.garmentPhoto(Buffer.from('nope'), 'x', 'front')).rejects.toThrow(UnreadableImageError)
    await expect(images.garmentPhoto(await shape(300, 300, '#000'), 'x', 'front')).rejects.toThrow(/No clothing stood out/)
    await expect(images.personPhoto(await shape(300, 300, '#000'))).rejects.toThrow(/No person stood out/)
    expect(existsSync(media('cutouts'))).toBe(false)
    await images.garmentPhoto(await garment(), 'x', 'front')
  })

  it('refuses names that could leave the media folder', async () => {
    await expect(images.garmentPhoto(await garment(), '../x', 'front')).rejects.toThrow('Invalid photo name')
  })

  it('reports a bad photo before it downloads the model', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'vesto-images-'))
    const fresh = createImageProcessor({ dataDir: empty, model: 'test' })
    try {
      expect(fresh.modelStatus().ready).toBe(false)
      await expect(fresh.garmentPhoto(Buffer.from('nope'), 'x', 'front')).rejects.toThrow(UnreadableImageError)
      expect(existsSync(join(empty, 'models'))).toBe(false)
      // Close-ups need no model at all
      await fresh.garmentPhoto(await garment(), 'label', 'detail')
    } finally {
      await fresh.close()
      rmSync(empty, { recursive: true, force: true })
    }
  })
})

describe('references and renders', () => {
  it('puts a cutout on studio grey as PNG', async () => {
    await images.garmentPhoto(await garment(), 'shirt', 'front')
    const png = await flattenToPng(media('cutouts/shirt.webp'))
    expect(await sharp(png).metadata()).toMatchObject({ format: 'png', hasAlpha: false, width: 900 })
    expect([...(await sharp(png).raw().toBuffer()).subarray(0, 3)]).toEqual([239, 239, 237])
  })

  it('saves a render as webp that fits 1200x1600', async () => {
    const dest = media('renders/look.webp')
    await saveRender(await shape(2400, 2400), dest)
    expect(await sharp(readFileSync(dest)).metadata()).toMatchObject({ format: 'webp', width: 1200, height: 1200 })
    expect(readdirSync(media('renders'))).toEqual(['look.webp'])
  })
})
