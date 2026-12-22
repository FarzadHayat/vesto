import { isIP } from 'node:net'
import type { Context, MiddlewareHandler } from 'hono'
import type { VestoConfig } from './config.ts'

/** Only this server's own files run or show up, and no other page can put the wardrobe in a frame. */
const POLICY = [
  "default-src 'self'",
  // Photos just picked are blob: addresses, and the build puts very small pictures and fonts into the styles as data:
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next()
  c.header('Content-Security-Policy', POLICY)
  c.header('X-Frame-Options', 'DENY')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
}

const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Keeps other web pages out. An unknown host name is refused because a page on the internet can point its own name at
 * this machine (DNS rebinding), and a change is refused when it was sent from another site.
 */
export function requestGuard({ allowedHosts, access }: Pick<VestoConfig, 'allowedHosts' | 'access'>): MiddlewareHandler {
  return async (c, next) => {
    const hostHeader = (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase()
    const host = withoutPort(hostHeader)

    const logins = access.filter((a) => a.host === host)
    if (logins.length > 0) {
      if (!logins.some((a) => c.req.header(a.header)?.toLowerCase() === a.value.toLowerCase())) return c.text('Forbidden', 403)
    } else if (!isLocal(host) && !allowedHosts.includes(host)) {
      return c.text('This host name is not allowed. Add it to allowedHosts in config.json.', 403)
    }

    if (!READS.has(c.req.method) && isFromAnotherSite(c, hostHeader)) {
      return c.json({ error: 'Changes can only be made from the wardrobe itself' }, 403)
    }
    await next()
  }
}

function withoutPort(host: string): string {
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]
  return name.replace(/\.$/, '')
}

function isLocal(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  return host.startsWith('[') ? isIP(host.slice(1, -1)) === 6 : isIP(host) === 4
}

function isFromAnotherSite(c: Context, hostHeader: string): boolean {
  if (c.req.header('sec-fetch-site') === 'cross-site') return true
  const origin = c.req.header('origin')
  if (origin === undefined) return false
  return !URL.canParse(origin) || new URL(origin).host !== hostHeader
}
