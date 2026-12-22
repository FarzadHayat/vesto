import { useState } from 'react'
import type { FormEvent } from 'react'
import { EMPTY_MEASUREMENTS, MEASURE_KEYS, MEASURE_LABELS } from '../../shared/sizing.ts'
import type { MeasureKey } from '../../shared/sizing.ts'
import { useVestoStore } from '../store.ts'
import { Sheet } from './Sheet.tsx'

const POUNDS = 2.20462
const converted = (key: MeasureKey, raw: string) => {
  const n = Number(raw)
  if (!raw || !Number.isFinite(n)) return ''
  return key === 'weightKg' ? `${Math.round(n * POUNDS)} lb` : `${(n / 2.54).toFixed(1)} in`
}

function CardForm({ onClose }: { onClose: () => void }) {
  const saved = useVestoStore((s) => s.measurements) ?? EMPTY_MEASUREMENTS
  const save = useVestoStore((s) => s.saveMeasurements)
  const [values, setValues] = useState(
    () => Object.fromEntries(MEASURE_KEYS.map((k) => [k, saved[k]?.toString() ?? ''])) as Record<MeasureKey, string>,
  )
  const [measuredOn, setMeasuredOn] = useState(saved.measuredOn ?? '')
  const [weighedOn, setWeighedOn] = useState(saved.weighedOn ?? '')
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    const numbers = Object.fromEntries(MEASURE_KEYS.map((k) => [k, values[k] ? Number(values[k]) : null]))
    const ok = await save({ ...numbers, measuredOn: measuredOn || null, weighedOn: weighedOn || null })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <form onSubmit={submit}>
      <div className="sheet-head">
        <h2>My measurements</h2>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
      <div className="tape" aria-hidden="true" />
      <div className="form-grid">
        {MEASURE_KEYS.map((k) => (
          <div key={k}>
            <label className="field-label" htmlFor={`m-${k}`}>{MEASURE_LABELS[k]} ({k === 'weightKg' ? 'kg' : 'cm'})</label>
            <div className="measure">
              <input
                id={`m-${k}`}
                className="input"
                type="number"
                inputMode="decimal"
                step="0.1"
                min="1"
                max="300"
                value={values[k]}
                onChange={(e) => setValues({ ...values, [k]: e.target.value })}
              />
              <span>{converted(k, values[k])}</span>
            </div>
          </div>
        ))}
        <div className="wide form-grid">
          <div>
            <label className="field-label" htmlFor="m-measured">Body measured on</label>
            <input id="m-measured" className="input" type="date" value={measuredOn} onChange={(e) => setMeasuredOn(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="m-weighed">Height and weight taken on</label>
            <input id="m-weighed" className="input" type="date" value={weighedOn} onChange={(e) => setWeighedOn(e.target.value)} />
          </div>
        </div>
      </div>
      <div className="sheet-foot">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving' : 'Save measurements'}</button>
      </div>
    </form>
  )
}

export function MeasurementsCard() {
  const open = useVestoStore((s) => s.measurementsOpen)
  const setOpen = useVestoStore((s) => s.setMeasurementsOpen)
  if (!open) return null
  const close = () => setOpen(false)
  return (
    <Sheet label="My measurements" variant="center" onClose={close}>
      <CardForm onClose={close} />
    </Sheet>
  )
}
