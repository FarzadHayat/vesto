import { lookup as dnsLookup } from 'node:dns'
import type { IncomingMessage } from 'node:http'
import { get as getHttp } from 'node:http'
import { get as getHttps } from 'node:https'
import { BlockList, isIP } from 'node:net'
import type { LookupFunction } from 'node:net'
import { pipeline } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

/** A page or picture that could not be fetched, in words the person can read. */
export class ShopError extends Error {}

export interface Download {
  /** Where it was in the end, after redirects. */
  url: string
  type: string
  body: Buffer
}

/** Gets one file from the public internet. */
export type Web = (url: string, opts: { accept: string; maxBytes: number }) => Promise<Download>

const TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 6
const BLOCKED = 'This shop does not let Vesto open its page. Add a screenshot or photo of it instead.'

const NOT_PUBLIC = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) NOT_PUBLIC.addSubnet(net, bits)
// Teredo and 6to4 addresses can carry a private IPv4 address inside
for (const [net, bits] of [['2001::', 32], ['2002::', 16]] as const) NOT_PUBLIC.addSubnet(net, bits, 'ipv6')
const PUBLIC_V6 = new BlockList()
PUBLIC_V6.addSubnet('2000::', 3, 'ipv6')

/** An address on the internet, not on this machine, the home network or a private one such as Tailscale. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !NOT_PUBLIC.check(address)
  return isIP(address) === 6 && PUBLIC_V6.check(address, 'ipv6') && !NOT_PUBLIC.check(address, 'ipv6')
}

/** The check sits in the connection itself, so a name cannot answer with another address the second time it is asked. */
const publicLookup: LookupFunction = (hostname, options, done) => {
  dnsLookup(hostname, { ...options, all: true }, (err, found) => {
    if (err) return done(err, '')
    const addresses = found.filter((a) => isPublicAddress(a.address))
    if (addresses.length === 0) return done(new ShopError('This link does not lead to a shop on the internet.'), '')
    if (options.all) return done(null, addresses)
    done(null, addresses[0].address, addresses[0].family)
  })
}

export function checkAddress(link: string): URL {
  const url = URL.canParse(link) ? new URL(link) : null
  const host = url?.hostname.replace(/^\[|\]$/g, '') ?? ''
  if (!url || !/^https?:$/.test(url.protocol) || url.port || url.username || (isIP(host) && !isPublicAddress(host))) {
    throw new ShopError('This is not a link to a shop.')
  }
  return url
}

export const fetchPublic: Web = async (link, { accept, maxBytes }) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = checkAddress(link)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await open(url, accept, signal)
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy()
        url = checkAddress(new URL(res.headers.location, url).href)
        continue
      }
      if (status !== 200) {
        res.destroy()
        if (status === 404 || status === 410) throw new ShopError('The shop no longer has this page.')
        throw new ShopError(status === 429 ? 'This shop is turning Vesto away right now. Try again in a minute, or add a screenshot instead.' : BLOCKED)
      }
      return { url: url.href, type: res.headers['content-type'] ?? '', body: await readAll(res, maxBytes) }
    }
  } catch (err) {
    if (err instanceof ShopError) throw err
    if (signal.aborted) throw new ShopError('The shop took too long to answer. Try again, or add a screenshot instead.')
    throw new ShopError('The shop could not be reached. Check the link, or add a screenshot instead.', { cause: err })
  }
  throw new ShopError(BLOCKED)
}

function open(url: URL, accept: string, signal: AbortSignal): Promise<IncomingMessage> {
  const headers = {
    Accept: accept,
    'Accept-Encoding': 'gzip, deflate, br',
    'Accept-Language': 'en',
    'User-Agent': 'Mozilla/5.0 (compatible; Vesto)',
  }
  return new Promise((resolve, reject) => {
    const get = url.protocol === 'https:' ? getHttps : getHttp
    get(url, { headers, lookup: publicLookup, signal, agent: false }, resolve).on('error', reject)
  })
}

const UNPACK: Record<string, () => NodeJS.ReadWriteStream> = { gzip: createGunzip, deflate: createInflate, br: createBrotliDecompress }

/** Counts after unpacking, so a small file cannot blow up into a huge one. */
async function readAll(res: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const unpack = UNPACK[res.headers['content-encoding'] ?? '']?.()
  const body = unpack ? pipeline(res, unpack, () => {}) : res
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of body as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > maxBytes) throw new ShopError('This page is too large. Add a screenshot instead.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
