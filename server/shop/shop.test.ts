import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { findInShop } from './find.ts'
import { readProductPage } from './page.ts'
import { checkAddress, fetchPublic, isPublicAddress, ShopError, type Web } from './web.ts'

const wide = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#336699' } }).jpeg().toBuffer()
const icon = await sharp({ create: { width: 48, height: 48, channels: 3, background: '#336699' } }).png().toBuffer()

/** Shops made of a few files. Everything else is missing. */
const shop = (files: Record<string, string | Buffer>): Web => async (url) => {
  const body = files[url]
  if (body === undefined) throw new ShopError('missing')
  return { url, type: typeof body === 'string' ? 'text/html' : 'image/jpeg', body: Buffer.from(body) }
}

describe('a product page', () => {
  it('is read from its structured data', () => {
    const page = readProductPage(`<meta property="og:site_name" content="Smith &amp; Co"><script type="application/ld+json">not json</script>
      <script type="application/ld+json">{"@graph":[{"@type":"BreadcrumbList"},{"@type":["Product"],"name":"Linen &quot;Rio&quot; <b>Shirt</b>","brand":{"name":"Rio"},"color":"Sand",
      "image":[{"url":"//cdn.shop.com/a.jpg?w=100"},"https://cdn.shop.com/a.jpg?w=900","/b.jpg"],"offers":[{"price":"1,059.00","priceCurrency":"AUD"}]}]}</script>`, 'https://www.shop.com/products/x')
    expect(page).toEqual({
      name: 'Linen "Rio" Shirt', brand: 'Rio', shop: 'Smith & Co', colorName: 'Sand', price: 'A$1,059.00',
      pictures: ['https://cdn.shop.com/a.jpg?w=100', 'https://www.shop.com/b.jpg'],
    })
  })

  it('falls back on the tags made for sharing', () => {
    const page = readProductPage(`<meta content='Wool Coat | Shop' property='og:title'><meta property="og:image" content="http://shop.com/i?id=1&amp;w=2">
      <meta property="product:price:amount" content="59,95"><meta property="product:price:currency" content="EUR">`, 'https://www.shop.com/coat')
    expect(page).toMatchObject({ name: 'Wool Coat', shop: 'shop.com', price: '€59.95', pictures: ['https://shop.com/i?id=1&w=2'] })
  })

  it('may say nothing at all', () => {
    expect(readProductPage('<p>Hello', 'https://shop.com/')).toEqual({ name: null, brand: null, shop: 'shop.com', colorName: null, price: null, pictures: [] })
  })
})

describe('finding something in a shop', () => {
  it('brings small copies of the pictures, without icons and broken ones', async () => {
    const find = await findInShop(shop({
      'https://shop.com/products/shirt?utm_source=x&color=2': '<meta property="og:title" content="Blue shirt"><meta property="og:image" content="/a.jpg"><meta property="og:image" content="/icon.png">',
      'https://shop.com/products/shirt.json': JSON.stringify({ product: { images: [{ src: 'https://shop.com/a.jpg?v=1' }, { src: 'https://shop.com/b.jpg' }, { src: 'https://shop.com/gone.jpg' }] } }),
      'https://shop.com/a.jpg': wide, 'https://shop.com/b.jpg': wide, 'https://shop.com/icon.png': icon,
    }), 'See https://shop.com/products/shirt?utm_source=x&color=2')
    expect(find).toMatchObject({ name: 'Blue shirt', kind: { category: 'tops' }, url: 'https://shop.com/products/shirt?color=2' })
    expect(find.pictures.map((p) => p.url)).toEqual(['https://shop.com/a.jpg', 'https://shop.com/b.jpg'])
    expect(find.pictures[0].preview).toMatch(/^data:image\/webp;base64,/)
  })

  it('takes a link straight to a picture, and says when there is none', async () => {
    const web = shop({ 'https://shop.com/a.jpg': wide, 'https://shop.com/': '<p>Welcome' })
    expect((await findInShop(web, 'https://shop.com/a.jpg')).pictures).toHaveLength(1)
    await expect(findInShop(web, 'https://shop.com/')).rejects.toThrow('No picture')
    await expect(findInShop(web, 'a nice shirt')).rejects.toThrow('not a link')
  })
})

describe('the way out to the internet', () => {
  it.each(['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '100.100.1.1', '169.254.169.254', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fd7a::1', 'fe80::1', '2002:7f00:1::', '64:ff9b::7f00:1'])(
    'does not lead to %s', (address) => expect(isPublicAddress(address)).toBe(false))
  it.each(['1.1.1.1', '172.32.0.1', '2606:4700::1111'])('leads to %s', (address) => expect(isPublicAddress(address)).toBe(true))
  it.each(['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:7f00:1]/', 'https://shop.com:4780/', 'file:///etc/passwd', 'https://me:pass@shop.com/'])(
    'refuses %s', (link) => expect(() => checkAddress(link)).toThrow(ShopError))
  it('refuses a name that points at this machine', async () => {
    await expect(fetchPublic('http://localhost/', { accept: '*/*', maxBytes: 10 })).rejects.toThrow('does not lead to a shop')
  })
})
