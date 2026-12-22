import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import sharp from 'sharp'
import type { Create } from 'sharp'
import { describe, expect, it } from 'vitest'
import { UnreadableImageError } from './errors.ts'
import { isHeic, loadUpright, MAX_PIXELS, openPhoto } from './photo.ts'

const heic = readFileSync(new URL('./fixtures/quarter-turn-p3.heic', import.meta.url))
const plain = (width: number, height: number, background: Create['background'], channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background } })

async function read(input: Buffer, maxDim = 1600) {
  const { data, width, height } = await loadUpright(await openPhoto(input), maxDim)
  return { width, height, at: (x: number, y: number) => [...data.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)] }
}

function expectColour(actual: number[], expected: number[], tolerance = 5) {
  actual.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(tolerance))
}

describe('openPhoto', () => {
  it('turns HEIC photos upright and converts their wide colours', async () => {
    expect(isHeic(heic)).toBe(true)
    const photo = await read(heic)
    expect([photo.width, photo.height]).toEqual([48, 96])
    expectColour(photo.at(24, 10), [200, 40, 40])
    expectColour(photo.at(24, 85), [40, 40, 200])
  })

  it('honours the orientation tag of a JPEG', async () => {
    const left = await plain(40, 40, '#c82828').png().toBuffer()
    const input = await plain(80, 40, '#2828c8').composite([{ input: left, left: 0, top: 0 }]).jpeg().withMetadata({ orientation: 6 }).toBuffer()
    const photo = await read(input)
    expect([photo.width, photo.height]).toEqual([40, 80])
    expectColour(photo.at(20, 10), [200, 40, 40])
  })

  it('shrinks large photos and never enlarges small ones', async () => {
    const large = await read(await plain(3000, 2000, '#808080').jpeg().toBuffer())
    expect([large.width, large.height]).toEqual([1600, 1067])
    const small = await read(await plain(60, 40, '#808080').png().toBuffer())
    expect([small.width, small.height]).toEqual([60, 40])
  })

  it('puts see-through parts on studio grey', async () => {
    const photo = await read(await plain(20, 20, { r: 0, g: 0, b: 0, alpha: 0 }, 4).webp({ lossless: true }).toBuffer())
    expectColour(photo.at(5, 5), [239, 239, 237], 1)
  })

  it.each([
    ['black and white', () => plain(20, 20, '#808080').toColourspace('b-w').png()],
    ['16-bit', () => plain(20, 20, '#808080').toColourspace('rgb16').png()],
    ['AVIF', () => plain(20, 20, '#808080').avif()],
  ])('reads %s photos as plain RGB', async (_, make) => {
    const photo = await read(await make().toBuffer())
    expectColour(photo.at(10, 10), [128, 128, 128], 2)
  })

  it.each([
    ['an empty file', () => Buffer.alloc(0), /empty/],
    ['a text file', () => Buffer.from('not a photo'), /not a photo Vesto can read/],
    ['an SVG', () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'), /not a photo Vesto can read/],
    ['half a HEIC', () => heic.subarray(0, 700), /could not be read/],
  ])('explains %s', async (_, make, message) => {
    const attempt = read(make())
    await expect(attempt).rejects.toThrow(UnreadableImageError)
    await expect(attempt).rejects.toThrow(message)
  })

  it('explains half a JPEG', async () => {
    const pixels = randomBytes(200 * 200 * 3)
    const jpeg = await sharp(pixels, { raw: { width: 200, height: 200, channels: 3 } }).jpeg().toBuffer()
    await expect(read(jpeg.subarray(0, jpeg.length / 2))).rejects.toThrow(/could not be read/)
  })

  it('refuses a decompression bomb by its header alone', async () => {
    const chunk = (type: string, body: Buffer) => {
      const typed = Buffer.concat([Buffer.from(type), body])
      const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
      length.writeUInt32BE(body.length)
      sum.writeUInt32BE(crc32(typed))
      return Buffer.concat([length, typed, sum])
    }
    const header = Buffer.from([0, 0, 0x75, 0x30, 0, 0, 0x75, 0x30, 8, 2, 0, 0, 0])
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const bomb = Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', Buffer.alloc(16)), chunk('IEND', Buffer.alloc(0))])
    expect(30_000 ** 2).toBeGreaterThan(MAX_PIXELS)
    await expect(read(bomb)).rejects.toThrow(/too large \(900 megapixels\)/)
  })
})
