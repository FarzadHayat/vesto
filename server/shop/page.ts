/** Reads what a shop's page says about the thing it sells. Everything in it is untrusted text. */
export interface ProductPage {
  name: string | null
  brand: string | null
  shop: string
  colorName: string | null
  price: string | null
  /** Addresses of its pictures, the main one first. */
  pictures: string[]
}

type Json = Record<string, unknown>

const MAX_PICTURES = 8
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-' }

function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole
    const code = dec ? Number(dec) : parseInt(hex, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const text = decode(String(value)).replace(/<[^>]{0,200}>/g, ' ').replace(/[\p{C}\s]+/gu, ' ').trim()
  return Array.from(text).slice(0, max).join('').trim() || null
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])

function metaTags(html: string): Map<string, string[]> {
  const tags = new Map<string, string[]>()
  for (const [tag] of html.matchAll(/<meta\s(?:[^>"']|"[^"]*"|'[^']*'){0,3000}>/gi)) {
    const attributes = new Map([...tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3]]))
    const key = (attributes.get('property') ?? attributes.get('name'))?.toLowerCase()
    const content = attributes.get('content')
    if (key && content) tags.set(key, [...(tags.get(key) ?? []), content])
  }
  return tags
}

/** The first product in the page's structured data, wherever it is tucked in. */
function findProduct(html: string): Json | null {
  for (const [, text] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const product = productIn(JSON.parse(text), 0)
      if (product) return product
    } catch {
      // Some shops write broken data. The other tags are still there
    }
  }
  return null
}

function productIn(value: unknown, depth: number): Json | null {
  if (depth > 6) return null
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = productIn(entry, depth + 1)
      if (found) return found
    }
    return null
  }
  if (!isObject(value)) return null
  if (list(value['@type']).some((t) => /(^|\/)Product(Group)?$/.test(String(t)))) return value
  return productIn([value['@graph'], value.mainEntity], depth + 1)
}

function money(amount: unknown, currency: unknown): string | null {
  const value = Number(String(amount ?? '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'))
  if (!(value > 0)) return null
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: String(currency) }).format(value)
  } catch {
    return String(value)
  }
}

function priceOf(product: Json | null, meta: Map<string, string[]>): string | null {
  const variants = list(product?.hasVariant).filter(isObject)
  for (const offer of [product, ...variants].flatMap((p) => list(p?.offers)).filter(isObject)) {
    const inner = list(offer.priceSpecification).find(isObject)
    const price = money(offer.price ?? offer.lowPrice ?? inner?.price, offer.priceCurrency ?? inner?.priceCurrency)
    if (price) return price
  }
  const tag = (name: string) => (meta.get(`product:${name}`) ?? meta.get(`og:${name}`))?.[0]
  return money(tag('price:amount'), tag('price:currency'))
}

const pictureOf = (value: unknown): unknown => (isObject(value) ? (value.contentUrl ?? value.url ?? value.image) : value)

/** Each picture once. Shops list the same one at several sizes, which only differ behind the question mark. */
export function pictureList(found: unknown[], base: string): string[] {
  const byPath = new Map<string, string>()
  for (const entry of found.flatMap((f) => list(pictureOf(f)))) {
    if (typeof entry !== 'string' || !URL.canParse(decode(entry), base)) continue
    const url = new URL(decode(entry), base)
    if (!/^https?:$/.test(url.protocol) || /\.svg$/i.test(url.pathname)) continue
    // Some pages still list http addresses of pictures they serve over https
    if (base.startsWith('https:')) url.protocol = 'https:'
    // Some shops name the picture itself behind the question mark
    const key = /\.\w{3,4}$/.test(url.pathname) ? url.host + url.pathname : url.href
    if (!byPath.has(key)) byPath.set(key, url.href)
  }
  return [...byPath.values()].slice(0, MAX_PICTURES)
}

export function readProductPage(html: string, url: string): ProductPage {
  const meta = metaTags(html)
  const product = findProduct(html)
  const variants = list(product?.hasVariant).filter(isObject)
  const brand = product?.brand
  // A page title usually ends in the name of the shop
  const title = (meta.get('og:title')?.[0] ?? /<title[^>]*>([^<]{1,500})/i.exec(html)?.[1])?.split(/\s+[|–—]\s+/)[0]
  return {
    name: clean(product?.name, 80) ?? clean(title, 80),
    brand: clean(isObject(brand) ? brand.name : brand, 60) ?? clean(meta.get('product:brand')?.[0], 60),
    shop: clean(meta.get('og:site_name')?.[0], 60) ?? new URL(url).hostname.replace(/^www\./, ''),
    colorName: clean(product?.color, 40),
    price: priceOf(product, meta),
    pictures: pictureList(
      [...list(product?.image), ...(meta.get('og:image:secure_url') ?? []), ...(meta.get('og:image') ?? []), ...(meta.get('twitter:image') ?? []), ...variants.flatMap((v) => list(v.image))],
      url,
    ),
  }
}
