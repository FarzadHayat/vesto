import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { RequestListener, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createModelStore, CutoutModelError, defaultCutoutModel, modelsDir, requireModel } from './models.ts'

const weights = randomBytes(400_000)
const sha256 = createHash('sha256').update(weights).digest('hex')

let dir: string
let server: Server
let requests: Array<string | undefined>
let handler: RequestListener

const serve: RequestListener = (req, res) => {
  const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
  res.writeHead(from ? 206 : 200, { 'content-length': weights.length - from }).end(weights.subarray(from))
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'vesto-models-'))
  requests = []
  handler = serve
  server = createServer((req, res) => {
    requests.push(req.headers.range)
    handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
})
afterEach(() => {
  server.closeAllConnections()
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

const store = (extra = {}) => {
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/model.onnx`
  return createModelStore({ dir, name: 'tiny', model: { url, bytes: weights.length, sha256 }, ...extra })
}
const target = () => join(dir, 'tiny.onnx')

it('downloads once for calls made together and then stays ready', async () => {
  const models = store()
  expect(models.status()).toEqual({ ready: false, downloading: false, percent: null, sizeMb: 0 })
  const calls = [models.ensure(), models.ensure()]
  expect(models.status()).toMatchObject({ ready: false, downloading: true, percent: 0 })
  expect(await Promise.all(calls)).toEqual([target(), target()])
  expect(readFileSync(target()).equals(weights)).toBe(true)
  expect(models.status()).toMatchObject({ ready: true, downloading: false, percent: null })
  await models.ensure()
  expect(requests).toHaveLength(1)
})

it('continues after the connection drops', async () => {
  handler = (req, res) => {
    if (req.headers.range) return serve(req, res)
    res.writeHead(200, { 'content-length': weights.length })
    res.write(weights.subarray(0, 150_000), () => setTimeout(() => res.destroy(), 50))
  }
  await store().ensure()
  expect(requests).toHaveLength(2)
  expect(requests[1]).toMatch(/^bytes=[1-9]\d*-$/)
  expect(readFileSync(target()).equals(weights)).toBe(true)
})

it('starts over when the server cannot continue a download', async () => {
  writeFileSync(`${target()}.part`, randomBytes(1000))
  handler = (_req, res) => void res.writeHead(200, { 'content-length': weights.length }).end(weights)
  await store().ensure()
  expect(readFileSync(target()).equals(weights)).toBe(true)
})

it('throws away a damaged leftover and fetches a clean copy', async () => {
  writeFileSync(`${target()}.part`, randomBytes(1000))
  await store().ensure()
  expect(requests).toEqual(['bytes=1000-', undefined])
  expect(readFileSync(target()).equals(weights)).toBe(true)
})

it('never installs a file with the wrong checksum', async () => {
  handler = (_req, res) => void res.writeHead(200).end(randomBytes(weights.length))
  await expect(store().ensure()).rejects.toThrow(CutoutModelError)
  expect(existsSync(target())).toBe(false)
  expect(existsSync(`${target()}.part`)).toBe(false)
})

it('gives up on a silent connection and can be asked again', async () => {
  handler = () => {}
  const models = store({ stallMs: 30 })
  await expect(models.ensure()).rejects.toThrow(/Check the internet connection/)
  expect(models.status()).toMatchObject({ ready: false, downloading: false })
  handler = serve
  await expect(models.ensure()).resolves.toBe(target())
})

it('stops a download when closed', async () => {
  handler = () => {}
  const models = store()
  const call = models.ensure()
  models.close()
  await expect(call).rejects.toThrow(/shutting down/)
})

it('uses a model from a folder that rembg filled', async () => {
  mkdirSync(join(dir, 'tiny'))
  writeFileSync(join(dir, 'tiny/tiny.onnx'), weights)
  const models = store()
  expect(models.status().ready).toBe(true)
  expect(await models.ensure()).toBe(join(dir, 'tiny/tiny.onnx'))
  expect(requests).toHaveLength(0)
})

it('finds the models folder', () => {
  expect(modelsDir('/data', {})).toBe('/data/models')
  expect(modelsDir('/data', { VESTO_MODELS: '/shared' })).toBe('/shared')
})

it('names the choices when a model is unknown', () => {
  expect(() => requireModel('constructor')).toThrow(/Choose one of: .*u2net/)
})

it('picks a default that fits the memory of the computer', () => {
  expect(defaultCutoutModel(16e9)).toBe('birefnet-general-lite')
  expect(defaultCutoutModel(8e9)).toBe('u2net')
})
