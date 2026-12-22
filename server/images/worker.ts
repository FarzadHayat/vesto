/**
 * The photo workshop: a child process, so that unpacking photos and running the network never stall the server,
 * running out of memory cannot take the server down, and all of the memory goes back when it is closed.
 */
import { setPriority } from 'node:os'
import { loadCutout } from './cutout.ts'
import { UnreadableImageError } from './errors.ts'
import type { CutoutModel } from './models.ts'
import { loadUpright, openPhoto } from './photo.ts'
import { detailCrop, garmentCutout, personCutout } from './studio.ts'
import type { FindSubject, StudioPhoto } from './studio.ts'

export type Job =
  | { kind: 'check' | 'detail'; input: Buffer }
  | { kind: 'garment' | 'person'; input: Buffer; model: CutoutModel; modelPath: string }

export interface JobResults {
  check: null
  detail: StudioPhoto
  garment: StudioPhoto
  person: Buffer
}

export type Reply = { result: JobResults[keyof JobResults] } | { error: string; unreadable: boolean }

let subject: FindSubject | null = null

async function run(job: Job): Promise<JobResults[keyof JobResults]> {
  const photo = await openPhoto(job.input)
  switch (job.kind) {
    case 'check':
      await loadUpright(photo, 64)
      return null
    case 'detail':
      return detailCrop(photo)
    case 'garment':
      return garmentCutout(photo, (subject ??= await loadCutout(job.modelPath, job.model)))
    case 'person':
      return personCutout(photo, (subject ??= await loadCutout(job.modelPath, job.model)))
  }
}

try {
  // Browsing the wardrobe comes first while a photo is being worked on
  setPriority(10)
} catch {
  // Some containers do not allow it
}

process.on('message', async (job: Job) => {
  let reply: Reply
  try {
    reply = { result: await run(job) }
  } catch (err) {
    reply = { error: err instanceof Error ? err.message : String(err), unreadable: err instanceof UnreadableImageError }
  }
  process.send?.(reply)
})
// Ctrl-C reaches the whole group: leave the server to close this down
process.on('SIGINT', () => {})
process.on('disconnect', () => process.exit(0))
