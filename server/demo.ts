import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { today } from '../shared/dates.ts'
import type { Collection, Garment, Outfit, PhotoRole } from '../shared/types.ts'
import { DEMO_PREFIX, type VestoDb } from './db.ts'
import { personPath, removePerson } from './person.ts'

/** The shape of demo/wardrobe.json. Every file, thumb and render is a file name in demo/media. All ids start with `demo-`. */
export interface DemoFile {
  person: { file: string }
  garments: DemoGarment[]
  outfits: DemoOutfit[]
  trip: DemoTrip
}

export type DemoGarment = Omit<Garment, 'photos' | 'triageStatus' | 'owned' | 'shopUrl' | 'price' | 'createdAt' | 'updatedAt'> & {
  photos: Array<{ file: string; thumb: string; role: PhotoRole }>
}

export type DemoOutfit = Omit<Outfit, 'renderUrl' | 'score' | 'createdAt'> & { render: string }

export type DemoTrip = Omit<Collection, 'createdAt'>

/** Remembers that the demo is loaded, and which person photo it brought, if any. */
interface DemoMark {
  person: string | null
}

const MARK = 'demo'

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

/** Fills an empty wardrobe. The caller checks that it is empty. */
export function loadDemo(db: VestoDb, demoDir: string) {
  const demo = JSON.parse(readFileSync(join(demoDir, 'wardrobe.json'), 'utf8')) as DemoFile
  const source = (file: string) => join(demoDir, 'media', basename(file))
  const add = (file: string, folder: string) => {
    const dir = join(db.dataDir, 'media', folder)
    const name = `${DEMO_PREFIX}${basename(file)}`
    mkdirSync(dir, { recursive: true })
    copyFileSync(source(file), join(dir, name))
    return `/media/${folder}/${name}`
  }

  db.transaction(() => {
    for (const { photos, ...garment } of demo.garments) {
      const { id } = db.insertGarment(garment.id, garment)
      photos.forEach(({ file, thumb, role }, sortOrder) => {
        const url = add(file, 'cutouts')
        db.addPhoto({ id: `${id}:${sortOrder}`, garmentId: id, file: basename(file), role, url, thumbUrl: add(thumb, 'thumbs'), originalUrl: url, width: 900, height: 1200, sortOrder })
      })
    }
    for (const { render, ...outfit } of demo.outfits) db.saveOutfit({ ...outfit, renderUrl: add(render, 'renders') })
    db.insertCollection(demo.trip.id, { ...demo.trip, ...upcoming(demo.trip) })
    db.setCollectionItems(demo.trip.id, demo.trip.items)

    const mark: DemoMark = { person: null }
    const person = personPath(db.dataDir)
    if (!existsSync(person)) {
      mkdirSync(join(db.dataDir, 'media/body'), { recursive: true })
      copyFileSync(source(demo.person.file), person)
      mark.person = sha256(person)
    }
    db.writeSetting(MARK, mark)
  })
}

/** Moves the trip ahead by whole weeks once its dates have passed, so the demo never looks out of date. */
function upcoming({ startDate, endDate }: Pick<DemoTrip, 'startDate' | 'endDate'>) {
  if (!startDate || !endDate) return { startDate, endDate }
  const weekMs = 7 * 86_400_000
  const late = Date.parse(today()) - Date.parse(startDate)
  const shift = late < 0 ? 0 : (Math.floor(late / weekMs) + 1) * weekMs
  const move = (day: string) => new Date(Date.parse(day) + shift).toISOString().slice(0, 10)
  return { startDate: move(startDate), endDate: move(endDate) }
}

/** Takes the demo out again and keeps everything the wearer added. False when no demo is loaded. */
export function unloadDemo(db: VestoDb): boolean {
  const mark = db.readSetting(MARK) as DemoMark | null
  if (!mark) return false

  db.transaction(() => {
    const madeOfDemo = db.listOutfits().filter((o) => o.items.length > 0 && o.items.every((i) => i.garmentId.startsWith(DEMO_PREFIX)))
    const demoOutfits = db.listOutfits().filter((o) => o.id.startsWith(DEMO_PREFIX))
    for (const outfit of new Set([...madeOfDemo, ...demoOutfits].map((o) => o.id))) db.deleteOutfit(outfit)
    for (const g of db.listGarments()) if (g.id.startsWith(DEMO_PREFIX)) db.deleteGarment(g.id)
    for (const trip of db.listCollections()) if (trip.id.startsWith(DEMO_PREFIX)) db.deleteCollection(trip.id)
    db.deleteSetting(MARK)
  })

  const person = personPath(db.dataDir)
  if (mark.person && existsSync(person) && sha256(person) === mark.person) removePerson(db.dataDir)
  return true
}
