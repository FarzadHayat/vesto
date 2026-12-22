import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_OCCASIONS } from '../../shared/settings.ts'
import type { AiSettings } from '../../shared/types.ts'
import type { VestoConfig } from '../config.ts'
import { AiError, createAi } from './index.ts'

const KEY = 'test-key-1234567890'
const picture = await sharp({ create: { width: 3, height: 4, channels: 3, background: '#123456' } }).png().toBuffer()
const described = {
  name: 'Grey tee', category: 'tops', subcategory: 't-shirt', brand: null, size: null, fabric: null, colorName: 'Grey', colorHex: '#888888',
  secondaryColorHex: null, pattern: 'solid', fit: 'regular', weight: 'light', breathability: 4, formality: 2, occasions: ['casual'],
  condition: 'good', conditionNote: null,
}

let dataDir: string
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), 'vesto-ai-')) })
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

type Reply = { status?: number; body?: unknown } | Error
const geminiReply = (part: object): Reply => ({ body: { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [part] }] } })
const geminiImage = geminiReply({ type: 'image', data: picture.toString('base64') })
const openaiImage: Reply = { body: { data: [{ b64_json: picture.toString('base64') }] } }

function fakeFetch(...replies: Reply[]) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const reply = replies.shift()
    if (!reply) throw new Error('unexpected call')
    if (reply instanceof Error) throw reply
    return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 })
  })
}

function setup(opts: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv; ai?: Partial<AiSettings>; command?: VestoConfig['imageCommand'] } = {}) {
  const config: VestoConfig = { allowedHosts: [], access: [], inboxDir: '', cutoutModel: '', imageCommand: opts.command ?? null }
  const settings: AiSettings = { provider: null, fallback: null, models: {}, textModels: {}, ...opts.ai }
  return createAi({ dataDir, config, getSettings: () => settings, env: opts.env ?? {}, fetch: opts.fetch ?? fakeFetch() })
}

const sent = (fetch: ReturnType<typeof fakeFetch>, n = 0) => {
  const [url, init] = fetch.mock.calls[n]
  return { url: String(url), headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : null }
}
const request = { prompt: 'A portrait', images: [{ name: 'person.png', png: picture }, { name: 'shirt.png', png: picture }] }
const failure = (work: Promise<unknown>) => work.then(() => { throw new Error('should have failed') }, (err: AiError) => err)

describe('keys', () => {
  const file = () => join(dataDir, 'keys.json')

  it('checks a key before saving it, and keeps the file private', async () => {
    const fetch = fakeFetch({ body: { models: [] } })
    const ai = setup({ fetch })
    expect(ai.imageReady()).toBe(false)
    await ai.saveKey('gemini', ` ${KEY}\n`)
    expect(statSync(file()).mode & 0o777).toBe(0o600)
    expect(readdirSync(dataDir)).toEqual(['keys.json'])
    expect(sent(fetch).url).not.toContain(KEY)
    expect(sent(fetch).headers['x-goog-api-key']).toBe(KEY)
    expect(ai.status().providers[0]).toMatchObject({ id: 'gemini', ready: true, keySource: 'saved' })
    expect(JSON.stringify(ai.status())).not.toContain(KEY)
    ai.removeKey('gemini')
    expect(ai.imageReady()).toBe(false)
  })

  it('does not save a key the service turns down', async () => {
    const google = { status: 400, body: { error: { code: 400, status: 'INVALID_ARGUMENT', message: `bad ${KEY}` } } }
    const ai = setup({ fetch: fakeFetch(google, { status: 401 }) })
    for (const id of ['gemini', 'openai']) {
      const err = await failure(ai.saveKey(id, KEY))
      expect(err).toMatchObject({ kind: 'key', retryable: false })
      expect(err.message).not.toContain(KEY)
    }
    expect(existsSync(file())).toBe(false)
  })

  it('refuses nonsense without calling anyone', async () => {
    const fetch = fakeFetch()
    const ai = setup({ fetch })
    for (const key of ['', 'short', 'two words here', 'line\nbreak-1234']) expect(await failure(ai.saveKey('openai', key))).toBeInstanceOf(AiError)
    for (const id of ['command', '__proto__', 'nope']) expect(await failure(ai.saveKey(id, KEY))).toBeInstanceOf(AiError)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('closes a file others can read, and copes with a broken one', () => {
    writeFileSync(file(), JSON.stringify({ openai: KEY }))
    chmodSync(file(), 0o644)
    const ai = setup()
    expect(ai.status().providers[1].keySource).toBe('saved')
    expect(statSync(file()).mode & 0o777).toBe(0o600)

    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    writeFileSync(file(), `{"openai": "${KEY}`)
    expect(ai.status().providers[1].ready).toBe(false)
    expect(JSON.stringify(log.mock.calls)).not.toContain(KEY)
  })

  it('prefers the key from the environment', async () => {
    writeFileSync(file(), JSON.stringify({ gemini: 'saved-key-123' }))
    const fetch = fakeFetch(geminiImage)
    const ai = setup({ fetch, env: { GEMINI_API_KEY: KEY } })
    expect(ai.status().providers[0].keySource).toBe('env')
    await ai.makeImage(request)
    expect(sent(fetch).headers['x-goog-api-key']).toBe(KEY)
  })
})

describe('gemini', () => {
  const env = { GEMINI_API_KEY: KEY }

  it('makes a portrait from all references, in order, without storing it', async () => {
    const fetch = fakeFetch(geminiImage)
    expect(await setup({ fetch, env }).makeImage(request)).toEqual({ value: picture, notice: null })
    const { url, body } = sent(fetch)
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
    expect(body).toMatchObject({ model: 'gemini-nano-banana-3', store: false, response_format: { type: 'image', aspect_ratio: '3:4' } })
    expect(body.input).toHaveLength(3)
    expect(body.input[0].text).toContain('1. person.png\n2. shirt.png')
    expect(body.input[1]).toEqual({ type: 'image', mime_type: 'image/png', data: picture.toString('base64') })
  })

  it('describes a photo with the chosen model', async () => {
    const fetch = fakeFetch(geminiReply({ type: 'text', text: JSON.stringify(described) }))
    const ai = setup({ fetch, env, ai: { textModels: { gemini: 'my-model' } } })
    expect(await ai.describeGarment(picture, DEFAULT_OCCASIONS)).toEqual({ value: described, notice: null })
    const { body } = sent(fetch)
    expect(body).toMatchObject({ model: 'my-model', store: false, response_format: { type: 'text', mime_type: 'application/json' } })
    expect(body.response_format.schema.properties.occasions.items.enum).toContain('night-out')
  })

  it.each([
    ['words instead of a picture', geminiReply({ type: 'text', text: 'I cannot' }), 'refused'],
    ['a safety block', { status: 400, body: { error: { code: 'image_safety', message: 'secret detail' } } }, 'refused'],
    ['an empty answer', { body: {} }, 'bad-response'],
    ['something that is not a picture', geminiReply({ type: 'image', data: 'aGVsbG8=' }), 'bad-response'],
    ['a daily limit', { status: 429, body: { error: { code: 'quota_exceeded' } } }, 'quota'],
    ['a short limit', { status: 429, body: { error: { code: 'rate_limit_exceeded' } } }, 'busy'],
    ['no credit', { status: 402 }, 'quota'],
    ['an older error shape', { status: 400, body: { error: { code: 400, details: [{ reason: 'API_KEY_INVALID' }] } } }, 'key'],
    ['the same wrapped in a list', { status: 400, body: [{ error: { code: 400, details: [{ reason: 'API_KEY_INVALID' }] } }] }, 'key'],
  ] as Array<[string, Reply, string]>)('explains %s', async (_, reply, kind) => {
    const err = await failure(setup({ fetch: fakeFetch(reply), env }).makeImage(request))
    expect(err).toBeInstanceOf(AiError)
    expect(err.kind).toBe(kind)
    expect(err.message).not.toContain('secret detail')
  })
})

describe('openai', () => {
  const env = { OPENAI_API_KEY: KEY }

  it('makes a portrait from all references without storing it', async () => {
    const fetch = fakeFetch(openaiImage)
    expect(await setup({ fetch, env }).makeImage(request)).toEqual({ value: picture, notice: null })
    const { url, headers, body } = sent(fetch)
    expect(url).toBe('https://api.openai.com/v1/images/edits')
    expect(headers.Authorization).toBe(`Bearer ${KEY}`)
    expect(body).toMatchObject({ model: 'gpt-image-2.6-sunburst', size: '1200x1600', store: false })
    expect(body.images.map((i: { image_url: string }) => i.image_url.slice(0, 22))).toEqual(Array(2).fill('data:image/png;base64,'))
  })

  it('describes a photo, and passes on a refusal', async () => {
    const message = (part: object) => ({ body: { error: null, output: [{ type: 'reasoning' }, { type: 'message', content: [part] }] } })
    const fetch = fakeFetch(message({ type: 'output_text', text: JSON.stringify(described) }), message({ type: 'refusal', refusal: 'no' }))
    const ai = setup({ fetch, env })
    expect(await ai.describeGarment(picture, DEFAULT_OCCASIONS)).toEqual({ value: described, notice: null })
    const { body } = sent(fetch)
    expect(body).toMatchObject({ model: 'gpt-6-luna', store: false, text: { format: { type: 'json_schema', strict: true } } })
    const { schema } = body.text.format
    expect(schema.required).toEqual(Object.keys(schema.properties))
    expect(await failure(ai.describeGarment(picture, DEFAULT_OCCASIONS))).toMatchObject({ kind: 'refused' })
  })

  it.each([
    [429, 'credit_balance_exhausted', 'quota', false],
    [429, 'slow_down', 'busy', true],
    [400, 'moderation_blocked', 'refused', false],
    [404, 'model_not_found', 'bad-response', false],
    [503, 'server_is_overloaded', 'busy', true],
  ])('maps %i %s to %s', async (status, code, kind, retryable) => {
    const fetch = fakeFetch({ status, body: { error: { code, message: KEY } } })
    const err = await failure(setup({ fetch, env }).makeImage(request))
    expect(err).toMatchObject({ kind, retryable })
    expect(err.message).not.toContain(KEY)
  })

  it('hides what a network error says, and passes a cancel on', async () => {
    const err = await failure(setup({ fetch: fakeFetch(new TypeError(`bad header ${KEY}`)), env }).makeImage(request))
    expect(err).toMatchObject({ kind: 'busy', retryable: true })
    expect(err.message + String(err.cause)).not.toContain(KEY)

    const stop = new AbortController()
    stop.abort()
    const cancelled = await failure(setup({ fetch: fakeFetch(new Error('x')), env }).makeImage({ ...request, signal: stop.signal }))
    expect(cancelled.name).toBe('AbortError')
  })
})

describe('choosing a provider', () => {
  const env = { GEMINI_API_KEY: KEY, OPENAI_API_KEY: KEY }

  it('never guesses between two', () => {
    expect(setup({ env }).imageReady()).toBe(false)
    expect(setup({ env, ai: { provider: 'openai' } }).imageReady()).toBe(true)
    expect(setup({ env: { GEMINI_API_KEY: KEY }, ai: { provider: 'openai' } }).imageReady()).toBe(false)
  })

  it('uses the fallback only after a failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ai = { provider: 'openai', fallback: 'gemini' }
    const works = fakeFetch(openaiImage)
    await setup({ fetch: works, env, ai }).makeImage(request)
    expect(works).toHaveBeenCalledOnce()

    const fails = fakeFetch({ status: 503 }, geminiImage)
    expect(await setup({ fetch: fails, env, ai }).makeImage(request)).toEqual({ value: picture, notice: 'OpenAI did not work, so Google Gemini was used instead.' })
    expect(warn).toHaveBeenCalledOnce()

    const err = await failure(setup({ fetch: fakeFetch({ status: 402 }, { status: 503 }), env, ai }).makeImage(request))
    expect(err).toMatchObject({ kind: 'quota', retryable: true })
    expect(err.message).toMatch(/OpenAI.*Google Gemini/)
  })

  it('says so when the fallback steps in for a service without a key', async () => {
    const ai = setup({ fetch: fakeFetch(geminiImage), env: { GEMINI_API_KEY: KEY }, ai: { provider: 'openai', fallback: 'gemini' } })
    expect((await ai.makeImage(request)).notice).toBe('OpenAI is not ready, so Google Gemini was used instead.')
  })

  it('does not send photos to a service nobody chose', async () => {
    const command = { label: 'My program', argv: [process.execPath], timeoutSeconds: 5 }
    const only = { env: { GEMINI_API_KEY: KEY }, command }
    expect(setup({ ...only, ai: { provider: 'command' } }).describeReady()).toBe(false)
    expect(setup(only).describeReady()).toBe(false)
    const fetch = fakeFetch(geminiReply({ type: 'text', text: JSON.stringify(described) }))
    const ai = setup({ ...only, fetch, ai: { provider: 'command', fallback: 'gemini' } })
    expect(await ai.describeGarment(picture, DEFAULT_OCCASIONS)).toEqual({ value: described, notice: null })
  })

  it('does not go elsewhere when no fallback is set', async () => {
    const fetch = fakeFetch({ status: 503 }, geminiImage)
    await failure(setup({ fetch, env, ai: { provider: 'openai' } }).makeImage(request))
    expect(fetch).toHaveBeenCalledOnce()
  })
})

describe('image command', () => {
  const script = (code: string, ...args: string[]) => {
    const path = join(dataDir, 'fake.mjs')
    writeFileSync(path, `import { copyFileSync, readdirSync, writeFileSync } from 'node:fs'\nconst args = process.argv.slice(2)\n${code}`)
    return { label: 'My program', argv: [process.execPath, path, ...args], timeoutSeconds: 20 }
  }
  const leftovers = () => readdirSync(join(dataDir, 'work'))

  it('passes the prompt as one argument with full paths, and cleans up', async () => {
    const seen = join(dataDir, 'seen.json')
    const command = script(
      `writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args, refs: readdirSync(args[1]) }))
      copyFileSync(args[1] + '/' + readdirSync(args[1])[0], args[2])`,
      '-p={prompt}', '{refs}', '{output}',
    )
    const ai = setup({ command })
    expect(ai.status().providers[2]).toMatchObject({ id: 'command', label: 'My program', kind: 'command', ready: true, keySource: null, canDescribe: false })
    expect(ai.describeReady()).toBe(false)
    const prompt = 'Wear shirt.png; $(touch hacked) `id` {output}'
    expect(await ai.makeImage({ ...request, prompt })).toEqual({ value: picture, notice: null })

    const { args, refs } = JSON.parse(readFileSync(seen, 'utf8'))
    expect(refs).toEqual(['01-person.png', '02-shirt.png'])
    expect(args[0]).toContain(`-p=Wear ${args[1]}/02-shirt.png; $(touch hacked) \`id\` {output}`)
    expect(args[0]).toContain(`person.png: ${args[1]}/01-person.png`)
    expect(leftovers()).toEqual([])
  })

  it('finds a printed path, but never a reference photo', async () => {
    const result = join(dataDir, 'my result.png')
    writeFileSync(result, picture)
    const command = script(`console.log('Used ' + args[0] + '/01-person.png\\n' + ${JSON.stringify(result)})`, '{refs}')
    expect(await setup({ command }).makeImage(request)).toEqual({ value: picture, notice: null })

    const onlyRefs = script(`console.log(args[0] + '/01-person.png')`, '{refs}')
    expect(await failure(setup({ command: onlyRefs }).makeImage(request))).toMatchObject({ kind: 'bad-response' })
  })

  it('explains a crash, a hang and a missing program without repeating the prompt', async () => {
    const crash = await failure(setup({ command: script(`console.error(args[0]); process.exit(3)`, '{prompt}') }).makeImage(request))
    expect(crash).toMatchObject({ kind: 'bad-response', retryable: true })
    expect(crash.message).not.toContain('portrait')

    const hang = await failure(setup({ command: { ...script(`setInterval(() => {}, 1000)`), timeoutSeconds: 0.3 } }).makeImage(request))
    expect(hang).toMatchObject({ kind: 'busy' })

    const ai = setup({ command: { label: 'Gone', argv: ['/nowhere/program'], timeoutSeconds: 5 } })
    expect(ai.imageReady()).toBe(false)
    expect(leftovers()).toEqual([])
  })

  it('clears what a crash left behind, and nothing else', () => {
    for (const name of ['image-a1B2c3', 'my-images', 'image-keep.me']) mkdirSync(join(dataDir, 'work', name), { recursive: true })
    writeFileSync(join(dataDir, 'work/image-a1B2c3/person.png'), picture)
    setup()
    expect(leftovers().sort()).toEqual(['image-keep.me', 'my-images'])
  })

  it('stops the program when the caller cancels', async () => {
    const stop = new AbortController()
    const work = failure(setup({ command: script(`setInterval(() => {}, 1000)`) }).makeImage({ ...request, signal: stop.signal }))
    setTimeout(() => stop.abort(), 200)
    expect((await work).name).toBe('AbortError')
  })
})
