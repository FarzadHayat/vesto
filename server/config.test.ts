import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadConfig } from './config.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vesto-config-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const load = (config?: unknown, env = {}) => {
  if (config !== undefined) writeFileSync(join(dir, 'config.json'), typeof config === 'string' ? config : JSON.stringify(config))
  return loadConfig(dir, env)
}

describe('loadConfig', () => {
  it('uses safe defaults without a file', () => {
    expect(load()).toMatchObject({ allowedHosts: [], access: [], inboxDir: join(dir, 'inbox'), imageCommand: null })
  })

  it('reads the file and lets the environment add to it', () => {
    const config = load(
      {
        allowedHosts: ['Wardrobe.Example.com'],
        access: [{ host: 'closet.example.com', header: 'X-Email', value: 'me@example.com' }],
        inboxDir: '~/Photos',
        imageCommand: { label: 'Studio', argv: ['draw', '{prompt}'] },
      },
      { VESTO_ALLOWED_HOSTS: 'one.example.com, two.example.com' },
    )
    expect(config).toMatchObject({
      allowedHosts: ['wardrobe.example.com', 'one.example.com', 'two.example.com'],
      access: [{ host: 'closet.example.com', header: 'x-email', value: 'me@example.com' }],
      inboxDir: join(homedir(), 'Photos'),
      imageCommand: { label: 'Studio', argv: ['draw', '{prompt}'], timeoutSeconds: 240 },
    })
    expect(load(undefined, { VESTO_INBOX: '/srv/inbox' }).inboxDir).toBe('/srv/inbox')
  })

  it.each([
    ['{ oops', 'not valid JSON'],
    [{ allowedHost: ['x'] }, 'unknown setting "allowedHost"'],
    [{ allowedHosts: 'x.example.com' }, 'allowedHosts must be a list'],
    [{ allowedHosts: ['https://x.example.com'] }, 'bare host name'],
    [{ access: [{ host: 'x.example.com', header: 'x-email' }] }, 'access value'],
    [{ access: [{ host: 'x.example.com', header: 'x-email', value: '' }] }, 'access value'],
    [{ imageCommand: { label: 'x', argv: [] } }, 'argv'],
    [{ imageCommand: { label: 'x', argv: ['x'], timeoutSeconds: 0 } }, 'timeoutSeconds'],
    [[], 'must be an object'],
  ])('refuses %j', (config, message) => {
    expect(() => load(config)).toThrow(message)
  })
})
