import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { DEFAULT_OCCASIONS } from '../../shared/settings.ts'
import { describeRequest, parseDescription } from './describe.ts'
import { AiError } from './provider.ts'

const good = {
  name: 'Navy linen shirt',
  category: 'tops',
  subcategory: 'Short-sleeve shirt',
  brand: null,
  size: 'M',
  fabric: 'linen',
  colorName: 'Navy',
  colorHex: '#1f2a44',
  secondaryColorHex: null,
  pattern: 'solid',
  fit: 'regular',
  weight: 'light',
  breathability: 5,
  formality: 3,
  occasions: ['casual', 'work'],
  condition: 'good',
  conditionNote: null,
}
const parse = (over: object = {}) => parseDescription(JSON.stringify({ ...good, ...over }), DEFAULT_OCCASIONS)

describe('parseDescription', () => {
  it('keeps a good reply and nothing it did not ask for', () => {
    expect(parse({ triageStatus: 'toss', id: 'x' })).toEqual({ ...good, subcategory: 'short-sleeve shirt', colorHex: '#1F2A44' })
  })

  it('clamps numbers and drops unknown occasions', () => {
    const d = parse({ breathability: 99, formality: -2.4, occasions: ['gala', 'beach', 'beach', 7] })
    expect(d).toMatchObject({ breathability: 5, formality: 1, occasions: ['beach'] })
    expect(parse({ occasions: ['gala'] }).occasions).toEqual(['casual'])
  })

  it('cleans texts and treats empty words as nothing', () => {
    const d = parse({ name: `  Shirt\n\u0000\u202e  one ${'x'.repeat(200)}`, brand: 'Unknown', fabric: '  ', secondaryColorHex: 'red' })
    expect(d.name).toMatch(/^Shirt one x+$/)
    expect(d.name).toHaveLength(80)
    expect(d).toMatchObject({ brand: null, fabric: null, secondaryColorHex: null })
  })

  it.each([
    ['an unknown category', { category: 'hats' }],
    ['an unknown fit', { fit: null }],
    ['a color that is not a hex code', { colorHex: 'url(x)' }],
    ['a number sent as text', { formality: '3' }],
    ['no name', { name: ' ' }],
  ])('refuses %s', (_, over) => {
    expect(() => parse(over)).toThrow(AiError)
  })

  it.each(['', 'Sorry, no.', '[]', 'null'])('refuses the reply %j', (reply) => {
    expect(() => parseDescription(reply, DEFAULT_OCCASIONS)).toThrow(AiError)
  })
})

describe('describeRequest', () => {
  it('sends a small JPEG without hidden details, whatever came in', async () => {
    const photo = await sharp({ create: { width: 3000, height: 2000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .withExif({ IFD0: { Artist: 'somebody' } })
      .webp()
      .toBuffer()
    const req = await describeRequest(photo, DEFAULT_OCCASIONS)
    const meta = await sharp(req.jpeg).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 1536, height: 1024 })
    expect(meta.exif).toBeUndefined()
    expect(req.prompt).toContain('night-out (Night out)')
  })

  it('says so when the photo cannot be read', async () => {
    await expect(describeRequest(Buffer.from('nope'), DEFAULT_OCCASIONS)).rejects.toThrow('could not be read')
  })
})
