import { useState } from 'react'
import type { FormEvent } from 'react'
import { CATEGORIES } from '../../shared/types.ts'
import type { Category, Garment, OccasionDef } from '../../shared/types.ts'
import { CATEGORY_LABELS } from '../lib/labels.ts'
import { useVestoStore } from '../store.ts'
import { finishSetup } from './finishSetup.ts'
import { PHOTO_ACCEPT, photoProblem } from './photoFiles.ts'
import { ModelNote } from './ModelNote.tsx'
import { messageOf, api, sendPhoto } from '../lib/api.ts'
import { useSetup } from './useSetup.ts'

const EMPTY = { name: '', category: 'tops' as Category, quantity: '1', brand: '', size: '', colorName: 'Black', colorHex: '#18191d' }

const LIKELY: Partial<Record<Category, string[]>> = {
  activewear: ['training'],
  swimwear: ['beach'],
  towels: ['beach', 'transit'],
}

/** Left out when none fits. The server then uses the first occasion. */
function likelyOccasions(category: Category, occasions: OccasionDef[]) {
  const ids = LIKELY[category]?.filter((id) => occasions.some((o) => o.id === id)) ?? []
  return ids.length > 0 ? { occasions: ids } : {}
}

/** One piece with details typed in and as many photos as wanted, the first being the front. */
export function AddByHand() {
  const occasions = useVestoStore((s) => s.settings).occasions
  const [values, setValues] = useState(EMPTY)
  const [files, setFiles] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Set when the piece was saved but some photos were not, so that only those are sent again. */
  const [saved, setSaved] = useState<Garment | null>(null)

  const field = (key: keyof typeof EMPTY) => ({
    id: `add-${key}`,
    value: values[key],
    disabled: saved !== null,
    onChange: (e: { target: { value: string } }) => {
      setValues({ ...values, [key]: e.target.value })
      if (key === 'name') setNameError(false)
    },
  })

  const create = async () => {
    const { item } = await api<{ item: Garment }>('/api/items', 'POST', {
      name: values.name.trim(),
      category: values.category,
      subcategory: values.category,
      brand: values.brand.trim() || null,
      size: values.size.trim() || null,
      colorName: values.colorName.trim() || 'Neutral',
      colorHex: values.colorHex,
      quantity: Math.min(30, Math.max(1, Math.round(Number(values.quantity)) || 1)),
      ...likelyOccasions(values.category, occasions),
    })
    return item
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setNameError(!values.name.trim())
    if (!values.name.trim()) return document.getElementById('add-name')?.focus()
    setSaving(true)
    setError(null)
    try {
      const item = saved ?? (await create())
      const { left, reason } = await sendPhotos(item, files)
      const { loadCatalog, notify, selectGarment } = useVestoStore.getState()
      await loadCatalog()
      void finishSetup()
      if (left.length > 0) {
        // With the photos that did arrive, so the next one is only a front if there is none yet
        setSaved(useVestoStore.getState().garments.find((g) => g.id === item.id) ?? item)
        setFiles(left)
        setError(`${item.name} was added, but ${left.length === 1 ? 'a photo' : `${left.length} photos`} did not work. ${reason}`)
      } else {
        useSetup.getState().closeAdd()
        notify('Added to your wardrobe')
        selectGarment(item.id)
      }
    } catch (err) {
      setError(messageOf(err))
    }
    setSaving(false)
  }

  const startOver = () => {
    setSaved(null)
    setValues(EMPTY)
    setFiles([])
    setError(null)
    requestAnimationFrame(() => document.getElementById('add-name')?.focus())
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="form-grid">
        <div className="wide">
          <label className="field-label" htmlFor="add-name">Name</label>
          <input
            {...field('name')}
            className="input"
            required
            placeholder="Black linen shirt"
            aria-invalid={nameError || undefined}
            aria-describedby={nameError ? 'add-name-error' : undefined}
          />
          {nameError && <p id="add-name-error" className="field-error" role="alert">Give it a name.</p>}
        </div>
        <div>
          <label className="field-label" htmlFor="add-category">Category</label>
          <select {...field('category')} className="select">
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="add-quantity">How many</label>
          <input {...field('quantity')} className="input" type="number" inputMode="numeric" min={1} max={30} />
        </div>
        <div>
          <label className="field-label" htmlFor="add-brand">Brand</label>
          <input {...field('brand')} className="input" />
        </div>
        <div>
          <label className="field-label" htmlFor="add-size">Size</label>
          <input {...field('size')} className="input" placeholder="M, L or 32" />
        </div>
        <div>
          <label className="field-label" htmlFor="add-colorName">Color</label>
          <input {...field('colorName')} className="input" />
        </div>
        <div>
          <label className="field-label" htmlFor="add-colorHex">Color match</label>
          <input {...field('colorHex')} className="input input-color" type="color" />
        </div>
        <div className="wide">
          <label className="field-label" htmlFor="add-photos">Photos of this piece, front first</label>
          <input
            // A new one once only some photos are left, or it would still name them all
            key={saved?.updatedAt}
            id="add-photos"
            className="file-input"
            type="file"
            accept={PHOTO_ACCEPT}
            multiple
            aria-describedby="add-photos-note"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
          <p id="add-photos-note" className="quiet">
            {files.length > 0 ? `${files.length} ${files.length === 1 ? 'photo' : 'photos'} ready to add.` : 'The background of the first one is cut out for you.'}
          </p>
        </div>
        {files.length > 0 && <div className="wide"><ModelNote working={saving} /></div>}
        {error && <p className="field-error wide" role="alert">{error}</p>}
      </div>
      <div className="sheet-foot">
        <span role="status" className="sr-only">{saving ? 'Saving' : ''}</span>
        {saved && !saving && <button type="button" className="btn" onClick={startOver}>Add another piece</button>}
        <button type="submit" className="btn btn-primary" aria-disabled={saving}>
          {saving ? 'Saving' : saved ? 'Try the photos again' : 'Add to wardrobe'}
        </button>
      </div>
    </form>
  )
}

/** Sends every photo even if one fails, and returns the ones that did not make it. */
async function sendPhotos(item: Garment, files: File[]) {
  const left: File[] = []
  let reason = ''
  let hasFront = item.photos.length > 0
  for (const file of files) {
    try {
      const problem = photoProblem(file)
      if (problem) throw new Error(problem)
      await sendPhoto('POST', `/api/items/${item.id}/photos`, file, { role: hasFront ? 'detail' : 'front' })
      hasFront = true
    } catch (err) {
      left.push(file)
      reason = messageOf(err)
    }
  }
  return { left, reason }
}
