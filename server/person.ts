import { rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const personPath = (dataDir: string) => join(dataDir, 'media/body/front.webp')

/** The wearer's photo. The address changes with the picture, so a browser never shows an old one. */
export function getPerson(dataDir: string): { photoUrl: string } | null {
  const file = statSync(personPath(dataDir), { throwIfNoEntry: false })
  return file ? { photoUrl: `/media/body/front.webp?v=${Math.floor(file.mtimeMs)}` } : null
}

export function removePerson(dataDir: string) {
  rmSync(personPath(dataDir), { force: true })
}
