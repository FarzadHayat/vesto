import { create } from 'zustand'
import type { Category, Garment } from '../../shared/types.ts'
import { useVestoStore } from '../store.ts'
import { finishSetup } from './finishSetup.ts'
import { photoProblem } from './photoFiles.ts'
import { messageOf, sendPhoto } from '../lib/api.ts'
import { askBeforeLeaving } from '../lib/leaving.ts'
import { useSetup } from './useSetup.ts'

export interface Upload {
  id: number
  file: File
  /** An address for the picture while it is only in the browser. */
  preview: string
  category: Category
  status: 'waiting' | 'working' | 'added' | 'failed'
  /** Why it failed, or what to know about a piece that was added. */
  message: string | null
  garmentId: string | null
  described: boolean
}

interface UploadState {
  uploads: Upload[]
  add: (files: File[], category: Category) => void
  retry: (ids: number[]) => void
  remove: (id: number) => void
  /** Forgets the photos that are done or failed. */
  clear: () => void
}

let lastId = 0
let running = false

/** Lives outside the sheet, so closing the sheet does not stop the photos. */
export const useUploads = create<UploadState>((set, get) => ({
  uploads: [],
  add(files, category) {
    const added = files.map((file): Upload => {
      const problem = photoProblem(file)
      return {
        id: ++lastId,
        file,
        preview: URL.createObjectURL(file),
        category,
        status: problem ? 'failed' : 'waiting',
        message: problem,
        garmentId: null,
        described: false,
      }
    })
    set({ uploads: [...get().uploads, ...added] })
    void run()
  },
  retry(ids) {
    set({ uploads: get().uploads.map((u) => (ids.includes(u.id) && canRetry(u) ? { ...u, status: 'waiting', message: null } : u)) })
    void run()
  },
  remove(id) {
    drop((u) => u.id === id && u.status !== 'working')
  },
  clear() {
    drop((u) => u.status === 'added' || u.status === 'failed')
  },
}))

/** A file that is no photo, or too big, will not get better by trying again. */
export const canRetry = (u: Upload) => u.status === 'failed' && !photoProblem(u.file)

export function countUploads(uploads: Upload[]) {
  const count = (status: Upload['status']) => uploads.filter((u) => u.status === status).length
  const left = count('waiting') + count('working')
  return { total: uploads.length, left, added: count('added'), failed: count('failed') }
}

function drop(gone: (u: Upload) => boolean) {
  const { uploads } = useUploads.getState()
  for (const u of uploads.filter(gone)) URL.revokeObjectURL(u.preview)
  useUploads.setState({ uploads: uploads.filter((u) => !gone(u)) })
}

function change(id: number, patch: Partial<Upload>) {
  useUploads.setState((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) }))
}

/** One photo at a time: cutting out takes most of the computer's memory. */
async function run() {
  if (running) return
  running = true
  const done = askBeforeLeaving()
  const round = new Set<number>()
  const next = () => useUploads.getState().uploads.find((u) => u.status === 'waiting')
  for (let upload = next(); upload; upload = next()) {
    round.add(upload.id)
    await send(upload)
  }
  done()
  running = false

  const { added, failed } = countUploads(useUploads.getState().uploads.filter((u) => round.has(u.id)))
  if (round.size > 0 && !useSetup.getState().addOpen) {
    useVestoStore.getState().notify(failed > 0 ? `${added} added, ${failed} did not work` : `${added} added to your wardrobe`)
  }
  if (added > 0) await useVestoStore.getState().loadCatalog()
}

async function send({ id, file, category }: Upload) {
  change(id, { status: 'working' })
  try {
    const { item, described, message } = await sendPhoto<{ item: Garment; described: boolean; message?: string }>(
      'POST', '/api/garments/from-photo', file, { category },
    )
    useVestoStore.setState((s) => ({ garments: [...s.garments.filter((g) => g.id !== item.id), item] }))
    change(id, { status: 'added', garmentId: item.id, described, message: message ?? null })
    void finishSetup()
  } catch (err) {
    change(id, { status: 'failed', message: messageOf(err) })
  }
}
