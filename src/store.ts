import { create } from 'zustand'
import type {
  AiStatus,
  AuditReport,
  BodyMeasurements,
  CatalogResponse,
  Category,
  Collection,
  CollectionItem,
  Garment,
  Occasion,
  Outfit,
  OutfitItemRef,
  OutfitSlot,
  RenderJob,
  RenderNotice,
  Settings,
  TriageStatus,
  Weather,
} from '../shared/types.ts'
import { today } from '../shared/dates.ts'
import { putOn } from '../shared/looks.ts'
import { DEFAULT_SETTINGS, occasionRule } from '../shared/settings.ts'
import type { TripPatch } from '../shared/trips.ts'
import { WEATHERS } from '../shared/types.ts'
import { api, ApiError, messageOf } from './lib/api.ts'
import { recallChoices, rememberChoice } from './lib/choices.ts'
import { describeLook } from './lib/labels.ts'
import { defaultTrip } from './lib/trips.ts'
import { useSetup } from './setup/useSetup.ts'

export type NavTab = 'tryon' | 'shop' | 'library' | 'trips' | 'trim'

interface RenderOptions {
  name?: string
  occasion?: Occasion
  weather?: Weather
  force?: boolean
}

interface VestoState {
  loaded: boolean
  loading: boolean
  error: string | null
  toast: string | null
  tab: NavTab

  garments: Garment[]
  outfits: Outfit[]
  collections: Collection[]
  audit: AuditReport | null
  measurements: BodyMeasurements | null
  /** The wearer's photo, once there is one. */
  person: CatalogResponse['person']
  settings: Settings
  ai: AiStatus

  // Filters
  search: string
  categoryFilter: Category | 'all'
  colorFilter: string | null
  selectedGarmentId: string | null
  measurementsOpen: boolean

  /** What the mirror shows. Its photo, if there is one, is the outfit with exactly these pieces. */
  look: OutfitItemRef[]
  /** Photos still being made, or that failed. */
  renderJobs: RenderJob[]

  // Suggestions
  recOccasion: Occasion
  recWeather: Weather
  /** Suggest only from this trip's clothes. Null means all clothes. */
  recTripId: string | null

  /** The trip last opened. Read it through useTrip, which knows what to show when it is gone. */
  tripId: string | null

  // Actions
  /** False when the server did not answer. What was loaded before stays. */
  loadCatalog: () => Promise<boolean>
  setTab: (tab: NavTab) => void
  /** Shows a message that clears itself. */
  notify: (msg: string) => void
  setSearch: (q: string) => void
  setCategoryFilter: (cat: Category | 'all') => void
  setColorFilter: (hex: string | null) => void
  selectGarment: (id: string | null) => void
  setMeasurementsOpen: (open: boolean) => void
  saveMeasurements: (patch: Partial<BodyMeasurements>) => Promise<boolean>

  setPiece: (slot: OutfitSlot, garmentId: string | null) => void
  toggleTucked: () => void
  /** Puts a look in the mirror. */
  wear: (items: OutfitItemRef[]) => void
  /** Puts a look in the mirror and gets a photo of it. */
  seeOnMe: (items: OutfitItemRef[], opts?: RenderOptions) => Promise<void>
  /** False when the photo could not be asked for. */
  requestRender: (items: OutfitItemRef[], opts?: RenderOptions) => Promise<boolean>
  cancelRender: (id: string) => Promise<void>
  /** Keeps checking on photos being made until none are left. */
  followRenders: () => Promise<void>

  setRecOccasion: (o: Occasion) => void
  setRecWeather: (w: Weather) => void
  setRecTripId: (id: string | null) => void
  setTripId: (id: string) => void

  updateGarment: (id: string, patch: Partial<Garment>, said?: string) => Promise<void>
  deleteGarment: (id: string) => Promise<void>
  setTriage: (id: string, status: TriageStatus) => Promise<void>
  togglePackItem: (collectionId: string, garmentId: string, packed: boolean, qtyPacked?: number) => Promise<void>
  addToCollection: (collectionId: string, garmentIds: string[]) => Promise<void>
  removeFromCollection: (collectionId: string, garmentId: string) => Promise<void>
  /** Makes a trip, opens it, and brings these clothes along. */
  createTrip: (trip: TripPatch & { name: string }, garmentIds: string[]) => Promise<boolean>
  updateTrip: (id: string, patch: TripPatch) => Promise<boolean>
  deleteTrip: (id: string) => Promise<boolean>
  deleteOutfit: (id: string) => Promise<void>
}

let toastTimer: number | undefined
let following = false
let checkAgain = false

function showToast(set: (p: Partial<VestoState>) => void, msg: string) {
  if (toastTimer) window.clearTimeout(toastTimer)
  set({ toast: msg })
  // Long enough to read
  toastTimer = window.setTimeout(() => set({ toast: null }), Math.max(2800, msg.length * 75))
}

/** What the server said, or our own words when it never answered. */
const reason = (err: unknown, fallback: string) => (err instanceof ApiError && typeof err.body.error === 'string' ? err.message : fallback)

const countItems = (n: number) => `${n} item${n === 1 ? '' : 's'}`
const unpacked = (garmentId: string) => ({ garmentId, packed: false, qtyPacked: 0 })
/** Puts back what one failed change touched, and leaves everything that happened since alone. */
const undoGarment = (before: Garment, patch: Partial<Garment>) => (s: VestoState) => {
  const old = Object.fromEntries(Object.keys(patch).map((key) => [key, before[key as keyof Garment]]))
  return { garments: s.garments.map((g) => (g.id === before.id ? { ...g, ...old } : g)) }
}
const putBack = <T,>(list: T[], item: T, index: number) => (list.includes(item) ? list : list.toSpliced(index, 0, item))
const changeItems = (tripId: string, change: (items: CollectionItem[]) => CollectionItem[]) => (s: VestoState) => ({
  collections: s.collections.map((c) => (c.id === tripId ? { ...c, items: change(c.items) } : c)),
})
const replaceTrip = (trip: Collection) => (s: VestoState) => ({ collections: s.collections.map((c) => (c.id === trip.id ? trip : c)) })

async function putItems(tripId: string, items: Array<Pick<CollectionItem, 'garmentId' | 'packed' | 'qtyPacked'>>): Promise<Collection> {
  return (await api<{ collection: Collection }>(`/api/collections/${tripId}/items`, 'PUT', { mode: 'merge', items })).collection
}

const remembered = recallChoices()
const rememberedWeather = WEATHERS.find((w) => w === remembered.weather)

export const useVestoStore = create<VestoState>((set, get) => ({
  loaded: false,
  loading: false,
  error: null,
  toast: null,
  tab: 'tryon',

  garments: [],
  outfits: [],
  collections: [],
  audit: null,
  measurements: null,
  person: null,
  settings: DEFAULT_SETTINGS,
  ai: { providers: [] },

  search: '',
  categoryFilter: 'all',
  colorFilter: null,
  selectedGarmentId: null,
  measurementsOpen: false,

  look: [],
  renderJobs: [],

  recOccasion: remembered.occasion ?? DEFAULT_SETTINGS.occasions[0].id,
  recWeather: rememberedWeather ?? 'mild',
  recTripId: remembered.source || null,
  tripId: remembered.trip || null,

  async loadCatalog() {
    set({ loading: true, error: null })
    try {
      const data = await api<CatalogResponse>('/api/catalog')
      const before = get()
      const firstLoad = !before.loaded
      const { occasions } = data.settings
      const occasion = occasions.find((o) => o.id === before.recOccasion) ?? occasions[0]
      const owned = new Set(data.garments.map((g) => g.id))
      const lastPhoto = () => data.outfits.find((o) => o.renderUrl)?.items ?? []
      set({
        ...data,
        loaded: true,
        loading: false,
        look: firstLoad || before.garments.length === 0 ? lastPhoto() : before.look.filter((i) => owned.has(i.garmentId)),
        recOccasion: occasion.id,
        ...(firstLoad && !rememberedWeather && { recWeather: occasionRule(occasion.id, occasions).weather }),
      })
      if (firstLoad) void get().followRenders()
      return true
    } catch (err) {
      if (!get().loaded) set({ loading: false, error: messageOf(err) })
      else {
        set({ loading: false })
        showToast(set, 'Could not refresh the wardrobe. Reload the page to see the latest.')
      }
      return false
    }
  },

  setTab: (tab) => set({ tab }),
  notify: (msg) => showToast(set, msg),
  setSearch: (search) => set({ search }),
  setCategoryFilter: (categoryFilter) => set({ categoryFilter }),
  setColorFilter: (colorFilter) => set({ colorFilter }),
  selectGarment: (selectedGarmentId) => set({ selectedGarmentId }),
  setMeasurementsOpen: (measurementsOpen) => set({ measurementsOpen }),
  async saveMeasurements(patch) {
    try {
      set(await api<Pick<CatalogResponse, 'measurements' | 'audit'>>('/api/measurements', 'PATCH', patch))
      showToast(set, 'Measurements saved')
      return true
    } catch (err) {
      showToast(set, reason(err, 'Could not save measurements'))
      return false
    }
  },

  setPiece: (slot, garmentId) =>
    set(({ look }) => {
      if (!garmentId) return { look: look.filter((i) => i.slot !== slot) }
      const tucked = slot === 'top' && look.some((i) => i.slot === 'top' && i.tucked)
      return { look: putOn(look, { garmentId, slot, tucked }) }
    }),
  toggleTucked: () => set((s) => ({ look: s.look.map((i) => (i.slot === 'top' ? { ...i, tucked: !i.tucked } : i)) })),
  wear: (look) => set({ look }),

  async seeOnMe(items, opts) {
    set({ look: items, tab: 'tryon' })
    window.scrollTo(0, 0)
    await get().requestRender(items, opts)
  },

  async requestRender(items, opts = {}) {
    if (!get().person) {
      useSetup.getState().openSettings('you')
      showToast(set, 'Add a photo of yourself first.')
      return false
    }
    const byId = new Map(get().garments.map((g) => [g.id, g]))
    try {
      const request = { items, name: describeLook(items, byId), ...opts }
      const { outfit, job } = await api<{ outfit?: Outfit; job?: RenderJob }>('/api/renders', 'POST', request)
      if (outfit) set({ outfits: [outfit, ...get().outfits.filter((o) => o.id !== outfit.id)] })
      if (job) {
        set({ renderJobs: [...get().renderJobs.filter((j) => j.id !== job.id), job] })
        void get().followRenders()
      }
      return true
    } catch (err) {
      const needs = err instanceof ApiError ? err.body.needs : null
      if (needs === 'person') useSetup.getState().openSettings('you')
      if (needs === 'ai') useSetup.getState().openSettings('ai')
      showToast(set, reason(err, 'Could not ask for the photo. Try again.'))
      return false
    }
  },

  async cancelRender(id) {
    try {
      await api(`/api/renders/${id}`, 'DELETE')
      set({ renderJobs: get().renderJobs.filter((j) => j.id !== id) })
    } catch {
      showToast(set, 'Too late to cancel this one')
    }
  },

  async followRenders() {
    checkAgain = true
    if (following) return
    following = true
    while (checkAgain) {
      checkAgain = false
      const before = get()
      try {
        const { jobs, notices, outfits } = await api<{ jobs: RenderJob[]; notices: RenderNotice[]; outfits: Outfit[] }>('/api/renders')
        // A job added while this answer was on its way is not in it yet; the next round has it
        if (!checkAgain) {
          const now = new Set(jobs.map((j) => j.id))
          const gone = before.renderJobs.filter((j) => j.status !== 'failed' && !now.has(j.id) && get().renderJobs.some((r) => r.id === j.id))
          const photoOf = (list: Outfit[], id: string) => list.find((o) => o.id === id)?.renderUrl
          const ready = gone.filter((j) => photoOf(outfits, j.id) && photoOf(outfits, j.id) !== photoOf(before.outfits, j.id))
          set({ renderJobs: jobs, outfits })
          const notice = notices.find((n) => ready.some((j) => j.id === n.id))
          const news = ready.length === 1 ? 'Your photo is ready' : `${ready.length} photos are ready`
          if (ready.length > 0) showToast(set, notice ? `${news}. ${notice.message}` : news)
          else if (gone.length > 0) showToast(set, 'A photo was interrupted. Ask for it again.')
        }
      } catch {
        // Offline or the server is asleep: the photo is still being made, so keep asking
      }
      if (get().renderJobs.some((j) => j.status !== 'failed')) {
        checkAgain = true
        await new Promise((resolve) => window.setTimeout(resolve, 2500))
      }
    }
    following = false
  },

  setRecOccasion(recOccasion) {
    set({ recOccasion })
    rememberChoice({ occasion: recOccasion })
  },
  setRecWeather(recWeather) {
    set({ recWeather })
    rememberChoice({ weather: recWeather })
  },
  setRecTripId(recTripId) {
    set({ recTripId })
    rememberChoice({ source: recTripId ?? '' })
  },
  setTripId(tripId) {
    set({ tripId })
    rememberChoice({ trip: tripId })
  },

  async updateGarment(id, patch, said = 'Saved') {
    const before = get().garments.find((g) => g.id === id)
    if (!before) return
    set({ garments: get().garments.map((g) => (g.id === id ? { ...g, ...patch } : g)) })
    try {
      const data = await api<{ item: Garment; audit?: AuditReport }>(`/api/items/${id}`, 'PATCH', patch)
      set({
        garments: get().garments.map((g) => (g.id === id ? data.item : g)),
        audit: data.audit ?? get().audit,
      })
      showToast(set, said)
    } catch {
      set(undoGarment(before, patch))
      showToast(set, 'Not saved. Try again.')
    }
  },

  async deleteGarment(id) {
    const index = get().garments.findIndex((g) => g.id === id)
    const before = get().garments[index]
    if (!before) return
    set({
      garments: get().garments.filter((g) => g.id !== id),
      selectedGarmentId: get().selectedGarmentId === id ? null : get().selectedGarmentId,
    })
    try {
      await api(`/api/items/${id}`, 'DELETE')
      if (await get().loadCatalog()) showToast(set, 'Removed')
    } catch {
      set((s) => ({ garments: putBack(s.garments, before, index) }))
      showToast(set, 'Not deleted. Try again.')
    }
  },

  async setTriage(id, status) {
    const before = get().garments.find((g) => g.id === id)
    if (!before) return
    set({ garments: get().garments.map((g) => (g.id === id ? { ...g, triageStatus: status } : g)) })
    try {
      const data = await api<{ item: Garment; audit: AuditReport }>(`/api/items/${id}/triage`, 'PATCH', { status })
      set({
        garments: get().garments.map((g) => (g.id === id ? data.item : g)),
        audit: data.audit,
      })
    } catch {
      set(undoGarment(before, { triageStatus: status }))
      showToast(set, 'Not saved. Try again.')
    }
  },

  async togglePackItem(collectionId, garmentId, packed, qtyPacked = packed ? 1 : 0) {
    const before = get().collections.find((c) => c.id === collectionId)?.items.find((it) => it.garmentId === garmentId)
    if (!before) return
    const swap = (to: Partial<CollectionItem>) =>
      changeItems(collectionId, (items) => items.map((it) => (it.garmentId === garmentId ? { ...it, ...to } : it)))
    set(swap({ packed, qtyPacked }))
    try {
      set(replaceTrip(await putItems(collectionId, [{ garmentId, packed, qtyPacked }])))
    } catch {
      set(swap({ packed: before.packed, qtyPacked: before.qtyPacked }))
      showToast(set, 'Could not update the suitcase')
    }
  },

  async addToCollection(collectionId, garmentIds) {
    const trip = get().collections.find((c) => c.id === collectionId)
    const existing = new Set(trip?.items.map((i) => i.garmentId))
    const added = garmentIds.filter((id) => !existing.has(id))
    if (added.length === 0) {
      showToast(set, `Already in ${trip?.name ?? 'this trip'}`)
      return
    }
    try {
      const collection = await putItems(collectionId, added.map(unpacked))
      set(replaceTrip(collection))
      showToast(set, `Added ${countItems(added.length)} to ${collection.name}`)
    } catch {
      showToast(set, 'Could not add to the trip')
    }
  },

  async removeFromCollection(collectionId, garmentId) {
    const items = get().collections.find((c) => c.id === collectionId)?.items ?? []
    const index = items.findIndex((it) => it.garmentId === garmentId)
    const before = items[index]
    if (!before) return
    set(changeItems(collectionId, (now) => now.filter((it) => it.garmentId !== garmentId)))
    try {
      const { collection } = await api<{ collection: Collection }>(`/api/collections/${collectionId}/items/${garmentId}`, 'DELETE')
      set(replaceTrip(collection))
    } catch {
      set(changeItems(collectionId, (now) => putBack(now, before, index)))
      showToast(set, 'Could not take it off the trip')
    }
  },

  async createTrip(trip, garmentIds) {
    let made: Collection
    try {
      made = (await api<{ collection: Collection }>('/api/collections', 'POST', trip)).collection
    } catch (err) {
      showToast(set, reason(err, 'Could not save the trip'))
      return false
    }
    set({ collections: [...get().collections, made] })
    get().setTripId(made.id)
    if (garmentIds.length > 0) await get().addToCollection(made.id, garmentIds)
    else showToast(set, 'Trip added')
    return true
  },

  async updateTrip(id, patch) {
    try {
      const { collection } = await api<{ collection: Collection }>(`/api/collections/${id}`, 'PATCH', patch)
      set(replaceTrip(collection))
      showToast(set, 'Trip saved')
      return true
    } catch (err) {
      showToast(set, reason(err, 'Could not save the trip'))
      return false
    }
  },

  async deleteTrip(id) {
    try {
      await api(`/api/collections/${id}`, 'DELETE')
      set({ collections: get().collections.filter((c) => c.id !== id) })
      showToast(set, 'Trip deleted')
      return true
    } catch (err) {
      showToast(set, reason(err, 'Could not delete the trip'))
      return false
    }
  },

  async deleteOutfit(id) {
    const index = get().outfits.findIndex((o) => o.id === id)
    const before = get().outfits[index]
    if (!before) return
    set({ outfits: get().outfits.filter((o) => o.id !== id) })
    try {
      await api(`/api/outfits/${id}`, 'DELETE')
      showToast(set, 'Photo removed')
    } catch {
      set((s) => ({ outfits: putBack(s.outfits, before, index) }))
      showToast(set, 'Not removed. Try again.')
    }
  },
}))

/** The trip last opened, else the current or next one. Null only when there are no trips. */
export function useTrip(): Collection | null {
  const trips = useVestoStore((s) => s.collections)
  const tripId = useVestoStore((s) => s.tripId)
  return trips.find((t) => t.id === tripId) ?? defaultTrip(trips, today())
}
