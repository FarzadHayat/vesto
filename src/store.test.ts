import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { garment } from '../shared/testing.ts'
import { useSetup } from './setup/useSetup.ts'
import { useVestoStore } from './store.ts'

const store = useVestoStore
const trip = { id: 'lake', name: 'Lake', description: null, startDate: null, endDate: null, location: null, gapsNote: null, targets: [], createdAt: '' }
const packed = (garmentId: string, isPacked = false) => ({ garmentId, packed: isPacked, qtyPacked: isPacked ? 1 : 0, notes: null })

beforeEach(() => {
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  store.setState({
    loaded: true, error: null, toast: null, outfits: [],
    garments: [garment({ id: 'a' }), garment({ id: 'b' })],
    collections: [{ ...trip, items: [packed('a'), packed('b')] }],
  })
})
afterEach(() => vi.unstubAllGlobals())

/** Every call waits until it is answered by hand. */
function serve() {
  const calls: Array<{ url: string; answer: (body: unknown, status?: number) => void }> = []
  vi.stubGlobal('fetch', (url: string) => new Promise<Response>((res) => calls.push({ url, answer: (body, status = 200) => res(Response.json(body, { status })) })))
  return calls
}

describe('a save that fails', () => {
  it('takes back only its own change to a garment', async () => {
    const calls = serve()
    const { setTriage, updateGarment } = store.getState()
    const first = setTriage('a', 'keep')
    const rename = updateGarment('a', { name: 'New name' })
    const second = setTriage('b', 'keep')
    calls[2].answer({ item: garment({ id: 'b', triageStatus: 'keep' }), audit: null })
    await second
    store.setState((s) => ({ garments: [...s.garments, garment({ id: 'uploaded' })] }))
    calls[0].answer({}, 500)
    await first
    expect(store.getState().garments.map((g) => [g.id, g.triageStatus, g.name])).toEqual([
      ['a', 'undecided', 'New name'], ['b', 'keep', 'Test item'], ['uploaded', 'undecided', 'Test item'],
    ])
    calls[1].answer({}, 500)
    await rename
    expect(store.getState().garments[0].name).toBe('Test item')
  })

  it('puts a deleted garment and a trip item back where they were', async () => {
    const calls = serve()
    const removing = store.getState().deleteGarment('a')
    const leaving = store.getState().removeFromCollection('lake', 'a')
    const packing = store.getState().togglePackItem('lake', 'b', true)
    expect(store.getState().garments.map((g) => g.id)).toEqual(['b'])
    for (const call of calls) call.answer({}, 500)
    await Promise.all([removing, leaving, packing])
    expect(store.getState().garments.map((g) => g.id)).toEqual(['a', 'b'])
    expect(store.getState().collections[0].items).toEqual([packed('a'), packed('b')])
  })
})

describe('loading', () => {
  it('keeps the wardrobe on screen when a refresh fails', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    expect(await store.getState().loadCatalog()).toBe(false)
    expect(store.getState()).toMatchObject({ error: null, loaded: true, toast: expect.stringContaining('Could not refresh') })
    expect(store.getState().garments).toHaveLength(2)

    store.setState({ loaded: false })
    await store.getState().loadCatalog()
    expect(store.getState().error).toBe('Could not reach Vesto. Check that it is running, then try again.')
  })
})

it('asks for a photo of the wearer before asking for a picture', async () => {
  const calls = serve()
  store.setState({ person: null })
  expect(await store.getState().requestRender([{ garmentId: 'a', slot: 'top', tucked: false }])).toBe(false)
  expect(calls).toHaveLength(0)
  expect(useSetup.getState().settingsSection).toBe('you')
})
