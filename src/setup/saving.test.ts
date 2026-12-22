import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings } from '../../shared/settings.ts'
import type { SettingsPatch } from '../../shared/settings.ts'
import type { Settings } from '../../shared/types.ts'
import { useVestoStore } from '../store.ts'
import { saveSettings, useSaveStatus } from './saveSettings.ts'
import { useUploads } from './uploads.ts'

const json = (body: unknown, status = 200) => Response.json(body, { status })

beforeEach(() => {
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout })
  useVestoStore.setState({ settings: DEFAULT_SETTINGS, garments: [], loadCatalog: async () => true })
})
afterEach(() => vi.unstubAllGlobals())

describe('saveSettings', () => {
  it('takes back only the change that failed', async () => {
    let server: Settings = DEFAULT_SETTINGS
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const patch = JSON.parse(String(init.body)) as SettingsPatch
      if (patch.sizeChart) return json({ error: 'No' }, 500)
      server = mergeSettings(server, patch)
      return json({ settings: server })
    })
    const first = saveSettings({ sizeChart: 'womens' })
    const second = saveSettings({ ai: { provider: 'gemini' } })
    expect(useVestoStore.getState().settings).toMatchObject({ sizeChart: 'womens', ai: { provider: 'gemini' } })
    expect(await first).toBe(false)
    expect(useSaveStatus.getState()).toMatchObject({ state: 'failed', message: 'Not saved. No' })
    expect(await second).toBe(true)
    expect(useVestoStore.getState().settings).toMatchObject({ sizeChart: 'mens', ai: { provider: 'gemini' } })
  })
})

describe('uploads', () => {
  it('sends one at a time, goes on after a failure, and tries again without adding twice', async () => {
    let busy = 0
    let refuse = true
    const sent: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url === '/api/settings') return json({ settings: { ...DEFAULT_SETTINGS, setupDone: true } })
      expect(++busy).toBe(1)
      await new Promise((r) => setTimeout(r, 5))
      busy--
      const { name } = (init.body as FormData).get('file') as File
      sent.push(name)
      if (name === 'b.jpg' && refuse) return json({ error: 'Too blurry' }, 400)
      return json({ item: { id: name, name, photos: [] }, described: true }, 201)
    })
    const photo = (name: string, type = 'image/jpeg') => new File(['x'], name, { type })
    useUploads.getState().add([photo('a.jpg'), photo('b.jpg'), photo('notes.txt', 'text/plain'), photo('c.jpg')], 'tops')
    const states = () => useUploads.getState().uploads.map((u) => u.status)
    await vi.waitFor(() => expect(states()).toEqual(['added', 'failed', 'failed', 'added']))
    expect(useUploads.getState().uploads[1].message).toBe('Too blurry')
    expect(sent).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])

    refuse = false
    useUploads.getState().retry(useUploads.getState().uploads.map((u) => u.id))
    await vi.waitFor(() => expect(states()).toEqual(['added', 'added', 'failed', 'added']))
    expect(sent).toEqual(['a.jpg', 'b.jpg', 'c.jpg', 'b.jpg'])
    expect(useVestoStore.getState().garments.map((g) => g.id)).toEqual(['a.jpg', 'c.jpg', 'b.jpg'])
    expect(useVestoStore.getState().settings.setupDone).toBe(true)
  })
})
