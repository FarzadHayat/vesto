/** Stands in for the shops on the internet: one shop that sells a striped shirt, and one that keeps everybody out. */
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { ShopError } from '../../server/shop/web.ts'
import type { Web } from '../../server/shop/web.ts'

export { ShopError } from '../../server/shop/web.ts'

const DEMO = join(import.meta.dirname, '../../demo/media')
const PAGE = `<html><head><meta property="og:site_name" content="Example Shop">
<script type="application/ld+json">{"@type":"Product","name":"Riviera Striped Shirt","image":["/p/look-gallery.webp","/p/striped-shirt.webp"],
"offers":{"price":"79.00","priceCurrency":"EUR"}}</script></head></html>`

export const fetchPublic: Web = async (link) => {
  const url = new URL(link)
  if (url.host !== 'shop.example.com') throw new ShopError('This shop does not let Vesto open its page. Add a screenshot or photo of it instead.')
  if (url.pathname.startsWith('/p/')) return { url: link, type: 'image/webp', body: await readFile(join(DEMO, basename(url.pathname))) }
  return { url: link, type: 'text/html', body: Buffer.from(PAGE) }
}
