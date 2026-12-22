import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { CATEGORIES } from '../../shared/types.ts'
import type { Category, Collection } from '../../shared/types.ts'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { Sheet } from '../components/Sheet.tsx'
import { CATEGORY_LABELS } from '../lib/labels.ts'
import { countsOf, suggestCounts, toTargets, tripDays } from '../lib/trips.ts'
import type { TargetCounts } from '../lib/trips.ts'
import { useVestoStore } from '../store.ts'

interface Props {
  /** The trip to change, or nothing for a new one. */
  trip?: Collection
  /** Clothes to bring on a new trip. */
  garmentIds?: string[]
  onClose: () => void
}

export function TripSheet({ trip, garmentIds = [], onClose }: Props) {
  const title = trip ? 'Edit trip' : 'New trip'
  return (
    <Sheet label={title} variant="center" onClose={onClose}>
      <TripForm title={title} trip={trip} garmentIds={garmentIds} onClose={onClose} />
      {trip && <DeleteTrip trip={trip} onDeleted={onClose} />}
    </Sheet>
  )
}

function TripForm({ title, trip, garmentIds, onClose }: { title: string; trip?: Collection; garmentIds: string[]; onClose: () => void }) {
  const garments = useVestoStore((s) => s.garments)
  const createTrip = useVestoStore((s) => s.createTrip)
  const updateTrip = useVestoStore((s) => s.updateTrip)

  const [name, setName] = useState(trip?.name ?? '')
  const [startDate, setStartDate] = useState(trip?.startDate ?? '')
  const [endDate, setEndDate] = useState(trip?.endDate ?? '')
  const [location, setLocation] = useState(trip?.location ?? '')
  const [notes, setNotes] = useState(trip?.gapsNote ?? '')
  /** Null until someone types a number, so a new trip's suggestion can follow the dates. */
  const [ownCounts, setOwnCounts] = useState<TargetCounts | null>(null)
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState(false)

  const days = tripDays(startDate, endDate)
  const owned = useMemo(() => new Set(garments.map((g) => g.category)), [garments])
  const suggested = suggestCounts(days, owned)
  const counts = ownCounts ?? (trip ? countsOf(trip.targets) : suggested)
  const matchesSuggestion = CATEGORIES.every((c) => (counts[c] ?? 0) === (suggested[c] ?? 0))
  const setCount = (category: Category, value: string) => {
    const count = Math.min(99, Math.max(0, Math.trunc(Number(value)) || 0))
    setOwnCounts({ ...counts, [category]: count })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setNameError(!name.trim())
    if (!name.trim()) return document.getElementById('trip-title')?.focus()
    setSaving(true)
    const details = {
      name: name.trim(),
      startDate: startDate || null,
      endDate: endDate || null,
      location: location.trim() || null,
      gapsNote: notes.trim() || null,
      ...((!trip || ownCounts) && { targets: toTargets(counts, trip?.targets ?? []) }),
    }
    const saved = trip ? await updateTrip(trip.id, details) : await createTrip(details, garmentIds)
    setSaving(false)
    if (saved) onClose()
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="sheet-head">
        <h2>{title}</h2>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
      <div className="form-grid">
        <div className="wide">
          <label className="field-label" htmlFor="trip-title">Name</label>
          <input
            id="trip-title"
            className="input"
            required
            maxLength={80}
            data-autofocus={trip ? undefined : ''}
            value={name}
            placeholder="Weekend by the sea"
            aria-invalid={nameError || undefined}
            aria-describedby={nameError ? 'trip-title-error' : undefined}
            onChange={(e) => {
              setName(e.target.value)
              setNameError(false)
            }}
          />
          {nameError && <p id="trip-title-error" className="field-error" role="alert">Give it a name.</p>}
        </div>
        <div>
          <label className="field-label" htmlFor="trip-start">First day</label>
          <input id="trip-start" className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor="trip-end">Last day</label>
          <input id="trip-end" className="input" type="date" min={startDate || undefined} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <div className="wide">
          <label className="field-label" htmlFor="trip-place">Place</label>
          <input id="trip-place" className="input" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
        </div>
        <div className="wide">
          <label className="field-label" htmlFor="trip-notes">Notes for the packing list</label>
          <textarea id="trip-notes" className="textarea" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <fieldset className="wide trip-counts">
          <legend>How many to bring</legend>
          <p role="status">{days ? `Our suggestion is for ${days} ${days === 1 ? 'day' : 'days'}.` : 'Our suggestion is for a week. Add dates to fit it to your trip.'}</p>
          {!matchesSuggestion && <button type="button" className="btn" onClick={() => setOwnCounts(suggested)}>Use the suggestion</button>}
          <div className="trip-count-grid">
            {CATEGORIES.map((c) => (
              <div key={c}>
                <label htmlFor={`trip-${c}`}>{CATEGORY_LABELS[c]}</label>
                <input
                  id={`trip-${c}`}
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={99}
                  value={counts[c] || ''}
                  placeholder="0"
                  onChange={(e) => setCount(c, e.target.value)}
                />
              </div>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="sheet-foot">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving' : trip ? 'Save trip' : 'Add trip'}</button>
      </div>
    </form>
  )
}

function DeleteTrip({ trip, onDeleted }: { trip: Collection; onDeleted: () => void }) {
  const deleteTrip = useVestoStore((s) => s.deleteTrip)
  const [deleting, setDeleting] = useState(false)

  const remove = async () => {
    setDeleting(true)
    if (await deleteTrip(trip.id)) onDeleted()
    else setDeleting(false)
  }
  return (
    <div className="trip-delete">
      <ConfirmButton
        label={deleting ? 'Deleting' : 'Delete trip'}
        question={`Delete ${trip.name} and its packing list? Your clothes stay in the wardrobe.`}
        confirm="Delete for good"
        busy={deleting}
        onConfirm={() => void remove()}
      />
    </div>
  )
}
