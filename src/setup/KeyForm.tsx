import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { AiProviderStatus, AiStatus } from '../../shared/types.ts'
import { useVestoStore } from '../store.ts'
import { messageOf, api } from '../lib/api.ts'

interface Props {
  provider: AiProviderStatus
  /** Called with the services as they were before and are now. */
  onSaved: (before: AiStatus, now: AiStatus) => void
}

/** Takes a key and saves it once the service accepts it. The key is never shown again. */
export function KeyForm({ provider, onSaved }: Props) {
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (checking) return
    if (!key.trim()) return setError('Paste a key first.')
    setChecking(true)
    setError(null)
    try {
      const before = useVestoStore.getState().ai
      const now = await api<AiStatus>(`/api/ai/${provider.id}/key`, 'PUT', { key: key.trim() })
      setKey('')
      useVestoStore.setState({ ai: now })
      onSaved(before, now)
    } catch (err) {
      setError(messageOf(err))
    }
    setChecking(false)
  }

  return (
    <form className="key-form" onSubmit={submit} noValidate>
      {provider.keyHint && <p id={`${id}-hint`}>{provider.keyHint}</p>}
      {provider.keyUrl && (
        <a className="btn link-button" href={provider.keyUrl} target="_blank" rel="noreferrer">
          Get a key from {provider.label}<span className="sr-only"> (opens a new tab)</span>
        </a>
      )}
      <div>
        <label className="field-label" htmlFor={id}>{provider.label} key</label>
        <input
          id={id}
          className="input"
          type="password"
          autoComplete="off"
          data-1p-ignore=""
          data-lpignore="true"
          spellCheck={false}
          value={key}
          aria-invalid={error ? true : undefined}
          aria-describedby={[provider.keyHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined}
          onChange={(e) => {
            setKey(e.target.value)
            setError(null)
          }}
        />
        {error && <p id={`${id}-error`} className="field-error" role="alert">{error}</p>}
      </div>
      <div className="row">
        <button type="submit" className="btn btn-primary" aria-disabled={checking}>{checking ? 'Checking' : 'Check and save key'}</button>
        <span role="status" className="sr-only">{checking ? 'Checking the key' : ''}</span>
      </div>
    </form>
  )
}
