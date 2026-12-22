#!/usr/bin/env node
/** Minimal stdio MCP server for Vesto wardrobe access from coding & travel agents.
 *  Zero extra dependencies: pure JSON-RPC 2.0 over stdin/stdout. */
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { occasionRule } from '../shared/settings.ts'
import { recommendOutfits } from '../shared/stylist.ts'
import { nextTrip, parseTripItems } from '../shared/trips.ts'
import { today } from '../shared/dates.ts'
import { WEATHERS } from '../shared/types.ts'
import { VestoDb } from './db.ts'

process.umask(0o077)
const dataDir = resolve(process.env.VESTO_DATA || join(homedir(), '.local/share/vesto'))
const db = new VestoDb(dataDir)

/** Read on every request, because the wearer can change the occasions at any time. */
const listTools = () => {
  const occasion = { type: 'string', description: `One of: ${db.getSettings().occasions.map((o) => o.id).join(', ')}` }
  return [
    {
      name: 'vesto_list_items',
      description: 'List or search the garments in the wardrobe. With shopping: the ones being considered but not bought yet.',
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          occasion,
          q: { type: 'string' },
          shopping: { type: 'boolean' },
        },
      },
    },
    {
      name: 'vesto_recommend_outfits',
      description: 'Recommend scored outfits for an occasion and weather, optionally only from the clothes in a trip. Without an occasion: the first one. Weather defaults to what is usual for the occasion.',
      inputSchema: {
        type: 'object',
        properties: {
          occasion,
          weather: { type: 'string', enum: WEATHERS },
          collectionId: { type: 'string' },
          anchorItemId: { type: 'string' },
          limit: { type: 'number' },
        },
      },
    },
    {
      name: 'vesto_get_collection',
      description: 'Get a trip, its packing list and what is packed. Without an id: the trip under way or coming up next.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
    },
    {
      name: 'vesto_set_collection_items',
      description: 'Add, update, or replace items in the packing list of a trip.',
      inputSchema: {
        type: 'object',
        properties: {
          collectionId: { type: 'string' },
          mode: { type: 'string', enum: ['merge', 'replace'] },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                garmentId: { type: 'string' },
                packed: { type: 'boolean' },
                qtyPacked: { type: 'number' },
                notes: { type: 'string' },
              },
              required: ['garmentId'],
            },
          },
        },
        required: ['collectionId', 'items'],
      },
    },
    {
      name: 'vesto_audit',
      description: 'Get lean-wardrobe declutter audit (worn items, duplicates, orphans, wrong sizes).',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'vesto_get_measurements',
      description: 'Get body measurements (cm, kg) for sizing and shopping advice.',
      inputSchema: { type: 'object', properties: {} },
    },
  ]
}

function findTrip(id: string) {
  const trip = db.getCollection(id)
  if (!trip) throw new Error(`There is no trip with the id ${id}`)
  return trip
}

function reply(id: unknown, result: unknown) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}

function replyErr(id: unknown, code: number, message: string) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
}

const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  if (!line.trim()) return
  let msg: { id?: unknown; method: string; params?: Record<string, unknown> }
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  if (msg.method === 'initialize') {
    reply(msg.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'vesto', version: '0.1.0' },
    })
  } else if (msg.method === 'ping') {
    reply(msg.id, {})
  } else if (msg.method === 'tools/list') {
    reply(msg.id, { tools: listTools() })
  } else if (msg.method === 'tools/call') {
    const name = String(msg.params?.name ?? '')
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
    try {
      let data: unknown
      if (name === 'vesto_list_items') {
        let items = db.listGarments().filter((g) => g.owned !== (args.shopping === true))
        if (args.category) items = items.filter((g) => g.category === args.category)
        if (args.occasion) items = items.filter((g) => g.occasions.includes(String(args.occasion)))
        if (args.q) {
          const q = String(args.q).toLowerCase()
          items = items.filter((g) => `${g.name} ${g.brand ?? ''} ${g.colorName} ${g.subcategory}`.toLowerCase().includes(q))
        }
        data = items.map((g) => ({
          id: g.id, name: g.name, category: g.category, size: g.size,
          color: g.colorName, condition: g.condition, quantity: g.quantity,
          occasions: g.occasions, triageStatus: g.triageStatus,
        }))
      } else if (name === 'vesto_recommend_outfits') {
        const { occasions } = db.getSettings()
        const occasion = args.occasion ? String(args.occasion) : occasions[0].id
        const colId = args.collectionId ? String(args.collectionId) : undefined
        const allowed = colId ? new Set(findTrip(colId).items.map((i) => i.garmentId)) : null
        data = recommendOutfits(db.listGarments(), {
          occasion,
          weather: WEATHERS.find((w) => w === args.weather) ?? occasionRule(occasion, occasions).weather,
          collectionId: colId,
          anchorItemId: args.anchorItemId ? String(args.anchorItemId) : undefined,
          limit: typeof args.limit === 'number' ? args.limit : 6,
        }, allowed, occasions)
      } else if (name === 'vesto_get_collection') {
        data = args.id ? findTrip(String(args.id)) : (nextTrip(db.listCollections(), today()) ?? 'There is no trip under way or coming up.')
      } else if (name === 'vesto_set_collection_items') {
        data = db.setCollectionItems(
          findTrip(String(args.collectionId)).id,
          parseTripItems(args.items),
          args.mode === 'replace' ? 'replace' : 'merge',
        )
      } else if (name === 'vesto_audit') {
        data = db.getAudit()
      } else if (name === 'vesto_get_measurements') {
        data = db.getMeasurements()
      } else {
        replyErr(msg.id, -32601, `Unknown tool: ${name}`)
        return
      }
      reply(msg.id, { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })
    } catch (e) {
      // A tool that fails says so in its result, which is what an agent gets to read
      reply(msg.id, { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] })
    }
  } else if (msg.id !== undefined) {
    replyErr(msg.id, -32601, `Method not found: ${msg.method}`)
  }
})
