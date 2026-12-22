import { useEffect, useMemo, useRef, useState } from 'react'
import { recommendOutfits } from '../../shared/stylist.ts'
import { Hung } from '../components/Hung.tsx'
import { CATEGORY_LABELS, frontThumb } from '../lib/labels.ts'
import { byDate, tripDates } from '../lib/trips.ts'
import { useTrip, useVestoStore } from '../store.ts'
import type { Category, Collection, Garment } from '../../shared/types.ts'
import { TripSheet } from './TripSheet.tsx'

/** Looks scoring at least this count as strong. */
const STRONG = 78

const label = (g: Garment) => (g.quantity > 1 ? `${g.name} ×${g.quantity}` : g.name)

/** The pressed button is about to leave the page, so hand keyboard focus to its neighbour. */
function focusNeighbour(button: HTMLElement, selector: string) {
  const all = [...document.querySelectorAll<HTMLElement>(selector)]
  const i = all.indexOf(button)
  ;(all[i + 1] ?? all[i - 1])?.focus({ preventScroll: true })
}

export function TripsView() {
  const trips = useVestoStore((s) => s.collections)
  const setTripId = useVestoStore((s) => s.setTripId)
  const trip = useTrip()
  const [sheet, setSheet] = useState<'new' | 'edit' | null>(null)
  const close = () => setSheet(null)

  // The button that opened the sheet can be gone: a first trip was made, or the last one deleted
  const action = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (!sheet && wasOpen.current && document.activeElement === document.body) action.current?.focus()
    wasOpen.current = sheet !== null
  }, [sheet])

  return (
    <>
      {trip ? (
        <>
          <div className="filters">
            {trips.length > 1 && (
              <div className="plates" role="group" aria-label="Trip">
                {byDate(trips).map((t) => (
                  <button key={t.id} type="button" className="plate" aria-pressed={t.id === trip.id} onClick={() => setTripId(t.id)}>
                    {t.name}
                  </button>
                ))}
              </div>
            )}
            <div className="row">
              <button ref={action} type="button" className="btn" onClick={() => setSheet('edit')}>Edit trip</button>
              <button type="button" className="btn" onClick={() => setSheet('new')}>New trip</button>
            </div>
          </div>
          <Packing key={trip.id} trip={trip} />
        </>
      ) : (
        <div className="note">
          <h2>No trips yet</h2>
          <p>Add a trip, choose what to bring from your wardrobe, and tick it off as you pack.</p>
          <button ref={action} type="button" className="btn btn-primary" onClick={() => setSheet('new')}>Plan a trip</button>
        </div>
      )}
      {sheet && <TripSheet trip={sheet === 'edit' && trip ? trip : undefined} onClose={close} />}
    </>
  )
}

function Packing({ trip }: { trip: Collection }) {
  const garments = useVestoStore((s) => s.garments)
  const occasions = useVestoStore((s) => s.settings.occasions)
  const togglePack = useVestoStore((s) => s.togglePackItem)
  const addToCollection = useVestoStore((s) => s.addToCollection)
  const removeFromCollection = useVestoStore((s) => s.removeFromCollection)
  const selectGarment = useVestoStore((s) => s.selectGarment)
  const [showAddPicker, setShowAddPicker] = useState(false)

  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments])

  const rows = useMemo(
    () =>
      trip.items.flatMap((it) => {
        const g = byId.get(it.garmentId)
        return g ? [{ g, packed: it.packed }] : []
      }),
    [trip, byId],
  )
  const packed = rows.filter((r) => r.packed).map((r) => r.g)
  const onBed = useMemo(() => {
    const map = new Map<Category, Garment[]>()
    for (const { g, packed: isPacked } of rows) {
      if (!isPacked) map.set(g.category, [...(map.get(g.category) ?? []), g])
    }
    return [...map.entries()]
  }, [rows])

  // A look that suits several occasions is still one look
  const strongLooks = useMemo(() => {
    const allowed = new Set(trip.items.map((it) => it.garmentId))
    const strong = occasions.flatMap(({ id, rule }) =>
      recommendOutfits(garments, { occasion: id, weather: rule.weather, limit: 20 }, allowed, occasions).filter((r) => r.score >= STRONG),
    )
    return new Set(strong.map((r) => r.id)).size
  }, [trip, garments, occasions])

  const inCase = new Set(trip.items.map((i) => i.garmentId))
  const available = garments.filter((g) => g.owned && !inCase.has(g.id))
  const pieces = rows.reduce((sum, r) => sum + r.g.quantity, 0)
  const setPacked = (g: Garment, next: boolean) => void togglePack(trip.id, g.id, next, next ? g.quantity : 0)

  return (
    <div className="packing">
      <section className="suitcase" aria-labelledby="trip-name">
        <span className="case-handle" aria-hidden="true" />
        <div className="case-shell">
          <div className="case-lid">
            <div className="luggage-tag">
              <h2 id="trip-name">{trip.name}</h2>
              <p>{tripDates(trip)}</p>
              <p>{trip.location}</p>
            </div>
            <div className="packing-list">
              <h3>Packing list</h3>
              <ul>
                {trip.targets.map((t) => {
                  const count = rows.reduce((sum, { g }) => (g.category === t.category ? sum + g.quantity : sum), 0)
                  return (
                    <li key={t.category}>
                      <span>{t.label}</span>
                      <span>{count} of {t.target}{count >= t.target ? ' ✓' : ''}</span>
                    </li>
                  )
                })}
              </ul>
              <p>{pieces} {pieces === 1 ? 'piece' : 'pieces'} chosen, making {strongLooks} strong {strongLooks === 1 ? 'outfit' : 'outfits'}.</p>
              {trip.gapsNote && <p className="pencil">{trip.gapsNote}</p>}
            </div>
          </div>
          <div className="case-hinge" aria-hidden="true" />
          <div className="case-base">
            <p className="case-count" role="status">{rows.length === 0 ? 'Nothing to pack yet' : `${packed.length} of ${rows.length} packed`}</p>
            {packed.length === 0 ? (
              <p className="case-empty">The case is empty. Pack things from the bed and they land here.</p>
            ) : (
              <ul className="case-contents">
                {packed.map((g) => (
                  <li key={g.id}>
                    <button type="button" className="packed-piece" aria-label={`Take out ${g.name}`} title={`Take out ${g.name}`} onClick={(e) => { focusNeighbour(e.currentTarget, '.packed-piece'); setPacked(g, false) }}>
                      <Hung src={frontThumb(g.photos)} alt="" kind="flat" />
                      <span>{label(g)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="bed" aria-labelledby="bed-title">
        <div className="bed-head">
          <h2 id="bed-title">Still on the bed ({rows.length - packed.length})</h2>
          <button type="button" className="btn" aria-expanded={showAddPicker} onClick={() => setShowAddPicker((v) => !v)}>
            {showAddPicker ? 'Done choosing' : rows.length === 0 ? 'Choose clothes' : 'Choose more clothes'}
          </button>
        </div>

        {showAddPicker && (
          <div className="bed-group">
            <h3>Staying home ({available.length})</h3>
            <ul className="bed-items">
              {available.map((g) => (
                <li key={g.id} className="bed-item">
                  <button type="button" className="bed-photo" aria-label={`Details for ${g.name}`} onClick={() => selectGarment(g.id)}>
                    <Hung src={frontThumb(g.photos)} alt="" kind="flat" />
                  </button>
                  <span className="bed-name">{label(g)}</span>
                  <button type="button" className="btn" aria-label={`Bring ${g.name}`} onClick={() => void addToCollection(trip.id, [g.id])}>Bring</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {onBed.length === 0 && <p>{rows.length === 0 ? 'Nothing chosen yet. Clothes you bring are laid out here, ready to pack.' : 'Everything is packed.'}</p>}
        {onBed.map(([cat, items]) => (
          <div key={cat} className="bed-group">
            <h3>{CATEGORY_LABELS[cat]}</h3>
            <ul className="bed-items">
              {items.map((g) => (
                <li key={g.id} className="bed-item">
                  <button type="button" className="bed-photo" aria-label={`Details for ${g.name}`} onClick={() => selectGarment(g.id)}>
                    <Hung src={frontThumb(g.photos)} alt="" kind="flat" />
                  </button>
                  <span className="bed-name">{label(g)}</span>
                  <span className="row">
                    <button type="button" className="btn btn-primary pack-btn" aria-label={`Pack ${g.name}`} onClick={(e) => { focusNeighbour(e.currentTarget, '.pack-btn'); setPacked(g, true) }}>Pack</button>
                    <button type="button" className="btn" aria-label={`Leave ${g.name} at home`} onClick={() => void removeFromCollection(trip.id, g.id)}>Leave</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  )
}
