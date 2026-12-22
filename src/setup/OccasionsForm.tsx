import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { WEATHERS } from '../../shared/types.ts'
import type { OccasionDef, OccasionRule, Weather } from '../../shared/types.ts'
import { useVestoStore } from '../store.ts'
import { MAX_NAME, MAX_OCCASIONS, nameProblem, newOccasion } from './occasionEdits.ts'
import { saveSettings } from './saveSettings.ts'

const WEATHER_NAMES: Record<Weather, string> = { hot: 'Hot', mild: 'Mild', cool: 'Cool' }

const RULES: Array<{ key: Exclude<keyof OccasionRule, 'weather'>; label: string; short: string }> = [
  { key: 'activewear', label: 'Sports tops are fine', short: 'sports tops fine' },
  { key: 'swimwear', label: 'Swimwear is fine', short: 'swimwear fine' },
  { key: 'tuck', label: 'Tuck in dressy tops', short: 'dressy tops tucked in' },
]

const inWords = (rule: OccasionRule) =>
  [`${WEATHER_NAMES[rule.weather]} weather`, ...RULES.filter((r) => rule[r.key]).map((r) => r.short)].join(', ')

const savedOccasions = () => useVestoStore.getState().settings.occasions
const save = (occasions: OccasionDef[]) => saveSettings({ occasions })

export function OccasionsForm() {
  const occasions = useVestoStore((s) => s.settings).occasions
  const [removed, setRemoved] = useState<{ occasion: OccasionDef; index: number } | null>(null)
  const undo = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (removed) undo.current?.focus()
  }, [removed])

  const remove = (occasion: OccasionDef) => {
    const now = savedOccasions()
    setRemoved({ occasion, index: now.findIndex((o) => o.id === occasion.id) })
    void save(now.filter((o) => o.id !== occasion.id)).then((ok) => {
      // It is still in the list then, and the sheet says why
      if (!ok) setRemoved((r) => (r?.occasion.id === occasion.id ? null : r))
    })
  }
  const putBack = () => {
    if (!removed) return
    const { occasion, index } = removed
    const now = savedOccasions().filter((o) => o.id !== occasion.id)
    void save([...now.slice(0, index), occasion, ...now.slice(index)])
    setRemoved(null)
    requestAnimationFrame(() => document.getElementById(summaryId(occasion.id))?.focus())
  }

  return (
    <>
      <p>What you dress for. Outfit suggestions follow these rules.</p>
      <ul className="occasions">
        {occasions.map((o) => (
          <Occasion key={o.id} occasion={o} others={occasions.filter((x) => x !== o)} onRemove={() => remove(o)} />
        ))}
      </ul>
      {removed && (
        <div className="row fit-line">
          <span role="status">{removed.occasion.label} removed. Clothes keep the tag.</span>
          <button ref={undo} type="button" className="btn" onClick={putBack}>Undo</button>
        </div>
      )}
      {occasions.length < MAX_OCCASIONS ? <NewOccasion occasions={occasions} /> : <p>{MAX_OCCASIONS} is the most you can have.</p>}
    </>
  )
}

const summaryId = (id: string) => `occasion-${id}`

function Occasion({ occasion, others, onRemove }: { occasion: OccasionDef; others: OccasionDef[]; onRemove: () => void }) {
  const { id, label, rule } = occasion
  const [name, setName] = useState(label)
  const [error, setError] = useState<string | null>(null)
  const isLast = others.length === 0

  // Follows the saved name when a failed save is taken back
  useEffect(() => setName(label), [label])

  const change = (patch: Partial<OccasionDef>) => save(savedOccasions().map((o) => (o.id === id ? { ...o, ...patch } : o)))

  const rename = () => {
    const next = name.trim()
    if (next === label) {
      setName(label)
      return setError(null)
    }
    const problem = nameProblem(next, others.map((o) => o.label))
    setError(problem)
    if (problem) return
    void change({ label: next }).then((ok) => {
      if (!ok) setName(label)
    })
  }

  return (
    <li>
      <details>
        <summary id={summaryId(id)}>
          <span className="occasion-name">{label}</span>
          <span className="quiet">{inWords(rule)}</span>
        </summary>
        <div className="form-grid">
          <div>
            <label className="field-label" htmlFor={`${id}-name`}>Name</label>
            <input
              id={`${id}-name`}
              className="input"
              value={name}
              maxLength={MAX_NAME}
              autoComplete="off"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') rename()
              }}
            />
            {error && <p id={`${id}-error`} className="field-error" role="alert">{error}</p>}
          </div>
          <div>
            <label className="field-label" htmlFor={`${id}-weather`}>Usual weather</label>
            <select
              id={`${id}-weather`}
              className="select"
              value={rule.weather}
              onChange={(e) => void change({ rule: { ...rule, weather: e.target.value as Weather } })}
            >
              {WEATHERS.map((w) => <option key={w} value={w}>{WEATHER_NAMES[w]}</option>)}
            </select>
          </div>
        </div>
        {RULES.map((r) => (
          <label key={r.key} className="check">
            <input type="checkbox" checked={rule[r.key]} onChange={(e) => void change({ rule: { ...rule, [r.key]: e.target.checked } })} />
            <span>{r.label}</span>
          </label>
        ))}
        {isLast ? (
          <p className="quiet">Keep at least one occasion.</p>
        ) : (
          <button type="button" className="btn btn-danger" onClick={onRemove}>Remove {label}</button>
        )}
      </details>
    </li>
  )
}

function NewOccasion({ occasions }: { occasions: OccasionDef[] }) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const problem = nameProblem(name, occasions.map((o) => o.label))
    setError(problem)
    if (problem) return
    const added = newOccasion(name, savedOccasions())
    setName('')
    void save([...savedOccasions(), added]).then((ok) => {
      if (!ok) setName(added.label)
    })
    // Its rules are what comes next
    requestAnimationFrame(() => {
      const summary = document.getElementById(summaryId(added.id))
      summary?.closest('details')?.setAttribute('open', '')
      summary?.focus()
    })
  }

  return (
    <form className="new-occasion" onSubmit={submit} noValidate>
      <div>
        <label className="field-label" htmlFor="new-occasion">New occasion</label>
        <input
          id="new-occasion"
          className="input"
          value={name}
          maxLength={MAX_NAME}
          autoComplete="off"
          placeholder="Hiking"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'new-occasion-error' : undefined}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
        />
        {error && <p id="new-occasion-error" className="field-error" role="alert">{error}</p>}
      </div>
      <button type="submit" className="btn">Add occasion</button>
    </form>
  )
}
