import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Sheet } from '../components/Sheet.tsx'
import { Switch } from '../components/Switch.tsx'
import { useVestoStore } from '../store.ts'
import { AiSettingsForm } from './AiSettingsForm.tsx'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { hasDemo } from './demo.ts'
import { OccasionsForm } from './OccasionsForm.tsx'
import { PersonPhoto } from './PersonPhoto.tsx'
import { messageOf, request } from '../lib/api.ts'
import { saveSettings, useSaveStatus } from './saveSettings.ts'
import { useSetup } from './useSetup.ts'
import type { SettingsSection } from './useSetup.ts'

export function SettingsSheet() {
  const open = useSetup((s) => s.settingsOpen)
  const close = useSetup((s) => s.closeSettings)
  if (!open) return null
  return (
    <Sheet label="Settings" variant="side" onClose={close}>
      <SettingsPages onClose={close} />
    </Sheet>
  )
}

function SettingsPages({ onClose }: { onClose: () => void }) {
  const section = useSetup((s) => s.settingsSection)
  const demo = useVestoStore(hasDemo)
  const { state, message } = useSaveStatus()

  useEffect(() => {
    useSaveStatus.setState({ state: 'idle', message: '' })
  }, [])
  useEffect(() => {
    if (section) document.getElementById(headingId(section))?.focus()
  }, [section])

  return (
    <>
      <div className="sheet-head">
        <div>
          <h2>Settings</h2>
          <p role="status" className="save-status" data-state={state}>{message || 'Changes are saved as you make them.'}</p>
        </div>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
      <div className="sheet-body">
        <Section id="you" title="You"><You /></Section>
        <Section id="ai" title="AI"><AiSettingsForm /></Section>
        <Section id="occasions" title="Occasions"><OccasionsForm /></Section>
        {demo && <Section id="demo" title="Demo"><Demo /></Section>}
      </div>
    </>
  )
}

const headingId = (id: SettingsSection | 'demo') => `settings-${id}`

function Section({ id, title, children }: { id: SettingsSection | 'demo'; title: string; children: ReactNode }) {
  return (
    <section className="settings-section" aria-labelledby={headingId(id)}>
      <h3 id={headingId(id)} tabIndex={-1}>{title}</h3>
      {children}
    </section>
  )
}

function You() {
  const { sizeChart } = useVestoStore((s) => s.settings)
  const openMeasurements = useVestoStore((s) => s.setMeasurementsOpen)
  return (
    <>
      <PersonPhoto removable />
      <div>
        <p className="field-label">Compare letter sizes (S, M, L) with</p>
        <Switch
          label="Size chart"
          options={[{ value: 'mens', label: "Men's sizes" }, { value: 'womens', label: "Women's sizes" }]}
          value={sizeChart}
          onChange={(value) => {
            if (value !== sizeChart) void saveSettings({ sizeChart: value })
          }}
        />
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={() => openMeasurements(true)}>My measurements</button>
      </div>
    </>
  )
}

function Demo() {
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const remove = async () => {
    setRemoving(true)
    setError(null)
    try {
      await request('/api/demo', { method: 'DELETE' })
      const { loadCatalog, notify } = useVestoStore.getState()
      await loadCatalog()
      notify('Demo removed')
      useSaveStatus.setState({ state: 'saved', message: 'Demo removed' })
      document.getElementById(headingId('you'))?.focus()
    } catch (err) {
      setError(messageOf(err))
    }
    setRemoving(false)
  }

  return (
    <>
      <p>Takes out the demo clothes, looks, trip and person. Everything you added yourself stays.</p>
      <ConfirmButton
        label={removing ? 'Removing' : 'Remove demo clothes'}
        question="Remove the demo?"
        confirm="Remove"
        busy={removing}
        onConfirm={() => void remove()}
      />
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  )
}
