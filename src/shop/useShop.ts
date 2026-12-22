import { create } from 'zustand'
import { firstLink } from '../../shared/links.ts'
import { canTryOn, lookAround, looksWith } from '../../shared/looks.ts'
import type { Category, Garment, ShopFind } from '../../shared/types.ts'
import { api, messageOf, sendForm } from '../lib/api.ts'
import { askBeforeLeaving } from '../lib/leaving.ts'
import { photoProblem } from '../setup/photoFiles.ts'
import { useVestoStore } from '../store.ts'

/** Something found, before it hangs in the fitting room. */
export interface Draft {
  /** What the shop's page said. Null when it came from a photo. */
  find: ShopFind | null
  file: File | null
  /** An address for the photo while it is only in the browser. */
  preview: string | null
  /** Where it is sold. Also known when the page would not open and a screenshot had to do. */
  shopUrl: string | null
  /** The shop picture to use. */
  pictureUrl: string | null
  name: string
  /** Empty until it is known what this is. */
  category: Category | ''
  size: string
}

interface ShopState {
  link: string
  busy: 'looking' | 'adding' | null
  error: string | null
  draft: Draft | null
  /** The piece to match with the wardrobe. */
  selectedId: string | null
  setLink: (link: string) => void
  lookUp: (link: string) => Promise<void>
  takePhoto: (file: File) => void
  edit: (patch: Partial<Draft>) => void
  startOver: () => void
  /** Hangs it in the fitting room, and shows it on the wearer when asked to. */
  add: (tryOn: boolean) => Promise<void>
  select: (id: string) => void
}

/** Lives outside the page, so going to look at the wardrobe loses nothing. */
export const useShop = create<ShopState>((set, get) => ({
  link: '',
  busy: null,
  error: null,
  draft: null,
  selectedId: null,

  setLink: (link) => set({ link, error: null }),

  async lookUp(link) {
    if (get().busy || !link.trim()) return
    clearDraft()
    set({ link, busy: 'looking', error: null })
    try {
      const { find } = await api<{ find: ShopFind }>('/api/shop/find', 'POST', { url: link })
      set({
        link: '',
        draft: { find, file: null, preview: null, shopUrl: find.url, pictureUrl: find.pictures[0].url, name: find.name ?? '', category: find.kind?.category ?? '', size: '' },
      })
    } catch (err) {
      set({ error: messageOf(err) })
    }
    set({ busy: null })
  },

  takePhoto(file) {
    if (get().busy) return
    const problem = photoProblem(file)
    if (problem) return set({ error: problem })
    const shopUrl = firstLink(get().link)
    clearDraft()
    set({ link: '', error: null, draft: { find: null, file, preview: URL.createObjectURL(file), shopUrl, pictureUrl: null, name: '', category: '', size: '' } })
  },

  edit: (patch) => set(({ draft }) => ({ draft: draft && { ...draft, ...patch }, error: null })),

  startOver() {
    clearDraft()
    set({ error: null })
  },

  async add(tryOn) {
    const { draft, busy } = get()
    if (!draft || busy) return
    set({ busy: 'adding', error: null })
    const done = askBeforeLeaving()
    try {
      const { find, file, shopUrl, pictureUrl, name, category, size } = draft
      const { item, message } = await sendForm<{ item: Garment; message?: string }>('POST', '/api/shop/items', {
        name, category, size,
        shopUrl: shopUrl ?? '',
        ...(find && { brand: find.brand ?? '', price: find.price ?? '', colorName: find.colorName ?? '' }),
        ...(file ? { file } : { pictureUrl: pictureUrl ?? '' }),
      })
      useVestoStore.setState((s) => ({ garments: [...s.garments.filter((g) => g.id !== item.id), item] }))
      clearDraft()
      set({ selectedId: item.id })
      if (message) useVestoStore.getState().notify(message)
      if (tryOn && canTryOn(item)) await seeOn(item)
    } catch (err) {
      set({ error: messageOf(err) })
    }
    done()
    set({ busy: null })
  },

  select: (selectedId) => set({ selectedId }),
}))

function clearDraft() {
  const { draft } = useShop.getState()
  if (draft?.preview) URL.revokeObjectURL(draft.preview)
  useShop.setState({ draft: null })
}

/** In the best look for the occasion that is chosen, else for one of its own. */
async function seeOn(piece: Garment) {
  const { garments, settings, recOccasion: occasion, recWeather: weather, tab, seeOnMe, requestRender } = useVestoStore.getState()
  const [best] = looksWith(piece, garments, { occasion, weather, limit: 1 }, null, settings.occasions)
  const items = best?.items ?? lookAround(piece, garments, settings.occasions)
  // Whoever went to look at something else in the meantime stays there
  if (tab === 'shop') await seeOnMe(items, { occasion, weather })
  else await requestRender(items, { occasion, weather })
}
