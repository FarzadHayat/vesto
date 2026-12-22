import { useState } from 'react'
import { Sheet } from '../components/Sheet.tsx'
import { byDate, tripDates } from '../lib/trips.ts'
import { useVestoStore } from '../store.ts'
import { TripSheet } from './TripSheet.tsx'

/** Puts clothes on a trip: straight away when there is one, after a choice when there are more, on a new one when there are none. */
export function AddToTrip({ garmentIds }: { garmentIds: string[] }) {
  const trips = useVestoStore((s) => s.collections)
  const addToCollection = useVestoStore((s) => s.addToCollection)
  const [step, setStep] = useState<'choose' | 'new' | null>(null)
  const close = () => setStep(null)
  const only = trips.length === 1 ? trips[0] : null

  const start = () => {
    if (only) void addToCollection(only.id, garmentIds)
    else setStep(trips.length === 0 ? 'new' : 'choose')
  }

  return (
    <>
      <button type="button" className="btn" onClick={start}>{only ? `Add to ${only.name}` : 'Add to a trip'}</button>
      {step === 'choose' && (
        <Sheet label="Add to a trip" variant="center" onClose={close}>
          <div className="sheet-head">
            <h2>Add to which trip?</h2>
            <button type="button" className="btn" onClick={close}>Close</button>
          </div>
          <div className="sheet-body">
            <ul className="trip-choices">
              {byDate(trips).map((t) => (
                <li key={t.id}>
                  <button type="button" className="btn" onClick={() => { close(); void addToCollection(t.id, garmentIds) }}>
                    <span>{t.name}</span>
                    <small>{tripDates(t)}</small>
                  </button>
                </li>
              ))}
            </ul>
            <div className="sheet-foot">
              <button type="button" className="btn" onClick={() => setStep('new')}>New trip</button>
            </div>
          </div>
        </Sheet>
      )}
      {step === 'new' && <TripSheet garmentIds={garmentIds} onClose={close} />}
    </>
  )
}
