import sharp from 'sharp'
import { guessKind } from '../../shared/kinds.ts'
import { firstLink } from '../../shared/links.ts'
import type { ShopFind } from '../../shared/types.ts'
import { MAX_PIXELS, PLINTH } from '../images/photo.ts'
import { pictureList, readProductPage } from './page.ts'
import { checkAddress, ShopError } from './web.ts'
import type { Web } from './web.ts'

const PAGE = { accept: 'text/html,application/xhtml+xml', maxBytes: 8 * 1024 * 1024 }
const PICTURE = { accept: 'image/webp,image/jpeg,image/png,image/avif;q=0.8', maxBytes: 20 * 1024 * 1024 }
const FORMATS = new Set(['jpeg', 'png', 'webp', 'heif', 'gif'])
/** Anything narrower is a logo or an icon. */
const MIN_WIDTH = 200

const NO_PICTURE = 'No picture was found on this page. Add a screenshot or photo of it instead.'

/** Opens a shop's page, and brings back what it sells with small copies of the pictures to choose from. */
export async function findInShop(web: Web, text: string): Promise<ShopFind> {
  const link = firstLink(text)
  if (!link) throw new ShopError('This is not a link to a shop.')
  const page = await web(link, PAGE)
  if (page.type.startsWith('image/')) {
    const preview = await previewOf(page.body)
    if (!preview) throw new ShopError(NO_PICTURE)
    return { url: page.url, shop: new URL(page.url).hostname.replace(/^www\./, ''), name: null, brand: null, colorName: null, price: null, kind: null, pictures: [{ url: page.url, preview }] }
  }

  const { pictures, ...product } = readProductPage(page.body.toString('utf8'), page.url)
  const all = pictureList([...pictures, ...(await shopifyPictures(web, page.url))], page.url)
  const previews = await Promise.all(all.map(async (url) => ({ url, preview: await web(url, PICTURE).then((p) => previewOf(p.body), () => null) })))
  const seen = previews.flatMap(({ url, preview }) => (preview ? [{ url, preview }] : []))
  if (seen.length === 0) throw new ShopError(NO_PICTURE)
  return { url: withoutTracking(page.url), ...product, kind: guessKind(product.name ?? ''), pictures: seen }
}

export async function shopPicture(web: Web, url: string): Promise<Buffer> {
  return (await web(checkAddress(url).href, PICTURE)).body
}

/** Many small shops run on Shopify, whose pages name one picture. The rest are in a file next to the page. */
async function shopifyPictures(web: Web, url: string): Promise<unknown[]> {
  const { origin, pathname } = new URL(url)
  const product = /\/products\/[^/.]+\/?$/.exec(pathname)?.[0]
  if (!product) return []
  try {
    const { body } = await web(`${origin}${product.replace(/\/$/, '')}.json`, { ...PAGE, accept: 'application/json' })
    const images: unknown = JSON.parse(body.toString('utf8'))?.product?.images
    return Array.isArray(images) ? images.map((i) => i?.src) : []
  } catch {
    return []
  }
}

/** Sent along with the answer, so the browser never has to ask the shop itself. */
async function previewOf(picture: Buffer): Promise<string | null> {
  try {
    const { format, width } = await sharp(picture, { limitInputPixels: MAX_PIXELS }).metadata()
    if (!FORMATS.has(format) || width < MIN_WIDTH) return null
    const small = await sharp(picture, { limitInputPixels: MAX_PIXELS, autoOrient: true })
      .resize(360, 480, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: PLINTH })
      .webp({ quality: 78 })
      .toBuffer()
    return `data:image/webp;base64,${small.toString('base64')}`
  } catch {
    return null
  }
}

function withoutTracking(link: string): string {
  const url = new URL(link)
  const keys = Array.from(url.searchParams.keys())
  for (const key of keys) if (/^(utm_|gclid|fbclid|gad_|srsltid|ref$)/i.test(key)) url.searchParams.delete(key)
  url.hash = ''
  return url.href
}
