import { realpathSync, rmSync } from 'node:fs'
import { basename, join, sep } from 'node:path'

/** The file behind a picture's address, such as /media/thumbs/shirt.webp?v=2, without the part that only refreshes browsers. */
export const pictureName = (url: string) => url.replace(/[?#].*$/, '')

/** Folders with pictures that belong to garments and looks. The wearer's own photo is not one of them. */
const PICTURE = /^\/media\/(cutouts|thumbs|originals|renders)\/([^/\\]+)$/

/** Deletes pictures by address. Anything outside the picture folders is left alone, and a failure only leaves a file behind. */
export function deletePictures(dataDir: string, names: Iterable<string>) {
  for (const name of names) {
    const [, folder, file] = PICTURE.exec(name) ?? []
    if (!folder || file !== basename(file) || file === '..' || file === '.') continue
    try {
      const media = realpathSync(join(dataDir, 'media'))
      const dir = realpathSync(join(media, folder))
      // A linked folder can hold more than this wardrobe
      if (dir.startsWith(media + sep)) rmSync(join(dir, file), { force: true })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`Could not delete ${name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
