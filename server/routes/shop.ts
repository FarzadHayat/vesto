import { join } from 'node:path'
import type { Hono } from 'hono'
import { nameColor } from '../../shared/colors.ts'
import { parseGarmentPatch } from '../../shared/garments.ts'
import { guessKind } from '../../shared/kinds.ts'
import type { Garment } from '../../shared/types.ts'
import { mainColor } from '../images/color.ts'
import { findInShop, shopPicture } from '../shop/find.ts'
import { addGarmentPhoto, badRequest, describeAdded, newStem, photoIn, readObject, valid, type AppContext } from './context.ts'

const GIVEN = ['name', 'category', 'size', 'brand', 'price', 'colorName', 'shopUrl'] as const

/** Things not bought yet: look one up in a shop, then try it on like the rest of the clothes. */
export function shopRoutes(app: Hono, ctx: AppContext) {
  const { db, dataDir, web, turn } = ctx

  app.post('/api/shop/find', turn, async (c) => {
    const { url } = await readObject(c)
    if (typeof url !== 'string' || url.length > 4000) return badRequest('url is required')
    return c.json({ find: await findInShop(web, url) })
  })

  app.post('/api/shop/items', turn, async (c) => {
    const form = await c.req.parseBody().catch(() => badRequest('Send a form with a file or pictureUrl field'))
    // What was typed or read from the shop's page is right. The rest is worked out from the picture
    const filled = GIVEN.flatMap((key) => (typeof form[key] === 'string' && form[key].trim() ? [[key, form[key].trim()]] : []))
    const given = valid(() => parseGarmentPatch(Object.fromEntries(filled)))
    const { file, pictureUrl } = form
    if (!(file instanceof File) && typeof pictureUrl !== 'string') return badRequest('Send a file or a pictureUrl')
    const photo = file instanceof File ? await photoIn(file) : await shopPicture(web, pictureUrl as string)

    const guess = guessKind(given.name ?? '')
    const category = given.category ?? guess?.category ?? 'tops'
    const stem = newStem()
    const garment = () => db.createGarment({ ...given, name: given.name ?? 'New find', category, owned: false, condition: 'like-new' })
    const added = await addGarmentPhoto(ctx, photo, { stem, role: 'front', file: `${stem}.webp`, garment })

    const { details, message } = await describeAdded(ctx, added)
    const extra: Partial<Garment> = details ?? (await fromPicture(added.url, category))
    // What it is called only fits the category it was called that in
    const kind = [details, guess].find((k) => k?.category === (given.category ?? details?.category ?? category))
    db.updateGarment(added.garmentId, { ...extra, ...given, ...(kind && { subcategory: kind.subcategory }), condition: 'like-new', conditionNote: null })
    return c.json({ item: db.getGarment(added.garmentId), described: details !== null, message }, 201)
  })

  async function fromPicture(url: string, category: Garment['category']): Promise<Partial<Garment>> {
    const colorHex = await mainColor(join(dataDir, url), category)
    return colorHex ? { colorHex, colorName: nameColor(colorHex) } : {}
  }
}
