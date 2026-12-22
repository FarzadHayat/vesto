import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { today } from '../shared/dates.ts'
import { DEFAULT_OCCASIONS } from '../shared/settings.ts'
import { garment } from '../shared/testing.ts'
import { nextTrip } from '../shared/trips.ts'
import type { AiStatus, CatalogResponse, Collection, Garment, GarmentPhoto, Outfit, RenderJob, Settings } from '../shared/types.ts'
import { AiError, type Ai, type GarmentDescription, type ImageRequest } from './ai/index.ts'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { VestoDb } from './db.ts'
import type { DemoFile } from './demo.ts'
import { UnreadableImageError, type ImageProcessor } from './images/process.ts'
import { WorkshopStopped } from './images/workshop.ts'
import { RenderQueue } from './renderQueue.ts'
import type { Web } from './shop/web.ts'

const repoRoot = resolve(import.meta.dirname, '..')
const picture = await sharp({ create: { width: 30, height: 40, channels: 4, background: '#33669980' } }).webp().toBuffer()

let tmp: string
let vesto: ReturnType<typeof createApp>
let ready: boolean
let makeImage: ReturnType<typeof vi.fn<(req: ImageRequest) => Promise<Buffer>>>
let describeGarment: ReturnType<typeof vi.fn<() => Promise<GarmentDescription>>>
let savedKeys: Record<string, string>
let notice: string | null
let photoGate: Promise<void> | null

const store = (path: string) => {
  mkdirSync(join(tmp, path, '..'), { recursive: true })
  writeFileSync(join(tmp, path), picture)
}

const images: ImageProcessor = {
  async garmentPhoto(input, stem) {
    if (input.toString() === 'stuck') throw new WorkshopStopped('This photo took too long to process.', false)
    await photoGate
    if (input.toString() === 'broken') throw new UnreadableImageError('This photo could not be read.')
    const urls = { url: `/media/cutouts/${stem}.webp`, thumbUrl: `/media/thumbs/${stem}.webp`, originalUrl: `/media/originals/${stem}.webp` }
    Object.values(urls).forEach(store)
    return { ...urls, width: 900, height: 1200 }
  },
  personPhoto: async () => store('media/body/front.webp'),
  modelStatus: () => ({ ready: true, downloading: false, percent: null, sizeMb: 1 }),
  close: async () => {},
}

function fakeAi(): Ai {
  const provider = { id: 'gemini', label: 'Gemini', kind: 'key' as const, keySource: null, keyUrl: null, keyHint: '', imageModels: ['m'], textModels: ['m'], canDescribe: true }
  return {
    status: () => ({ providers: [{ ...provider, ready }] }),
    async saveKey(id, key) {
      if (key === 'wrong') throw new AiError('key', 'That key does not work.')
      savedKeys[id] = key
    },
    removeKey: (id) => void delete savedKeys[id],
    imageReady: () => ready,
    describeReady: () => ready,
    makeImage: async (req) => ({ value: await makeImage(req), notice }),
    describeGarment: async () => ({ value: await describeGarment(), notice }),
  }
}

const shopWeb: Web = async (url) => ({ url, type: 'image/webp', body: picture })

const open = () => createApp({ web: shopWeb, dataDir: tmp, demoDir: join(tmp, 'demo'), distDir: join(tmp, 'dist'), repoRoot, config: loadConfig(tmp, {}), ai: fakeAi(), images, renders: new RenderQueue({ pause: async () => {} }) })

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vesto-test-'))
  ready = true
  savedKeys = {}
  notice = null
  photoGate = null
  makeImage = vi.fn(async () => picture)
  describeGarment = vi.fn()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vesto = open()
})

afterEach(async () => {
  vi.restoreAllMocks()
  await vesto.close()
  rmSync(tmp, { recursive: true, force: true })
})

async function send<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T & { error?: string } }> {
  const form = body instanceof FormData
  const res = await vesto.app.request(path, {
    method,
    headers: form || body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: form ? body : JSON.stringify(body),
  })
  return { status: res.status, data: (await res.json()) as T & { error?: string } }
}

const catalog = async () => (await send<CatalogResponse>('GET', '/api/catalog')).data

function upload(content: string | Uint8Array<ArrayBuffer> = 'photo', fields: Record<string, string> = {}, name = 'IMG_1.jpg', type = 'image/jpeg') {
  const form = new FormData()
  form.set('file', new File([content], name, { type }))
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return form
}

async function addPair() {
  const shirt = (await send<{ item: Garment }>('POST', '/api/items', { name: 'Plain shirt', category: 'tops' })).data.item
  const pants = (await send<{ item: Garment }>('POST', '/api/items', { name: 'Grey pants', category: 'bottoms' })).data.item
  return [
    { garmentId: shirt.id, slot: 'top', tucked: false },
    { garmentId: pants.id, slot: 'bottom', tucked: false },
  ]
}

describe('a new install', () => {
  it('starts empty and ready to set up', async () => {
    expect(await catalog()).toMatchObject({ garments: [], outfits: [], collections: [], person: null, settings: { setupDone: false, sizeChart: 'mens' } })
    const llms = await vesto.app.request('/llms.txt')
    expect(await llms.text()).toContain('night-out: Night out')
  })
})

describe('an older database', () => {
  it('counts everything in it as owned', async () => {
    await addPair()
    await vesto.close()
    const raw = new DatabaseSync(join(tmp, 'vesto.sqlite'))
    for (const column of ['owned', 'shop_url', 'price']) raw.exec(`ALTER TABLE garments DROP COLUMN ${column}`)
    raw.close()
    vesto = open()
    expect((await catalog()).garments).toMatchObject([{ owned: true, shopUrl: null, price: null }, { owned: true }])
  })

  it('keeps its garments and occasions, with nothing to set up', async () => {
    const { item } = (await send<{ item: Garment }>('POST', '/api/items', { name: 'Old shirt', category: 'tops', occasions: ['book-club'] })).data
    await vesto.close()
    const raw = new DatabaseSync(join(tmp, 'vesto.sqlite'))
    raw.exec("DELETE FROM settings WHERE key = 'profile'")
    raw.close()
    vesto = open()
    const { garments, settings } = await catalog()
    expect(garments).toEqual([item])
    expect(settings.setupDone).toBe(true)
    expect(settings.occasions).toEqual([{ id: 'book-club', label: 'Book club', rule: { weather: 'mild', activewear: false, swimwear: false, tuck: false } }])
    // Saved, so a later change in tags does not reshuffle them
    await send('PATCH', `/api/items/${item.id}`, { occasions: ['other'] })
    await vesto.close()
    vesto = open()
    expect((await catalog()).settings.occasions.map((o) => o.id)).toEqual(['book-club'])
  })

  it('keeps the standard occasions when they cover everything', async () => {
    await send('POST', '/api/items', { name: 'Old shirt', category: 'tops', occasions: ['casual'] })
    await vesto.close()
    vesto = open()
    expect((await catalog()).settings.occasions).toEqual(DEFAULT_OCCASIONS)
  })
})

describe('settings', () => {
  it('saves occasions, uses the first as default and leaves garment tags alone', async () => {
    const rule = { weather: 'hot', activewear: false, swimwear: false, tuck: false }
    await send('POST', '/api/items', { name: 'Old shirt', category: 'tops', occasions: ['formal'] })
    const saved = await send<{ settings: Settings }>('PATCH', '/api/settings', { occasions: [{ id: 'garden', label: 'Garden', rule }], sizeChart: 'womens' })
    expect(saved.data.settings.occasions).toHaveLength(1)
    const added = await send<{ item: Garment }>('POST', '/api/items', { name: 'New shirt', category: 'tops' })
    expect(added.data.item.occasions).toEqual(['garden'])
    expect((await catalog()).garments.find((g) => g.name === 'Old shirt')?.occasions).toEqual(['formal'])
  })

  it('refuses bad input with a reason', async () => {
    expect(await send('PATCH', '/api/settings', { occasions: [] })).toMatchObject({ status: 400, data: { error: expect.stringContaining('occasions') } })
    expect((await send('PATCH', '/api/settings', { ai: { provider: 'nobody' } })).status).toBe(400)
    const broken = await vesto.app.request('/api/settings', { method: 'PATCH', body: '{' })
    expect(broken.status).toBe(400)
  })

  it('stores measurements and uses them for sizes', async () => {
    expect((await send('PATCH', '/api/measurements', { chestCm: -4 })).status).toBe(400)
    const small = (await send<{ item: Garment }>('POST', '/api/items', { name: 'Tight shirt', category: 'tops', size: 'XS' })).data.item
    const { data } = await send<Pick<CatalogResponse, 'audit' | 'measurements'>>('PATCH', '/api/measurements', { chestCm: 102 })
    expect(data.measurements).toMatchObject({ chestCm: 102, heightCm: null })
    expect(data.audit.sizeOutliers.map((f) => f.garmentId)).toEqual([small.id])
  })

  it('saves AI keys without ever giving them back', async () => {
    expect(await send('PUT', '/api/ai/gemini/key', { key: 'wrong' })).toMatchObject({ status: 400, data: { error: 'That key does not work.' } })
    const saved = await send<AiStatus>('PUT', '/api/ai/gemini/key', { key: 'a-good-key' })
    expect(saved.status).toBe(200)
    expect(JSON.stringify(saved.data)).not.toContain('a-good-key')
    expect((await send('PUT', '/api/ai/other/key', { key: 'x' })).status).toBe(404)
    await send('DELETE', '/api/ai/gemini/key')
    expect(savedKeys).toEqual({})
  })
})

describe('garments', () => {
  it('updates quantity and triage, and refuses unknown values', async () => {
    const [{ garmentId }] = await addPair()
    expect((await send<{ item: Garment }>('PATCH', `/api/items/${garmentId}`, { quantity: 3 })).data.item.quantity).toBe(3)
    const triage = await send<CatalogResponse>('PATCH', `/api/items/${garmentId}/triage`, { status: 'toss' })
    expect(triage.data.audit.markedClearCount).toBe(1)
    expect((await send('PATCH', `/api/items/${garmentId}`, { colorHex: 'red' })).status).toBe(400)
    expect((await send('POST', '/api/items', { name: 'x', category: 'hats' })).status).toBe(400)
  })

  it('keeps the ids of the demo for the demo', async () => {
    expect((await send<{ item: Garment }>('POST', '/api/items', { name: 'Demo tee', category: 'tops' })).data.item.id).toBe('tee')
    const items = await addPair()
    expect((await send('POST', '/api/outfits', { id: 'demo-look', name: 'x', items })).status).toBe(400)
    expect((await send('POST', '/api/outfits', { id: '../../x', name: 'x', items })).status).toBe(400)
  })

  it('adds photos without trusting their name', async () => {
    const [{ garmentId }] = await addPair()
    const path = `/api/items/${garmentId}/photos`
    const { status, data } = await send<{ item: Garment }>('POST', path, upload('photo', { role: 'back' }, '../../../evil.jpg'))
    expect(status).toBe(201)
    expect(data.item.photos[0]).toMatchObject({ role: 'back', url: expect.stringMatching(/^\/media\/cutouts\/up_[\w-]+\.webp$/) })
    expect(JSON.stringify(data)).not.toContain('evil')
    expect(await send('POST', path, upload('broken'))).toMatchObject({ status: 400, data: { error: 'This photo could not be read.' } })
    expect((await send('POST', path, upload('x', {}, 'notes.txt', 'text/plain'))).status).toBe(400)
    expect((await send('POST', path, upload('x', {}, 'x.svg', 'image/svg+xml'))).status).toBe(400)
    expect((await send('POST', path, upload(new Uint8Array(31 * 1024 * 1024)))).status).toBe(413)
  })

  it('imports each photo in the import folder once', async () => {
    mkdirSync(join(tmp, 'inbox'))
    writeFileSync(join(tmp, 'inbox/shirt.HEIC'), 'photo')
    writeFileSync(join(tmp, 'inbox/bad.jpg'), 'broken')
    writeFileSync(join(tmp, 'inbox/notes.txt'), 'x')
    const first = await send('POST', '/api/sync/inbox')
    expect(first.data).toMatchObject({ scanned: 2, imported: ['new-import-shirt'], failed: [{ file: 'bad.jpg' }] })
    expect((await send('POST', '/api/sync/inbox')).data).toMatchObject({ imported: [] })
    expect((await catalog()).garments).toHaveLength(1)
  })

  it('imports nothing twice when asked twice at once, and keeps look-alike names apart', async () => {
    mkdirSync(join(tmp, 'inbox'))
    writeFileSync(join(tmp, 'inbox/a b.jpg'), 'photo')
    writeFileSync(join(tmp, 'inbox/a_b.jpg'), 'photo')
    const [first, second] = await Promise.all([send('POST', '/api/sync/inbox'), send('POST', '/api/sync/inbox')])
    expect(first.data).toMatchObject({ imported: [expect.any(String), expect.any(String)] })
    expect(second.data).toMatchObject({ imported: [] })
    const { garments } = await catalog()
    expect(new Set(garments.map((g) => g.photos[0].url)).size).toBe(2)
  })

  it('takes a few photos at a time and says when that is too many', async () => {
    let open = () => {}
    photoGate = new Promise((res) => { open = res })
    const adding = Array.from({ length: 7 }, () => send('POST', '/api/garments/from-photo', upload()))
    const refused = await Promise.race(adding)
    expect(refused).toMatchObject({ status: 429, data: { error: expect.stringContaining('try again') } })
    open()
    expect((await Promise.all(adding)).map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 201, 429])
    expect((await send('POST', '/api/garments/from-photo', upload())).status).toBe(201)
  })

  it('passes on why photo processing stopped', async () => {
    expect(await send('POST', '/api/garments/from-photo', upload('stuck'))).toMatchObject({ status: 503, data: { error: 'This photo took too long to process.' } })
  })
})

describe('pictures on disk', () => {
  const files = () => ['cutouts', 'thumbs', 'originals', 'renders'].flatMap((f) => (existsSync(join(tmp, 'media', f)) ? readdirSync(join(tmp, 'media', f)) : []))

  it('go with the photo, garment or look they belong to', async () => {
    const items = await addPair()
    const path = `/api/items/${items[0].garmentId}/photos`
    const { photo } = (await send<{ photo: { id: string } }>('POST', path, upload())).data
    await send('POST', path, upload())
    expect(files()).toHaveLength(6)
    await send('DELETE', `${path}/${photo.id}`)
    expect(files()).toHaveLength(3)
    await send('DELETE', `/api/items/${items[0].garmentId}`)
    expect(files()).toEqual([])

    await send('PUT', '/api/person/photo', upload())
    const { data } = await send<{ outfit: Outfit }>('POST', '/api/render', { items: [items[1]] })
    expect(files()).toHaveLength(1)
    await send('DELETE', `/api/outfits/${data.outfit.id}`)
    expect(files()).toEqual([])
    expect((await catalog()).person).not.toBeNull()
  })

  it('stay while something else shows them, and are never looked for outside the media folder', async () => {
    const items = await addPair()
    const { photo } = (await send<{ photo: GarmentPhoto }>('POST', `/api/items/${items[0].garmentId}/photos`, upload())).data
    writeFileSync(join(tmp, 'keys.json'), '{}')
    vesto.db.addPhoto({ ...photo, id: 'twin', garmentId: items[1].garmentId, originalUrl: '/media/originals/../../keys.json' })
    await send('DELETE', `/api/items/${items[0].garmentId}`)
    expect((await vesto.app.request(photo.url)).status).toBe(200)
    expect((await vesto.app.request(photo.originalUrl)).status).toBe(404)
    await send('DELETE', `/api/items/${items[1].garmentId}`)
    expect(files()).toEqual([])
    expect(existsSync(join(tmp, 'keys.json'))).toBe(true)
  })

  it('stay when the delete is taken back', async () => {
    const [{ garmentId }] = await addPair()
    await send('POST', `/api/items/${garmentId}/photos`, upload())
    expect(() => vesto.db.transaction(() => {
      vesto.db.deleteGarment(garmentId)
      throw new Error('no')
    })).toThrow('no')
    expect(files()).toHaveLength(3)
    expect((await catalog()).garments).toHaveLength(2)
  })

  it('are private in a new data folder', async () => {
    const dir = join(tmp, 'new')
    new VestoDb(dir).close()
    expect(statSync(dir).mode & 0o777).toBe(0o700)
  })
})

describe('a garment from a photo', () => {
  type Added = { item: Garment; described: boolean; message?: string }
  const add = (fields = {}) => send<Added>('POST', '/api/garments/from-photo', upload('photo', fields))

  it('fills in the details with AI', async () => {
    describeGarment.mockResolvedValue({ name: 'Blue polo', category: 'tops', colorName: 'Blue' } as GarmentDescription)
    const { status, data } = await add()
    expect(status).toBe(201)
    expect(data).toMatchObject({ described: true, item: { name: 'Blue polo', colorName: 'Blue', photos: [{ role: 'front' }] } })
  })

  it('still adds it when AI fails', async () => {
    describeGarment.mockRejectedValue(new AiError('quota', 'Out of credit.'))
    expect((await add({ category: 'dresses' })).data).toMatchObject({ described: false, message: 'Out of credit.', item: { name: 'New item', category: 'dresses' } })
  })

  it('does not need AI', async () => {
    ready = false
    expect((await add()).data).toMatchObject({ described: false, item: { name: 'New item', category: 'tops' } })
    expect(describeGarment).not.toHaveBeenCalled()
  })
})

describe('photos of the wearer', () => {
  const ask = (body: object) => send<{ job?: RenderJob; outfit?: Outfit; needs?: string }>('POST', '/api/renders', body)

  it('says what is missing', async () => {
    const items = await addPair()
    expect(await ask({ items })).toMatchObject({ status: 409, data: { needs: 'person' } })
    await send('PUT', '/api/person/photo', upload())
    ready = false
    expect(await ask({ items })).toMatchObject({ status: 409, data: { needs: 'ai' } })
    expect((await send('POST', '/api/render', { items })).status).toBe(409)
  })

  it('makes one in the background and never the same one twice', async () => {
    const items = await addPair()
    await send('POST', `/api/items/${items[0].garmentId}/photos`, upload())
    const { data } = await send<Pick<CatalogResponse, 'person'>>('PUT', '/api/person/photo', upload())
    expect(data.person?.photoUrl).toMatch(/^\/media\/body\/front\.webp\?v=\d+$/)
    expect((await ask({ items, name: 'Monday' })).status).toBe(202)
    await vi.waitFor(async () => expect((await send<{ jobs: RenderJob[] }>('GET', '/api/renders')).data.jobs).toEqual([]))

    const { data: again } = await ask({ items })
    expect(again.outfit).toMatchObject({ name: 'Monday', renderUrl: expect.stringContaining('/media/renders/look-') })
    expect((await vesto.app.request(again.outfit!.renderUrl!)).headers.get('cache-control')).toContain('private')
    expect(makeImage).toHaveBeenCalledOnce()
    const { prompt, images: refs } = makeImage.mock.calls[0][0]
    expect(refs.map((r) => r.name)).toEqual(['1-person.png', '2-tops.png'])
    for (const { name } of refs) expect(prompt).toContain(name)
    expect(prompt).toContain('Grey pants')
    expect(prompt).not.toMatch(/beard|athletic/)
  })

  it('shows why a photo failed', async () => {
    const items = await addPair()
    await send('PUT', '/api/person/photo', upload())
    makeImage.mockRejectedValue(new AiError('refused', 'The service would not draw this.'))
    await ask({ items })
    await vi.waitFor(async () => {
      const { jobs } = (await send<{ jobs: RenderJob[] }>('GET', '/api/renders')).data
      expect(jobs[0]).toMatchObject({ status: 'failed', message: 'The service would not draw this.' })
    })
    expect(makeImage).toHaveBeenCalledOnce()
    expect(await send('POST', '/api/render', { items })).toMatchObject({ status: 502, data: { error: 'The service would not draw this.' } })
  })

  it('never makes more than two at once, however they are asked for', async () => {
    const items = await addPair()
    await send('PUT', '/api/person/photo', upload())
    let busy = 0
    let most = 0
    makeImage.mockImplementation(async () => {
      most = Math.max(most, ++busy)
      await new Promise((res) => setTimeout(res, 10))
      busy--
      return picture
    })
    const saved = (await send<{ outfit: Outfit }>('POST', '/api/outfits', { name: 'Saved', items: [items[1]] })).data.outfit
    const asked = await Promise.all([
      send('POST', '/api/render', { items }),
      send('POST', '/api/render', { items: [items[0]] }),
      send('POST', '/api/render', { items: [{ ...items[0], tucked: true }] }),
      send('POST', `/api/outfits/${saved.id}/render`),
    ])
    expect(asked.map((r) => r.status)).toEqual([200, 200, 200, 200])
    expect(makeImage).toHaveBeenCalledTimes(4)
    expect(most).toBe(2)
  })

  it('says when another service made it', async () => {
    const items = await addPair()
    await send('PUT', '/api/person/photo', upload())
    notice = 'B was used instead.'
    const { data } = await send<{ outfit: Outfit; notice: string }>('POST', '/api/render', { items })
    expect(data.notice).toBe(notice)
    expect((await send('GET', '/api/renders')).data).toMatchObject({ notices: [{ id: data.outfit.id, message: notice }] })
  })

  it('leaves out clothes that were deleted while it was made', async () => {
    const items = await addPair()
    await send('PUT', '/api/person/photo', upload())
    makeImage.mockImplementation(async () => {
      await send('DELETE', `/api/items/${items[1].garmentId}`)
      return picture
    })
    const { status, data } = await send<{ outfit: Outfit }>('POST', '/api/render', { items })
    expect(status).toBe(200)
    expect(data.outfit).toMatchObject({ items: [items[0]], renderUrl: expect.stringContaining('/media/renders/') })

    makeImage.mockImplementation(async () => {
      await send('DELETE', `/api/items/${items[0].garmentId}`)
      return picture
    })
    const none = await send('POST', '/api/render', { items: [{ ...items[0], tucked: true }] })
    expect(none).toMatchObject({ status: 502, data: { error: expect.stringContaining('deleted') } })
  })

  it('does not show an old photo for new clothes', async () => {
    const items = await addPair()
    await send('PUT', '/api/person/photo', upload())
    const { outfit } = (await send<{ outfit: Outfit }>('POST', '/api/render', { items })).data
    const renamed = await send<{ outfit: Outfit }>('PATCH', `/api/outfits/${outfit.id}`, { name: 'Friday' })
    expect(renamed.data.outfit.renderUrl).toBe(outfit.renderUrl)
    const changed = await send<{ outfit: Outfit }>('PATCH', `/api/outfits/${outfit.id}`, { items: [items[1]] })
    expect(changed.data.outfit).toMatchObject({ name: 'Friday', renderUrl: null })
    expect((await vesto.app.request(outfit.renderUrl!)).status).toBe(404)
    expect((await ask({ items: [items[1]] })).status).toBe(202)
  })
})

describe('things not bought yet', () => {
  const add = async (fields: Record<string, string>) =>
    (await send<{ item: Garment; described: boolean }>('POST', '/api/shop/items', upload('photo', fields))).data.item

  it('stay out of the wardrobe until they are bought', async () => {
    ready = false
    const [, pants] = await addPair()
    const shirt = await add({ name: 'Blue linen shirt', price: '€79.00', shopUrl: 'https://shop.com/a', size: 'M' })
    expect(shirt).toMatchObject({ owned: false, category: 'tops', subcategory: 'shirt', price: '€79.00', condition: 'like-new', colorHex: '#336599', colorName: 'Blue' })
    const names = async (query = '') => (await send<{ items: Garment[] }>('GET', `/api/items${query}`)).data.items.map((g) => g.name)
    expect(await names()).not.toContain('Blue linen shirt')
    expect(await names('?shopping=true')).toEqual(['Blue linen shirt'])
    expect((await catalog()).audit.totalItems).toBe(2)

    const looks = async (query = '') => (await send<{ recommendations: Outfit[] }>('GET', `/api/outfits/recommend${query}`)).data.recommendations.flatMap((r) => r.items.map((i) => i.garmentId))
    expect(await looks()).not.toContain(shirt.id)
    expect(await looks(`?anchorItemId=${shirt.id}`)).toEqual([shirt.id, pants.garmentId])

    const { id } = (await send<{ collection: Collection }>('POST', '/api/collections', { name: 'Lake' })).data.collection
    const pack = async () => (await send<{ collection: Collection }>('PUT', `/api/collections/${id}/items`, { items: [{ garmentId: shirt.id }] })).data.collection.items
    expect(await pack()).toEqual([])
    await send('PATCH', `/api/items/${shirt.id}`, { owned: true })
    expect(await pack()).toHaveLength(1)
    expect(await names()).toContain('Blue linen shirt')
  })

  it('keep what the shop says over what AI sees', async () => {
    describeGarment.mockResolvedValue({ name: 'Blue top', category: 'tops', subcategory: 'polo', brand: null, colorName: 'Blue', fabric: 'linen', condition: 'worn', conditionNote: 'Creased' } as GarmentDescription)
    expect(await add({ name: 'Rio Polo', brand: 'Rio', colorName: 'Sea' })).toMatchObject({ name: 'Rio Polo', brand: 'Rio', colorName: 'Sea', fabric: 'linen', subcategory: 'polo', condition: 'like-new', conditionNote: null })
  })

  it('can come from a picture in the shop, and refuse a link that is not one', async () => {
    ready = false
    const form = new FormData()
    form.set('pictureUrl', 'https://shop.com/a.jpg')
    form.set('category', 'dresses')
    expect((await send('POST', '/api/shop/items', form)).data).toMatchObject({ item: { category: 'dresses', photos: [{ role: 'front' }] } })
    form.set('shopUrl', 'javascript:alert(1)')
    expect((await send('POST', '/api/shop/items', form)).status).toBe(400)
    form.delete('shopUrl')
    form.set('pictureUrl', 'http://127.0.0.1/a.jpg')
    expect((await send('POST', '/api/shop/items', form)).status).toBe(422)
    expect((await catalog()).garments).toHaveLength(1)
  })

  it('take the photos of the wearer along when they are removed', async () => {
    ready = false
    const [, pants] = await addPair()
    const shirt = await add({ name: 'Blue shirt' })
    ready = true
    await send('PUT', '/api/person/photo', upload())
    const items = [{ garmentId: shirt.id, slot: 'top' }, pants]
    await send('POST', '/api/render', { items })
    expect(makeImage.mock.calls[0][0].prompt).toContain("never the model's face")
    expect((await catalog()).outfits).toHaveLength(1)

    makeImage.mockImplementation(async () => {
      await send('DELETE', `/api/items/${shirt.id}`)
      return picture
    })
    expect(await send('POST', '/api/render', { items: [items[0], { ...pants, tucked: true }] })).toMatchObject({ status: 502, data: { error: expect.stringContaining('removed') } })
    expect((await catalog()).outfits).toEqual([])
    expect(readdirSync(join(tmp, 'media/renders'))).toEqual([])
  })
})

describe('looks', () => {
  it('follow the rules of dressing', async () => {
    const [top, bottom] = await addPair()
    const dress = (await send<{ item: Garment }>('POST', '/api/items', { name: 'Red dress', category: 'dresses' })).data.item.id
    const save = (items: unknown[]) => send<{ outfit: Outfit }>('POST', '/api/outfits', { name: 'x', items })
    const both = await save([top, { garmentId: dress, slot: 'dress' }, bottom])
    expect(both.data.outfit.items.map((i) => i.garmentId)).toEqual([dress])
    expect(await save([{ garmentId: dress, slot: 'top' }])).toMatchObject({ status: 400, data: { error: 'Red dress cannot be worn as top' } })
    expect((await save([top, { ...bottom, slot: 'top' }])).status).toBe(400)
    expect((await save([top, { ...top, tucked: true }])).status).toBe(400)
    expect((await catalog()).outfits).toHaveLength(1)
  })
})

describe('trips', () => {
  const create = (body: object) => send<{ collection: Collection }>('POST', '/api/collections', body)

  it('gives every trip its own id and checks the dates', async () => {
    const first = (await create({ name: 'Lake', startDate: '2030-06-01', endDate: '2030-06-08' })).data.collection
    expect((await create({ name: 'Lake' })).data.collection.id).toBe('lake-2')
    expect((await create({ name: 'Lake', startDate: '2030-06-02', endDate: '2030-06-01' })).status).toBe(400)
    expect((await send('PATCH', `/api/collections/${first.id}`, { endDate: '2030-05-01' })).status).toBe(400)
    const moved = await send<{ collection: Collection }>('PATCH', `/api/collections/${first.id}`, { endDate: '2030-06-09' })
    expect(moved.data.collection).toMatchObject({ name: 'Lake', startDate: '2030-06-01', endDate: '2030-06-09' })
  })

  it('packs, and suggests only what is in the bag', async () => {
    const items = await addPair()
    await send('POST', '/api/items', { name: 'Left at home', category: 'tops' })
    const { id } = (await create({ name: 'Lake' })).data.collection
    const packed = await send<{ collection: Collection }>('PUT', `/api/collections/${id}/items`, {
      items: items.map(({ garmentId }) => ({ garmentId, packed: true, qtyPacked: 1 })),
    })
    expect(packed.data.collection.items.every((i) => i.packed)).toBe(true)
    const { data } = await send<{ recommendations: Outfit[] }>('GET', `/api/outfits/recommend?collectionId=${id}`)
    expect(data.recommendations).toHaveLength(1)
  })

  it('changes only what it is told about a packed piece, and all or nothing', async () => {
    const [{ garmentId }] = await addPair()
    const { id } = (await create({ name: 'Lake' })).data.collection
    const put = async (item: object, mode = 'merge') => (await send<{ collection: Collection }>('PUT', `/api/collections/${id}/items`, { mode, items: [{ garmentId, ...item }] }))
    await put({ packed: true, qtyPacked: 2, notes: 'blue one' })
    expect((await put({ notes: 'folded' })).data.collection.items).toEqual([{ garmentId, packed: true, qtyPacked: 2, notes: 'folded' }])
    expect((await put({ packed: false })).data.collection.items).toEqual([{ garmentId, packed: false, qtyPacked: 0, notes: 'folded' }])
    expect((await put({ packed: true, notes: null })).data.collection.items).toEqual([{ garmentId, packed: true, qtyPacked: 1, notes: null }])
    expect((await put({}, 'replace')).data.collection.items).toEqual([{ garmentId, packed: false, qtyPacked: 0, notes: null }])

    expect((await put({ notes: 'x'.repeat(501) })).status).toBe(400)
    const target = { category: 'tops', target: 1, label: 'Tops' }
    expect((await send('PATCH', `/api/collections/${id}`, { targets: Array(31).fill(target) })).status).toBe(400)
    const broken = [{ garmentId, notes: {} as string }]
    expect(() => vesto.db.setCollectionItems(id, broken, 'replace')).toThrow()
    expect((await send<{ collection: Collection }>('GET', `/api/collections/${id}`)).data.collection.items).toHaveLength(1)
  })
})

describe('the demo', () => {
  const piece = (id: string, category: Garment['category']) => ({
    ...garment({ id, category }),
    photos: [{ file: `${id.slice(5)}.webp`, thumb: `${id.slice(5)}.thumb.webp`, role: 'front' as const }],
  })
  const demo: DemoFile = {
    person: { file: 'person.webp' },
    garments: [piece('demo-tee', 'tops'), piece('demo-jeans', 'bottoms')],
    outfits: [{ id: 'demo-look', name: 'Easy day', occasion: 'casual', weather: 'mild', notes: null, render: 'look.webp', items: [{ garmentId: 'demo-tee', slot: 'top' }] }],
    trip: {
      id: 'demo-lake', name: 'Lake', description: null, startDate: '2020-01-03', endDate: '2020-01-05', location: null, gapsNote: null, targets: [],
      items: [{ garmentId: 'demo-tee', packed: true, qtyPacked: 1, notes: null }],
    },
  }
  beforeEach(() => {
    for (const file of ['person', 'look', 'tee', 'tee.thumb', 'jeans', 'jeans.thumb']) store(`demo/media/${file}.webp`)
    writeFileSync(join(tmp, 'demo/media/person.webp'), 'another person')
    writeFileSync(join(tmp, 'demo/wardrobe.json'), JSON.stringify(demo))
  })

  it('loads into an empty wardrobe only, and leaves without a trace', async () => {
    expect((await send('DELETE', '/api/demo')).status).toBe(404)
    expect((await send('POST', '/api/demo')).status).toBe(201)
    const loaded = await catalog()
    expect(loaded.garments).toHaveLength(2)
    expect(loaded.collections[0].items).toHaveLength(1)
    expect(nextTrip(loaded.collections, today())?.name).toBe('Lake')
    const urls = [
      loaded.person!.photoUrl,
      ...loaded.outfits.map((o) => o.renderUrl!),
      ...loaded.garments.flatMap((g) => g.photos.flatMap((p) => [p.url, p.thumbUrl, p.originalUrl])),
    ]
    for (const url of urls) expect((await vesto.app.request(url)).status, url).toBe(200)
    expect((await send('POST', '/api/demo')).status).toBe(409)

    expect((await send('DELETE', '/api/demo')).status).toBe(200)
    expect(await catalog()).toMatchObject({ garments: [], outfits: [], collections: [], person: null })
    expect((await vesto.app.request(urls[1])).status).toBe(404)
  })

  it('keeps what the wearer added', async () => {
    await send('POST', '/api/demo')
    const mine = await addPair()
    await send('PUT', '/api/person/photo', upload())
    await send('POST', '/api/outfits', { name: 'Mine', items: mine })
    await send('POST', '/api/outfits', { name: 'Only demo clothes', items: [{ garmentId: 'demo-jeans', slot: 'bottom' }] })
    await send('POST', '/api/collections', { name: 'My trip' })
    await send('DELETE', '/api/demo')
    const left = await catalog()
    expect(left.garments.map((g) => g.id).sort()).toEqual(['grey-pants', 'plain-shirt'])
    expect(left.outfits.map((o) => o.name)).toEqual(['Mine'])
    expect(left.collections.map((t) => t.name)).toEqual(['My trip'])
    expect(left.person).not.toBeNull()
  })

  it('does not replace a photo that was already there', async () => {
    await send('PUT', '/api/person/photo', upload())
    const before = (await catalog()).person
    await send('POST', '/api/demo')
    await send('DELETE', '/api/demo')
    expect((await catalog()).person).toEqual(before)
  })
})

describe('the clear-out advice', () => {
  it('follows every change, also one made by another program', async () => {
    const [{ garmentId }] = await addPair()
    const pieces = async () => (await catalog()).audit.totalPieces
    expect(await pieces()).toBe(2)
    await send('PATCH', `/api/items/${garmentId}`, { quantity: 4 })
    expect(await pieces()).toBe(5)
    const other = new VestoDb(tmp)
    other.deleteGarment(garmentId)
    other.close()
    expect(await pieces()).toBe(1)
  })
})

describe('files', () => {
  it('come with headers that keep other sites out', async () => {
    for (const path of ['/api/catalog', '/llms.txt', '/media/none.webp', '/nowhere']) {
      const { headers } = await vesto.app.request(path)
      expect(headers.get('content-security-policy'), path).toContain("default-src 'self'")
      expect(headers.get('x-frame-options')).toBe('DENY')
      expect(headers.get('x-content-type-options')).toBe('nosniff')
      expect(headers.get('referrer-policy')).toBe('no-referrer')
    }
  })

  it('serves nothing outside the media folder and only pictures', async () => {
    cpSync(join(tmp, 'vesto.sqlite'), join(tmp, 'media/copy.sqlite'), { recursive: true })
    writeFileSync(join(tmp, 'keys.json'), '{}')
    expect(existsSync(join(tmp, 'media/copy.sqlite'))).toBe(true)
    for (const path of ['/media/copy.sqlite', '/media/../keys.json', '/media/%2e%2e/keys.json', '/media//etc/hostname', '/media/']) {
      expect((await vesto.app.request(path)).status, path).toBe(404)
    }
  })

  it('answers unknown hosts with nothing', async () => {
    expect((await vesto.app.request('/api/catalog', { headers: { host: 'evil.example.com' } })).status).toBe(403)
  })
})
