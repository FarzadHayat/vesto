import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { VestoDb } from './db.ts'

interface Reply {
  result?: { isError?: boolean; content?: Array<{ text: string }> }
  error?: { code: number }
}

let dataDir: string
let db: VestoDb
let server: ReturnType<typeof spawn>
const waiting = new Map<number, (reply: Reply) => void>()
let lastId = 0

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'vesto-mcp-'))
  db = new VestoDb(dataDir)
  db.createGarment({ name: 'Tee', category: 'tops' })
  db.createGarment({ name: 'Jeans', category: 'bottoms' })
  db.createCollection({ name: 'Lake' })
  db.setCollectionItems('lake', [{ garmentId: 'tee', packed: true, notes: 'blue one' }])
  server = spawn(process.execPath, [join(import.meta.dirname, 'mcp.ts')], { env: { PATH: process.env.PATH, HOME: dataDir, VESTO_DATA: dataDir }, stdio: ['pipe', 'pipe', 'ignore'] })
  createInterface({ input: server.stdout! }).on('line', (line) => {
    const reply = JSON.parse(line) as Reply & { id: number }
    waiting.get(reply.id)?.(reply)
  })
})
afterAll(() => {
  server.kill()
  db.close()
  rmSync(dataDir, { recursive: true, force: true })
})

function ask(method: string, params?: object) {
  const id = ++lastId
  return new Promise<Reply>((resolve) => {
    waiting.set(id, resolve)
    server.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
}
const call = async (name: string, args: object = {}) => {
  const { result } = await ask('tools/call', { name, arguments: args })
  return { failed: result?.isError === true, text: result?.content?.[0].text ?? '' }
}

describe('the MCP server', () => {
  it('answers a ping, and says no to what it does not know', async () => {
    expect((await ask('ping')).result).toEqual({})
    expect((await ask('nonsense')).error?.code).toBe(-32601)
  })

  it('suggests for the first occasion when none is given', async () => {
    const { text } = await call('vesto_recommend_outfits')
    expect(JSON.parse(text)).toMatchObject([{ occasion: 'casual' }])
  })

  it('says when a trip does not exist', async () => {
    for (const [name, args] of [['vesto_get_collection', { id: 'mars' }], ['vesto_recommend_outfits', { collectionId: 'mars' }], ['vesto_set_collection_items', { collectionId: 'mars', items: [] }]] as const) {
      expect(await call(name, args)).toEqual({ failed: true, text: 'There is no trip with the id mars' })
    }
  })

  it('keeps the packing list when the new one is not valid', async () => {
    expect((await call('vesto_set_collection_items', { collectionId: 'lake', mode: 'replace', items: [null] })).failed).toBe(true)
    await call('vesto_set_collection_items', { collectionId: 'lake', items: [{ garmentId: 'tee', qtyPacked: 2 }] })
    expect(db.getCollection('lake')?.items).toEqual([{ garmentId: 'tee', packed: true, qtyPacked: 2, notes: 'blue one' }])
  })
})
