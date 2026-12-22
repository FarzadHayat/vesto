import { useState } from 'react'
import type { AiProviderStatus, AiSettings, AiStatus } from '../../shared/types.ts'
import { useVestoStore } from '../store.ts'
import { afterKeyRemoved, afterKeySaved, choose, describerFor, providerFor } from './aiChoice.ts'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { KeyForm } from './KeyForm.tsx'
import { messageOf, request } from '../lib/api.ts'
import { saveSettings } from './saveSettings.ts'

const savedAi = () => useVestoStore.getState().settings.ai

function stateText({ kind, ready, keySource, keyHint }: AiProviderStatus) {
  if (kind === 'command') return ready ? keyHint : 'The program was not found. Check imageCommand in config.json.'
  if (keySource === 'env') return 'Ready. The key is set on the computer that runs Vesto.'
  if (keySource === 'saved') return 'Ready. The key was saved here.'
  return 'No key yet'
}

const choiceId = (id: string) => `settings-ai-${id}`

export function AiSettingsForm() {
  const ai = useVestoStore((s) => s.settings).ai
  const status = useVestoStore((s) => s.ai)
  const current = providerFor(ai, status)
  const describer = describerFor(ai, status)
  const ready = status.providers.filter((p) => p.ready)
  const others = ready.filter((p) => p.id !== current?.id)

  return (
    <>
      <p>
        An AI service reads what each piece is from its photo and makes pictures of you in an outfit. It gets the photos
        it needs for that, your own included, and charges you for what you use.
      </p>
      {ready.length > 1 && !current && <p className="fit-line">Two or more are ready. Choose the one to use.</p>}
      {current && !current.canDescribe && (
        <p className="fit-line">
          {describer
            ? `${current.label} makes the pictures. New clothes photos go to ${describer.label}, which fills in the details.`
            : `${current.label} only makes pictures, so details of new clothes are not filled in. For that, ${others.length > 0 ? 'choose a second service below' : 'add a key for another service and choose it as the second one'}.`}
        </p>
      )}
      <ul className="choices" aria-label="AI services">
        {status.providers.map((p) => <Provider key={p.id} provider={p} isCurrent={p.id === current?.id} />)}
      </ul>
      {current && others.length > 0 && (
        <div>
          <label className="field-label" htmlFor="ai-fallback">{current.canDescribe ? `If ${current.label} fails` : `When ${current.label} fails or cannot do it`}</label>
          <select
            id="ai-fallback"
            className="select"
            aria-describedby="ai-fallback-note"
            value={others.some((p) => p.id === ai.fallback) ? ai.fallback! : ''}
            onChange={(e) => void saveSettings({ ai: { provider: current.id, fallback: e.target.value || null } })}
          >
            <option value="">Use no other service</option>
            {others.map((p) => <option key={p.id} value={p.id}>Use {p.label}</option>)}
          </select>
          <p id="ai-fallback-note" className="quiet">The second service then gets the same photos and charges you too.</p>
        </div>
      )}
      <Models ai={ai} providers={ready.filter((p) => p.imageModels.length + p.textModels.length > 0)} />
    </>
  )
}

function Provider({ provider, isCurrent }: { provider: AiProviderStatus; isCurrent: boolean }) {
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { id, label, ready, kind, keySource } = provider

  const removeKey = async () => {
    setRemoving(true)
    setError(null)
    try {
      const status = await request<AiStatus>(`/api/ai/${id}/key`, { method: 'DELETE' })
      useVestoStore.setState({ ai: status })
      await saveSettings({ ai: afterKeyRemoved(savedAi(), id) })
    } catch (err) {
      setError(messageOf(err))
    }
    setRemoving(false)
  }

  return (
    <li className="service">
      {ready ? (
        <label className="choice">
          <input
            id={choiceId(id)}
            type="radio"
            name="settings-ai"
            checked={isCurrent}
            aria-describedby={`${choiceId(id)}-state`}
            onChange={() => void saveSettings({ ai: choose(savedAi(), id) })}
          />
          <span>{label}</span>
          {isCurrent && <span className="ready-mark">In use</span>}
        </label>
      ) : (
        <p className="choice">{label}</p>
      )}
      <p id={`${choiceId(id)}-state`} className="quiet">{stateText(provider)}</p>
      {kind === 'key' && !ready && (
        <details>
          <summary>Add a key<span className="sr-only"> for {label}</span></summary>
          <KeyForm
            provider={provider}
            onSaved={(before) => {
              void saveSettings({ ai: afterKeySaved(savedAi(), before, id) })
              requestAnimationFrame(() => document.getElementById(choiceId(id))?.focus())
            }}
          />
        </details>
      )}
      {keySource === 'saved' && (
        <ConfirmButton label="Remove key" question={`Remove the ${label} key?`} confirm="Remove" busy={removing} onConfirm={() => void removeKey()} />
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

function Models({ ai, providers }: { ai: AiSettings; providers: AiProviderStatus[] }) {
  if (providers.length === 0) return null
  return (
    <details>
      <summary>Choose models</summary>
      <p className="quiet">The first one is a good start. Others can be better, slower or cost more.</p>
      {providers.map((p) => (
        <div key={p.id} className="form-grid">
          <ModelSelect provider={p} field="models" label="pictures" known={p.imageModels} ai={ai} />
          <ModelSelect provider={p} field="textModels" label="reading details" known={p.textModels} ai={ai} />
        </div>
      ))}
    </details>
  )
}

interface ModelSelectProps {
  provider: AiProviderStatus
  field: 'models' | 'textModels'
  label: string
  known: string[]
  ai: AiSettings
}

function ModelSelect({ provider, field, label, known, ai }: ModelSelectProps) {
  if (known.length === 0) return null
  const override = ai[field][provider.id] ?? ''
  const id = `${field}-${provider.id}`
  // Saves a model set in another way from vanishing from the list
  const others = [...new Set([...known.slice(1), ...(override && override !== known[0] ? [override] : [])])]

  const change = (model: string) => {
    void saveSettings({ ai: { [field]: { [provider.id]: model } } })
  }

  return (
    <div>
      <label className="field-label" htmlFor={id}>{provider.label}, {label}</label>
      <select id={id} className="select" value={override === known[0] ? '' : override} onChange={(e) => change(e.target.value)}>
        <option value="">{known[0]} (standard)</option>
        {others.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
    </div>
  )
}
