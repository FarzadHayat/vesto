import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { requestGuard } from './guard.ts'

const app = new Hono()
app.use(
  '*',
  requestGuard({
    allowedHosts: ['wardrobe.example.com', 'closet.example.com'],
    access: [{ host: 'closet.example.com', header: 'x-login-email', value: 'Me@example.com' }],
  }),
)
app.all('*', (c) => c.text('in'))

const status = async (host: string, headers: Record<string, string> = {}, method = 'GET') =>
  (await app.request('/', { method, headers: { host, ...headers } })).status

describe('requestGuard', () => {
  it.each(['localhost:4780', '127.0.0.1:4780', '[::1]:4780', '192.168.1.20', 'app.localhost', 'Wardrobe.Example.com:443', 'wardrobe.example.com.'])(
    'answers %s',
    async (host) => expect(await status(host)).toBe(200),
  )

  it.each(['evil.example.com', 'localhost.evil.com', '127.0.0.1.evil.com', '[evil]', '1.2.3', 'notlocalhost', ''])(
    'refuses %s',
    async (host) => expect(await status(host)).toBe(403),
  )

  it('asks a host behind a login for the right person, even when it is also allowed', async () => {
    expect(await status('closet.example.com')).toBe(403)
    expect(await status('closet.example.com.')).toBe(403)
    expect(await status('closet.example.com', { 'x-login-email': 'you@example.com' })).toBe(403)
    expect(await status('closet.example.com:8443', { 'x-login-email': 'ME@example.com' })).toBe(200)
  })

  it('refuses changes sent from another site', async () => {
    const post = (headers: Record<string, string>) => status('localhost:4780', headers, 'POST')
    expect(await post({})).toBe(200)
    expect(await post({ origin: 'http://localhost:4780', 'sec-fetch-site': 'same-origin' })).toBe(200)
    expect(await post({ 'sec-fetch-site': 'cross-site' })).toBe(403)
    expect(await post({ origin: 'https://evil.example.com' })).toBe(403)
    expect(await post({ origin: 'http://localhost:3000' })).toBe(403)
    expect(await post({ origin: 'null' })).toBe(403)
    expect(await status('localhost:4780', { 'sec-fetch-site': 'cross-site' })).toBe(200)
  })
})
