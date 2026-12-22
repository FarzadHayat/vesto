import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { CATEGORY_LABELS, CONDITION_LABELS, shopName, TRIAGE_LABELS } from '../lib/labels.ts'
import { canTryOn, lookAround, slotFor } from '../../shared/looks.ts'
import { occasionLabel } from '../../shared/settings.ts'
import { checkFit } from '../../shared/sizing.ts'
import { messageOf, sendPhoto } from '../lib/api.ts'
import { PHOTO_ACCEPT, photoProblem } from '../setup/photoFiles.ts'
import { ConfirmButton } from './ConfirmButton.tsx'
import { Sheet } from './Sheet.tsx'
import { Switch } from './Switch.tsx'
import { useVestoStore } from '../store.ts'
import { AddToTrip } from '../views/AddToTrip.tsx'
import type { Category, Condition, Occasion, TriageStatus } from '../../shared/types.ts'

export function GarmentDrawer() {
  const selectedId = useVestoStore((s) => s.selectedGarmentId)
  const garments = useVestoStore((s) => s.garments)
  const collections = useVestoStore((s) => s.collections)
  const selectGarment = useVestoStore((s) => s.selectGarment)
  const updateGarment = useVestoStore((s) => s.updateGarment)
  const deleteGarment = useVestoStore((s) => s.deleteGarment)
  const setPiece = useVestoStore((s) => s.setPiece)
  const seeOnMe = useVestoStore((s) => s.seeOnMe)
  const setTab = useVestoStore((s) => s.setTab)
  const addToCollection = useVestoStore((s) => s.addToCollection)
  const removeFromCollection = useVestoStore((s) => s.removeFromCollection)
  const loadCatalog = useVestoStore((s) => s.loadCatalog)
  const measurements = useVestoStore((s) => s.measurements)
  const settings = useVestoStore((s) => s.settings)
  const notify = useVestoStore((s) => s.notify)

  const garment = garments.find((g) => g.id === selectedId) ?? null
  const [activePhotoIdx, setActivePhotoIdx] = useState(0)
  const [showOriginal, setShowOriginal] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    setActivePhotoIdx(0)
    setShowOriginal(false)
  }, [selectedId])

  if (!garment) return null

  const activePhoto = garment.photos[activePhotoIdx] ?? garment.photos[0]
  const fit = checkFit(garment, measurements, settings.sizeChart)
  const isBleed = showOriginal || activePhoto?.role === 'detail' || activePhoto?.role === 'tag'
  const stageSrc = activePhoto ? (showOriginal ? activePhoto.originalUrl : activePhoto.url) : ''

  const handleSeeOnMe = () => {
    selectGarment(null)
    void seeOnMe(lookAround(garment, garments, settings.occasions))
  }

  const handlePair = () => {
    selectGarment(null)
    setPiece(slotFor(garment), garment.id)
    setTab('tryon')
  }

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    const problem = photoProblem(file)
    if (problem) {
      input.value = ''
      return notify(problem)
    }
    setUploading(true)
    try {
      await sendPhoto('POST', `/api/items/${garment.id}/photos`, file, { role: garment.photos.length === 0 ? 'front' : 'detail' })
      if (await loadCatalog()) notify('Photo added')
    } catch (err) {
      notify(messageOf(err))
    }
    setUploading(false)
    input.value = ''
  }

  // Tags whose occasion was deleted in the settings stay listed, so they can be taken off
  const occasionIds = [...new Set([...settings.occasions.map((o) => o.id), ...garment.occasions])]

  const toggleOccasion = (occ: Occasion) => {
    const has = garment.occasions.includes(occ)
    const next = has ? garment.occasions.filter((o) => o !== occ) : [...garment.occasions, occ]
    if (next.length === 0) return notify('A piece needs at least one occasion. Pick another one first.')
    void updateGarment(garment.id, { occasions: next })
  }

  return (
    <Sheet label={garment.name} variant="side" onClose={() => selectGarment(null)}>
      <div className="sheet-head">
        <div>
          <h2>{garment.name}</h2>
          <p>{[CATEGORY_LABELS[garment.category], garment.colorName, garment.dimensionsCm, garment.price].filter(Boolean).join(', ')}</p>
          {garment.shopUrl && <a href={garment.shopUrl} target="_blank" rel="noreferrer">Open at {shopName(garment.shopUrl)}</a>}
        </div>
        <button type="button" className="btn" onClick={() => selectGarment(null)}>Close</button>
      </div>

      <div className="sheet-body">
          <div className={`swatch-cloth ${isBleed ? 'bleed' : ''}`}>
            {stageSrc ? <img src={stageSrc} alt={`${garment.name}, ${activePhoto?.role ?? ''}`} /> : <span>No photo yet</span>}
          </div>

          <div className="contact-strip">
            {garment.photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className="contact-print"
                aria-pressed={i === activePhotoIdx}
                aria-label={`Show ${p.role} photo`}
                onClick={() => {
                  setActivePhotoIdx(i)
                  setShowOriginal(false)
                }}
              >
                <img src={p.thumbUrl} alt="" />
              </button>
            ))}
            <label className="contact-print contact-add">
              {uploading ? 'Adding' : 'Add photo'}
              <input type="file" accept={PHOTO_ACCEPT} className="sr-only" disabled={uploading} onChange={handleUpload} />
            </label>
          </div>

          <div className="row">
            {canTryOn(garment) && (
              <>
                <button type="button" className="btn btn-primary" onClick={handleSeeOnMe}>See it on me</button>
                <button type="button" className="btn" onClick={handlePair}>Pair it myself</button>
              </>
            )}
            {activePhoto && (
              <Switch
                label="Photo version"
                options={[{ value: 'studio', label: 'Studio' }, { value: 'original', label: 'Original' }]}
                value={showOriginal ? 'original' : 'studio'}
                onChange={(v) => setShowOriginal(v === 'original')}
              />
            )}
            {!garment.owned && (
              <button
                type="button"
                className="btn"
                onClick={(e) => {
                  // The button goes away, so focus stays with the sheet
                  e.currentTarget.closest('dialog')?.focus()
                  void updateGarment(garment.id, { owned: true }, 'Added to your wardrobe')
                }}
              >
                I bought it
              </button>
            )}
            {garment.owned && (
              <div className="stepper" role="group" aria-label="Quantity owned">
                <button type="button" aria-label="One fewer" disabled={garment.quantity <= 1} onClick={() => void updateGarment(garment.id, { quantity: garment.quantity - 1 })}>−</button>
                <span>Own {garment.quantity}</span>
                <button type="button" aria-label="One more" onClick={() => void updateGarment(garment.id, { quantity: garment.quantity + 1 })}>+</button>
              </div>
            )}
          </div>

          {fit && (
            <p className="fit-line">
              <strong>{fit.verdict === 'good' ? 'Should fit you.' : `Probably too ${fit.verdict}.`}</strong> {fit.text}
            </p>
          )}

          <div className="form-grid">
            <TextField id="g-name" label="Name" value={garment.name} required onSave={(name) => void updateGarment(garment.id, { name })} />
            <div>
              <label className="field-label" htmlFor="g-cat">Category</label>
              <select
                id="g-cat"
                className="select"
                value={garment.category}
                onChange={(e) => void updateGarment(garment.id, { category: e.target.value as Category })}
              >
                {Object.entries(CATEGORY_LABELS)
                  .filter(([k]) => k !== 'all')
                  .map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
              </select>
            </div>
            <TextField id="g-brand" label="Brand" value={garment.brand ?? ''} onSave={(brand) => void updateGarment(garment.id, { brand: brand || null })} />
            <TextField id="g-size" label="Size" value={garment.size ?? ''} onSave={(size) => void updateGarment(garment.id, { size: size || null })} />
            <TextField id="g-fabric" label="Fabric" value={garment.fabric ?? ''} onSave={(fabric) => void updateGarment(garment.id, { fabric: fabric || null })} />
            {garment.owned && (
              <div>
                <label className="field-label" htmlFor="g-cond">Condition</label>
                <select
                  id="g-cond"
                  className="select"
                  value={garment.condition}
                  onChange={(e) => void updateGarment(garment.id, { condition: e.target.value as Condition })}
                >
                  {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <span id="g-occasions" className="field-label">Occasions</span>
            <div className="plates" role="group" aria-labelledby="g-occasions">
              {occasionIds.map((occ) => (
                <button
                  key={occ}
                  type="button"
                  className="plate"
                  aria-pressed={garment.occasions.includes(occ)}
                  onClick={() => toggleOccasion(occ)}
                >
                  {occasionLabel(occ, settings.occasions)}
                </button>
              ))}
            </div>
          </div>

          {garment.owned && (
            <div>
              <span id="g-trips" className="field-label">Trips</span>
              <div className="plates" role="group" aria-labelledby="g-trips">
                {collections.length === 0 && <AddToTrip garmentIds={[garment.id]} />}
                {collections.map((col) => {
                  const inCol = col.items.some((i) => i.garmentId === garment.id)
                  return (
                    <button
                      key={col.id}
                      type="button"
                      className="plate"
                      aria-pressed={inCol}
                      onClick={() => (inCol ? void removeFromCollection(col.id, garment.id) : void addToCollection(col.id, [garment.id]))}
                    >
                      {col.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {garment.owned && (
            <div>
              <span className="field-label">Clear-out</span>
              <Switch
                label="Clear-out"
                options={(Object.keys(TRIAGE_LABELS) as TriageStatus[]).map((value) => ({ value, label: TRIAGE_LABELS[value] }))}
                value={garment.triageStatus}
                onChange={(triageStatus) => void updateGarment(garment.id, { triageStatus })}
              />
            </div>
          )}

          <TextField id="g-notes" label="Notes" multiline value={garment.notes ?? garment.conditionNote ?? ''} onSave={(notes) => void updateGarment(garment.id, { notes: notes || null })} />

          <div className="sheet-foot">
            <ConfirmButton label="Delete item" question={garment.owned ? `Delete ${garment.name} and its photos?` : `Delete ${garment.name} and the photos of you in it?`} confirm="Delete for good" onConfirm={() => void deleteGarment(garment.id)} />
          </div>
      </div>
    </Sheet>
  )
}

interface TextFieldProps {
  id: string
  label: string
  value: string
  /** An empty text goes back to what it was. */
  required?: boolean
  multiline?: boolean
  onSave: (value: string) => void
}

/** Saves when it loses focus, and only when something changed. */
function TextField({ id, label, value, required = false, multiline = false, onSave }: TextFieldProps) {
  const [text, setText] = useState(value)
  // Follows the saved text, also when a failed save is taken back
  useEffect(() => setText(value), [value])

  const save = () => {
    const next = text.trim()
    if (next === value || (required && !next)) return setText(value)
    onSave(next)
  }
  const field = { id, value: text, maxLength: 2000, onChange: (e: { target: { value: string } }) => setText(e.target.value), onBlur: save }
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      {multiline ? <textarea className="textarea" {...field} /> : <input className="input" {...field} />}
    </div>
  )
}
