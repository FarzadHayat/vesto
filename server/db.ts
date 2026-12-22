import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runAudit } from '../shared/audit.ts'
import { lookKey } from '../shared/looks.ts'
import { DEFAULT_SETTINGS, mergeSettings, occasionsInUse, type SettingsPatch } from '../shared/settings.ts'
import { EMPTY_MEASUREMENTS } from '../shared/sizing.ts'
import { checkTripDates, type TripItemPatch, type TripPatch } from '../shared/trips.ts'
import type {
  AuditReport,
  BodyMeasurements,
  CatalogResponse,
  Category,
  Collection,
  CollectionItem,
  CollectionTarget,
  Condition,
  Fit,
  Garment,
  GarmentPhoto,
  Occasion,
  Outfit,
  OutfitItemRef,
  Pattern,
  PhotoRole,
  Settings,
  TriageStatus,
  Weather,
  Weight,
} from '../shared/types.ts'
import { deletePictures, pictureName } from './media.ts'

/** Pieces, looks and trips of the demo wardrobe have ids that start like this, and nothing else may. */
export const DEMO_PREFIX = 'demo-'

function slugify(text: string, fallback: string): string {
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return slug.replace(/^(demo-)+/, '') || fallback
}

export class VestoDb {
  readonly db: DatabaseSync
  readonly dataDir: string
  private inTransaction = false
  /** Pictures whose row is going away. Their files go once that is certain. */
  private discarded: string[] = []
  private auditCache: { version: string; report: AuditReport } | null = null
  private changes = 0

  constructor(dataDir: string) {
    this.dataDir = resolve(dataDir)
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(this.dataDir, 'vesto.sqlite'))
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec('PRAGMA foreign_keys = ON;')
    this.migrate()
    this.adoptOccasions()
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS garments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        subcategory TEXT NOT NULL,
        brand TEXT,
        size TEXT,
        fabric TEXT,
        color_name TEXT NOT NULL,
        color_hex TEXT NOT NULL,
        secondary_color_hex TEXT,
        pattern TEXT NOT NULL DEFAULT 'solid',
        fit TEXT NOT NULL DEFAULT 'regular',
        weight TEXT NOT NULL DEFAULT 'medium',
        breathability INTEGER NOT NULL DEFAULT 3,
        formality INTEGER NOT NULL DEFAULT 2,
        occasions_json TEXT NOT NULL,
        condition TEXT NOT NULL DEFAULT 'good',
        condition_note TEXT,
        triage_status TEXT NOT NULL DEFAULT 'undecided',
        quantity INTEGER NOT NULL DEFAULT 1,
        dimensions_cm TEXT,
        notes TEXT,
        favorite INTEGER NOT NULL DEFAULT 0,
        wear_count INTEGER NOT NULL DEFAULT 0,
        owned INTEGER NOT NULL DEFAULT 1,
        shop_url TEXT,
        price TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS garment_photos (
        id TEXT PRIMARY KEY,
        garment_id TEXT NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
        file TEXT NOT NULL,
        role TEXT NOT NULL,
        url TEXT NOT NULL,
        thumb_url TEXT NOT NULL,
        original_url TEXT NOT NULL,
        width INTEGER NOT NULL DEFAULT 900,
        height INTEGER NOT NULL DEFAULT 1200,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS outfits (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        occasion TEXT NOT NULL,
        weather TEXT NOT NULL,
        notes TEXT,
        render_url TEXT,
        score INTEGER,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS outfit_items (
        outfit_id TEXT NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
        garment_id TEXT NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
        slot TEXT NOT NULL,
        tucked INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (outfit_id, garment_id, slot)
      );

      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        start_date TEXT,
        end_date TEXT,
        location TEXT,
        gaps_note TEXT,
        targets_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collection_items (
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        garment_id TEXT NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
        packed INTEGER NOT NULL DEFAULT 0,
        qty_packed INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        PRIMARY KEY (collection_id, garment_id)
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `)
    // Columns that came later, for a database from before them
    const columns = new Set(this.db.prepare('PRAGMA table_info(garments)').all().map((c) => c.name))
    for (const [name, type] of [['owned', 'INTEGER NOT NULL DEFAULT 1'], ['shop_url', 'TEXT'], ['price', 'TEXT']]) {
      if (!columns.has(name)) this.db.exec(`ALTER TABLE garments ADD COLUMN ${name} ${type}`)
    }
  }

  /** A wardrobe from before there were settings keeps the occasions its clothes are tagged with. */
  private adoptOccasions() {
    if (this.readSetting('profile')) return
    const tagged = this.db.prepare('SELECT occasions_json FROM garments').all().flatMap((r) => JSON.parse(String(r.occasions_json)) as string[])
    const worn = this.db.prepare('SELECT occasion FROM outfits').all().map((r) => String(r.occasion))
    const occasions = occasionsInUse([...tagged, ...worn])
    if (occasions) this.updateSettings({ occasions, setupDone: true })
  }

  /** Runs everything or nothing. Inside another transaction it becomes part of that one. */
  transaction<T>(work: () => T): T {
    if (this.inTransaction) return work()
    this.db.exec('BEGIN IMMEDIATE')
    this.inTransaction = true
    let result: T
    try {
      result = work()
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      this.discarded = []
      throw err
    } finally {
      this.inTransaction = false
    }
    this.sweep()
    return result
  }

  /** Deletes the discarded pictures that nothing else shows. The rows are gone by now, so no row can point at a missing file. */
  private sweep() {
    const candidates = new Set(this.discarded.map(pictureName))
    this.discarded = []
    if (candidates.size === 0) return
    const used = this.db.prepare(`
      SELECT url FROM garment_photos UNION SELECT thumb_url FROM garment_photos UNION SELECT original_url FROM garment_photos
      UNION SELECT render_url FROM outfits WHERE render_url IS NOT NULL
    `).all()
    for (const { url } of used) candidates.delete(pictureName(String(url)))
    deletePictures(this.dataDir, candidates)
  }

  private discardPhotos(where: 'garment_id' | 'id', value: string) {
    const rows = this.db.prepare(`SELECT url, thumb_url, original_url FROM garment_photos WHERE ${where} = ?`).all(value)
    this.discarded.push(...rows.flatMap((r) => [String(r.url), String(r.thumb_url), String(r.original_url)]))
  }

  private uniqueId(table: 'garments' | 'collections', base: string): string {
    const taken = this.db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`)
    let id = base
    for (let n = 2; taken.get(id); n++) id = `${base}-${n}`
    return id
  }

  isEmpty(): boolean {
    return !this.db.prepare('SELECT 1 FROM garments UNION ALL SELECT 1 FROM outfits UNION ALL SELECT 1 FROM collections LIMIT 1').get()
  }

  readSetting(key: string): unknown {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key)
    return row ? JSON.parse(String(row.value_json)) : null
  }

  writeSetting(key: string, value: unknown) {
    this.changes++
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(key, JSON.stringify(value))
  }

  deleteSetting(key: string) {
    this.changes++
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  }

  getSettings(): Settings {
    const saved = this.readSetting('profile') as SettingsPatch | null
    if (saved) return mergeSettings(DEFAULT_SETTINGS, saved)
    // A wardrobe from before there were settings has nothing left to set up
    const hasGarments = Boolean(this.db.prepare('SELECT 1 FROM garments LIMIT 1').get())
    return { ...DEFAULT_SETTINGS, setupDone: hasGarments }
  }

  updateSettings(patch: SettingsPatch): Settings {
    const next = mergeSettings(this.getSettings(), patch)
    this.writeSetting('profile', next)
    return next
  }

  private mapGarment(row: Record<string, unknown>, photos: GarmentPhoto[]): Garment {
    return {
      id: String(row.id),
      name: String(row.name),
      category: row.category as Category,
      subcategory: String(row.subcategory),
      brand: row.brand == null ? null : String(row.brand),
      size: row.size == null ? null : String(row.size),
      fabric: row.fabric == null ? null : String(row.fabric),
      colorName: String(row.color_name),
      colorHex: String(row.color_hex),
      secondaryColorHex: row.secondary_color_hex == null ? null : String(row.secondary_color_hex),
      pattern: row.pattern as Pattern,
      fit: row.fit as Fit,
      weight: row.weight as Weight,
      breathability: Number(row.breathability),
      formality: Number(row.formality),
      occasions: JSON.parse(String(row.occasions_json)) as Occasion[],
      condition: row.condition as Condition,
      conditionNote: row.condition_note == null ? null : String(row.condition_note),
      triageStatus: row.triage_status as TriageStatus,
      quantity: Number(row.quantity),
      dimensionsCm: row.dimensions_cm == null ? null : String(row.dimensions_cm),
      notes: row.notes == null ? null : String(row.notes),
      favorite: Number(row.favorite) === 1,
      wearCount: Number(row.wear_count),
      owned: Number(row.owned) === 1,
      shopUrl: row.shop_url == null ? null : String(row.shop_url),
      price: row.price == null ? null : String(row.price),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      photos,
    }
  }

  getMeasurements(): BodyMeasurements | null {
    const saved = this.readSetting('measurements') as Partial<BodyMeasurements> | null
    return saved && { ...EMPTY_MEASUREMENTS, ...saved }
  }

  updateMeasurements(patch: Partial<BodyMeasurements>): BodyMeasurements {
    const next = { ...EMPTY_MEASUREMENTS, ...this.getMeasurements(), ...patch }
    this.writeSetting('measurements', next)
    return next
  }

  /** Working this out takes a while in a large wardrobe, so it is kept until something it depends on changes. */
  getAudit(garments?: Garment[]): AuditReport {
    // The second number moves when another program, such as the MCP server, writes to the same file
    const version = `${this.changes}:${this.db.prepare('PRAGMA data_version').get()?.data_version}`
    if (this.auditCache?.version !== version) {
      this.auditCache = { version, report: runAudit(garments ?? this.listGarments(), this.getMeasurements(), this.getSettings()) }
    }
    return this.auditCache.report
  }

  /** Has a photo with this file name been added before. */
  hasPhotoFile(file: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM garment_photos WHERE file = ? LIMIT 1').get(file))
  }

  listGarments(): Garment[] {
    const gRows = this.db.prepare('SELECT * FROM garments ORDER BY category, name').all() as Record<string, unknown>[]
    const pRows = this.db.prepare('SELECT * FROM garment_photos ORDER BY sort_order, id').all() as Record<string, unknown>[]
    const byGid = new Map<string, GarmentPhoto[]>()
    for (const r of pRows) {
      const gid = String(r.garment_id)
      const list = byGid.get(gid) ?? []
      list.push({
        id: String(r.id),
        garmentId: gid,
        file: String(r.file),
        role: r.role as PhotoRole,
        url: String(r.url),
        thumbUrl: String(r.thumb_url),
        originalUrl: String(r.original_url),
        width: Number(r.width),
        height: Number(r.height),
        sortOrder: Number(r.sort_order),
      })
      byGid.set(gid, list)
    }
    return gRows.map((r) => this.mapGarment(r, byGid.get(String(r.id)) ?? []))
  }

  getGarment(id: string): Garment | null {
    const r = this.db.prepare('SELECT * FROM garments WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!r) return null
    const pRows = this.db.prepare('SELECT * FROM garment_photos WHERE garment_id = ? ORDER BY sort_order, id').all(id) as Record<string, unknown>[]
    const photos: GarmentPhoto[] = pRows.map((p) => ({
      id: String(p.id),
      garmentId: String(p.garment_id),
      file: String(p.file),
      role: p.role as PhotoRole,
      url: String(p.url),
      thumbUrl: String(p.thumb_url),
      originalUrl: String(p.original_url),
      width: Number(p.width),
      height: Number(p.height),
      sortOrder: Number(p.sort_order),
    }))
    return this.mapGarment(r, photos)
  }

  createGarment(input: Partial<Garment> & { name: string; category: Category }): Garment {
    return this.insertGarment(this.uniqueId('garments', slugify(input.id || input.name, 'item')), input)
  }

  insertGarment(id: string, input: Partial<Garment> & { name: string; category: Category }): Garment {
    const now = new Date().toISOString()
    this.changes++
    this.db.prepare(`
      INSERT INTO garments (
        id, name, category, subcategory, brand, size, fabric,
        color_name, color_hex, secondary_color_hex, pattern, fit, weight,
        breathability, formality, occasions_json, condition, condition_note,
        triage_status, quantity, dimensions_cm, notes, favorite, wear_count,
        owned, shop_url, price, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.name.trim(),
      input.category,
      input.subcategory ?? input.category,
      input.brand ?? null,
      input.size ?? null,
      input.fabric ?? null,
      input.colorName ?? 'Neutral',
      input.colorHex ?? '#6B7280',
      input.secondaryColorHex ?? null,
      input.pattern ?? 'solid',
      input.fit ?? 'regular',
      input.weight ?? 'light',
      input.breathability ?? 4,
      input.formality ?? 2,
      JSON.stringify(input.occasions?.length ? input.occasions : [this.getSettings().occasions[0].id]),
      input.condition ?? 'good',
      input.conditionNote ?? null,
      input.triageStatus ?? 'undecided',
      Math.max(1, input.quantity ?? 1),
      input.dimensionsCm ?? null,
      input.notes ?? null,
      input.favorite ? 1 : 0,
      input.wearCount ?? 0,
      input.owned === false ? 0 : 1,
      input.shopUrl ?? null,
      input.price ?? null,
      now,
      now,
    )
    return this.getGarment(id)!
  }

  updateGarment(id: string, patch: Partial<Garment>): Garment | null {
    const existing = this.getGarment(id)
    if (!existing) return null
    const now = new Date().toISOString()
    const merged: Garment = {
      ...existing,
      ...patch,
      id: existing.id,
      quantity: Math.max(1, patch.quantity ?? existing.quantity),
      breathability: Math.max(1, Math.min(5, patch.breathability ?? existing.breathability)),
      formality: Math.max(1, Math.min(5, patch.formality ?? existing.formality)),
      updatedAt: now,
    }
    this.changes++
    this.db.prepare(`
      UPDATE garments SET
        name = ?, category = ?, subcategory = ?, brand = ?, size = ?, fabric = ?,
        color_name = ?, color_hex = ?, secondary_color_hex = ?, pattern = ?, fit = ?, weight = ?,
        breathability = ?, formality = ?, occasions_json = ?, condition = ?, condition_note = ?,
        triage_status = ?, quantity = ?, dimensions_cm = ?, notes = ?, favorite = ?, wear_count = ?,
        owned = ?, shop_url = ?, price = ?, updated_at = ?
      WHERE id = ?
    `).run(
      merged.name, merged.category, merged.subcategory, merged.brand, merged.size, merged.fabric,
      merged.colorName, merged.colorHex, merged.secondaryColorHex, merged.pattern, merged.fit, merged.weight,
      merged.breathability, merged.formality, JSON.stringify(merged.occasions), merged.condition, merged.conditionNote,
      merged.triageStatus, merged.quantity, merged.dimensionsCm, merged.notes, merged.favorite ? 1 : 0, merged.wearCount,
      merged.owned ? 1 : 0, merged.shopUrl, merged.price, now, id,
    )
    return this.getGarment(id)
  }

  deleteGarment(id: string): boolean {
    return this.transaction(() => {
      this.changes++
      // Something not bought takes its photos of the wearer along. Without it they would pass for the rest of the look
      if (this.getGarment(id)?.owned === false) {
        for (const o of this.listOutfits()) if (o.items.some((i) => i.garmentId === id)) this.deleteOutfit(o.id)
      }
      this.discardPhotos('garment_id', id)
      return Number(this.db.prepare('DELETE FROM garments WHERE id = ?').run(id).changes) > 0
    })
  }

  addPhoto(photo: GarmentPhoto): GarmentPhoto {
    this.db.prepare(`
      INSERT INTO garment_photos (id, garment_id, file, role, url, thumb_url, original_url, width, height, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      photo.id, photo.garmentId, photo.file, photo.role,
      photo.url, photo.thumbUrl, photo.originalUrl, photo.width, photo.height, photo.sortOrder,
    )
    this.db.prepare('UPDATE garments SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), photo.garmentId)
    return photo
  }

  deletePhoto(garmentId: string, photoId: string): boolean {
    return this.transaction(() => {
      this.discardPhotos('id', photoId)
      return Number(this.db.prepare('DELETE FROM garment_photos WHERE id = ? AND garment_id = ?').run(photoId, garmentId).changes) > 0
    })
  }

  listOutfits(): Outfit[] {
    const oRows = this.db.prepare('SELECT * FROM outfits ORDER BY created_at DESC, name').all() as Record<string, unknown>[]
    const iRows = this.db.prepare('SELECT * FROM outfit_items').all() as Record<string, unknown>[]
    const byOid = new Map<string, OutfitItemRef[]>()
    for (const r of iRows) {
      const oid = String(r.outfit_id)
      const list = byOid.get(oid) ?? []
      list.push({
        garmentId: String(r.garment_id),
        slot: r.slot as OutfitItemRef['slot'],
        tucked: Number(r.tucked) === 1,
      })
      byOid.set(oid, list)
    }
    return oRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      occasion: r.occasion as Occasion,
      weather: r.weather as Weather,
      notes: r.notes == null ? null : String(r.notes),
      renderUrl: r.render_url == null ? null : String(r.render_url),
      score: r.score == null ? null : Number(r.score),
      createdAt: String(r.created_at),
      items: byOid.get(String(r.id)) ?? [],
    }))
  }

  getOutfit(id: string): Outfit | null {
    return this.listOutfits().find((o) => o.id === id) ?? null
  }

  /** Without a new picture a look keeps the one it has, unless its clothes change: the picture then shows something else. */
  saveOutfit(input: {
    id?: string
    name: string
    occasion: Occasion
    weather: Weather
    notes?: string | null
    renderUrl?: string | null
    score?: number | null
    items: OutfitItemRef[]
  }): Outfit {
    const now = new Date().toISOString()
    const id = input.id || `outfit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    return this.transaction(() => {
      const before = this.getOutfit(id)
      const sameClothes = before !== null && lookKey(before.items) === lookKey(input.items)
      const renderUrl = input.renderUrl ?? (sameClothes ? before.renderUrl : null)
      if (before?.renderUrl) this.discarded.push(before.renderUrl)
      this.db.prepare(`
        INSERT INTO outfits (id, name, occasion, weather, notes, render_url, score, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          occasion = excluded.occasion,
          weather = excluded.weather,
          notes = excluded.notes,
          score = excluded.score,
          render_url = excluded.render_url
      `).run(id, input.name.trim(), input.occasion, input.weather, input.notes ?? null, renderUrl, input.score ?? null, now)
      this.db.prepare('DELETE FROM outfit_items WHERE outfit_id = ?').run(id)
      const ins = this.db.prepare('INSERT OR IGNORE INTO outfit_items (outfit_id, garment_id, slot, tucked) VALUES (?, ?, ?, ?)')
      for (const it of input.items) {
        ins.run(id, it.garmentId, it.slot, it.tucked ? 1 : 0)
      }
      return this.getOutfit(id)!
    })
  }

  deleteOutfit(id: string): boolean {
    return this.transaction(() => {
      const url = this.db.prepare('SELECT render_url FROM outfits WHERE id = ?').get(id)?.render_url
      if (url) this.discarded.push(String(url))
      return Number(this.db.prepare('DELETE FROM outfits WHERE id = ?').run(id).changes) > 0
    })
  }

  listCollections(): Collection[] {
    const cRows = this.db.prepare('SELECT * FROM collections ORDER BY start_date ASC, name ASC').all() as Record<string, unknown>[]
    const iRows = this.db.prepare('SELECT * FROM collection_items').all() as Record<string, unknown>[]
    const byCid = new Map<string, CollectionItem[]>()
    for (const r of iRows) {
      const cid = String(r.collection_id)
      const list = byCid.get(cid) ?? []
      list.push({
        garmentId: String(r.garment_id),
        packed: Number(r.packed) === 1,
        qtyPacked: Number(r.qty_packed),
        notes: r.notes == null ? null : String(r.notes),
      })
      byCid.set(cid, list)
    }
    return cRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: r.description == null ? null : String(r.description),
      startDate: r.start_date == null ? null : String(r.start_date),
      endDate: r.end_date == null ? null : String(r.end_date),
      location: r.location == null ? null : String(r.location),
      gapsNote: r.gaps_note == null ? null : String(r.gaps_note),
      targets: JSON.parse(String(r.targets_json || '[]')) as CollectionTarget[],
      createdAt: String(r.created_at),
      items: byCid.get(String(r.id)) ?? [],
    }))
  }

  getCollection(id: string): Collection | null {
    return this.listCollections().find((c) => c.id === id) ?? null
  }

  createCollection(input: TripPatch & { id?: string; name: string }): Collection {
    return this.insertCollection(this.uniqueId('collections', slugify(input.id || input.name, 'trip')), input)
  }

  insertCollection(id: string, input: TripPatch & { name: string }): Collection {
    checkTripDates(input)
    this.db.prepare(`
      INSERT INTO collections (id, name, description, start_date, end_date, location, gaps_note, targets_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.name,
      input.description ?? null,
      input.startDate ?? null,
      input.endDate ?? null,
      input.location ?? null,
      input.gapsNote ?? null,
      JSON.stringify(input.targets ?? []),
      new Date().toISOString(),
    )
    return this.getCollection(id)!
  }

  updateCollection(id: string, patch: TripPatch): Collection | null {
    const existing = this.getCollection(id)
    if (!existing) return null
    const next = { ...existing, ...patch }
    checkTripDates(next)
    this.db.prepare(`
      UPDATE collections SET name = ?, description = ?, start_date = ?, end_date = ?, location = ?, gaps_note = ?, targets_json = ?
      WHERE id = ?
    `).run(next.name, next.description, next.startDate, next.endDate, next.location, next.gapsNote, JSON.stringify(next.targets), id)
    return this.getCollection(id)
  }

  /** Merging changes only what is given for each piece. Replacing starts the list over. */
  setCollectionItems(collectionId: string, items: TripItemPatch[], mode: 'replace' | 'merge' = 'merge'): Collection | null {
    if (!this.getCollection(collectionId)) return null
    return this.transaction(() => {
      if (mode === 'replace') this.db.prepare('DELETE FROM collection_items WHERE collection_id = ?').run(collectionId)
      const owned = this.db.prepare('SELECT 1 FROM garments WHERE id = ? AND owned = 1')
      const saved = this.db.prepare('SELECT packed, qty_packed, notes FROM collection_items WHERE collection_id = ? AND garment_id = ?')
      const put = this.db.prepare(`
        INSERT INTO collection_items (collection_id, garment_id, packed, qty_packed, notes)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(collection_id, garment_id) DO UPDATE SET packed = excluded.packed, qty_packed = excluded.qty_packed, notes = excluded.notes
      `)
      for (const { garmentId, packed, qtyPacked, notes } of items) {
        if (!owned.get(garmentId)) continue
        const before = saved.get(collectionId, garmentId)
        const isPacked = packed ?? before?.packed === 1
        // Packing or unpacking without a count means at least one, or none
        const count = Number(before?.qty_packed ?? 0)
        const quantity = qtyPacked ?? (packed === undefined ? count : packed ? Math.max(1, count) : 0)
        put.run(collectionId, garmentId, isPacked ? 1 : 0, quantity, notes === undefined ? (before?.notes ?? null) : notes)
      }
      return this.getCollection(collectionId)
    })
  }

  removeCollectionItem(collectionId: string, garmentId: string): Collection | null {
    this.db.prepare('DELETE FROM collection_items WHERE collection_id = ? AND garment_id = ?').run(collectionId, garmentId)
    return this.getCollection(collectionId)
  }

  deleteCollection(id: string): boolean {
    const info = this.db.prepare('DELETE FROM collections WHERE id = ?').run(id)
    return Number(info.changes) > 0
  }

  /** Everything the page needs that lives in the database. */
  getCatalog(): Omit<CatalogResponse, 'person' | 'ai'> {
    const garments = this.listGarments()
    const measurements = this.getMeasurements()
    const settings = this.getSettings()
    return {
      garments,
      outfits: this.listOutfits(),
      collections: this.listCollections(),
      audit: this.getAudit(garments),
      measurements,
      settings,
    }
  }

  close() {
    this.db.close()
  }
}
