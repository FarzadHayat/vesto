import { create } from 'zustand'
import { useVestoStore } from '../store.ts'
import { photoProblem } from './photoFiles.ts'
import { messageOf, request, sendPhoto } from '../lib/api.ts'
import { askBeforeLeaving } from '../lib/leaving.ts'

type Person = { photoUrl: string } | null

interface PersonPhotoState {
  busy: boolean
  error: string | null
  save: (file: File) => Promise<boolean>
  remove: () => Promise<boolean>
}

/** Lives outside the views, so moving on to the next step does not lose a photo that is still being cut out. */
export const usePersonPhoto = create<PersonPhotoState>((set, get) => {
  const change = async (send: () => Promise<{ person: Person }>) => {
    if (get().busy) return false
    set({ busy: true, error: null })
    const done = askBeforeLeaving()
    try {
      const { person } = await send()
      useVestoStore.setState({ person })
      set({ busy: false })
      return true
    } catch (err) {
      set({ busy: false, error: messageOf(err) })
      return false
    } finally {
      done()
    }
  }
  return {
    busy: false,
    error: null,
    async save(file) {
      const problem = photoProblem(file)
      if (!problem) return change(() => sendPhoto('PUT', '/api/person/photo', file))
      set({ error: problem })
      return false
    },
    remove: () => change(() => request('/api/person/photo', { method: 'DELETE' })),
  }
})
