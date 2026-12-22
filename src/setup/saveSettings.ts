import { create } from 'zustand'
import { DEFAULT_SETTINGS, mergeSettings } from '../../shared/settings.ts'
import type { SettingsPatch } from '../../shared/settings.ts'
import type { Settings } from '../../shared/types.ts'
import { useVestoStore } from '../store.ts'
import { messageOf, api } from '../lib/api.ts'

interface SaveStatus {
  state: 'idle' | 'saving' | 'saved' | 'failed'
  message: string
}

/** What the settings sheet says about the last change. */
export const useSaveStatus = create<SaveStatus>(() => ({ state: 'idle', message: '' }))

let confirmed: Settings = DEFAULT_SETTINGS
let pending: SettingsPatch[] = []
let queue: Promise<unknown> = Promise.resolve()

const show = () => useVestoStore.setState({ settings: pending.reduce(mergeSettings, confirmed) })

/**
 * Shows a change at once and saves it. Saves go out one at a time, so a quick second change cannot arrive first,
 * and a failed one is taken back without losing the others.
 */
export function saveSettings(patch: SettingsPatch): Promise<boolean> {
  if (pending.length === 0) confirmed = useVestoStore.getState().settings
  pending = [...pending, patch]
  show()
  useSaveStatus.setState({ state: 'saving', message: 'Saving' })
  const saved = queue.then(() => send(patch))
  queue = saved
  return saved
}

async function send(patch: SettingsPatch): Promise<boolean> {
  let error: string | null = null
  try {
    confirmed = (await api<{ settings: Settings }>('/api/settings', 'PATCH', patch)).settings
  } catch (err) {
    error = messageOf(err)
  }
  pending = pending.filter((p) => p !== patch)
  show()
  if (error) {
    const message = `Not saved. ${error}`
    useSaveStatus.setState({ state: 'failed', message })
    useVestoStore.getState().notify(message)
    return false
  }
  if (pending.length === 0) useSaveStatus.setState({ state: 'saved', message: 'Saved' })
  // The clear-out advice depends on these two
  if (pending.length === 0 && (patch.occasions || patch.sizeChart)) void reload()
  return true
}

async function reload() {
  await useVestoStore.getState().loadCatalog()
  // A change made in the meantime is not in what came back
  if (pending.length > 0) show()
}
