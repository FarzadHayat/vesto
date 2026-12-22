import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Wordmark } from '../components/Wordmark.tsx'
import { useVestoStore } from '../store.ts'
import { choose } from './aiChoice.ts'
import { finishSetup, recallStep, rememberStep } from './finishSetup.ts'
import { KeyForm } from './KeyForm.tsx'
import { PersonPhoto } from './PersonPhoto.tsx'
import { usePersonPhoto } from './personPhoto.ts'
import { messageOf, request } from '../lib/api.ts'
import { saveSettings } from './saveSettings.ts'
import { countUploads, useUploads } from './uploads.ts'
import { useSetup } from './useSetup.ts'

const STEPS = ['welcome', 'photo', 'ai', 'clothes'] as const
type Step = (typeof STEPS)[number]

const TITLES: Record<Step, string> = {
  welcome: 'Make this wardrobe yours',
  photo: 'A photo of you',
  ai: 'Your AI',
  clothes: 'Your clothes',
}

/** Where to go on after a reload, or on another device. */
function startStep(): Step {
  const known = STEPS.find((s) => s === recallStep())
  return known ?? (useVestoStore.getState().person ? 'ai' : 'welcome')
}

/** The first run, for an empty wardrobe. Every step can be skipped. */
export function SetupFlow() {
  const [step, setStep] = useState(startStep)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(step)
  const number = STEPS.indexOf(step)

  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [step])

  const go = (by: 1 | -1) => {
    const to = STEPS[number + by]
    rememberStep(to)
    setStep(to)
  }
  const foot = (next: NextButton) => (
    <div className="setup-foot">
      <button type="button" className="btn" onClick={() => go(-1)}>Back</button>
      <button type="button" className={next.primary ? 'btn btn-primary' : 'btn'} onClick={step === 'clothes' ? finishSetup : () => go(1)}>
        {next.label}
      </button>
    </div>
  )

  return (
    <div className="setup">
      <div className="setup-rail" aria-hidden="true" />
      <section className="swing-tag" aria-labelledby="setup-title">
        {number > 0 ? <p className="setup-progress">Step {number} of {STEPS.length - 1}</p> : <div className="setup-brand"><Wordmark /></div>}
        <h2 id="setup-title" ref={heading} tabIndex={-1}>{TITLES[step]}</h2>
        {step === 'welcome' && <Welcome onStart={() => go(1)} />}
        {step === 'photo' && <PhotoStep foot={foot} />}
        {step === 'ai' && <AiStep foot={foot} />}
        {step === 'clothes' && <ClothesStep foot={foot} />}
      </section>
      {(step === 'photo' || step === 'ai') && <button type="button" className="setup-leave" onClick={finishSetup}>Skip the setup</button>}
    </div>
  )
}

interface NextButton {
  label: string
  /** Something was done here, so going on is the main action. */
  primary: boolean
}

interface StepProps {
  foot: (next: NextButton) => ReactNode
}

function Welcome({ onStart }: { onStart: () => void }) {
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const openDemo = async () => {
    if (opening) return
    setOpening(true)
    setError(null)
    try {
      await request('/api/demo', { method: 'POST' })
      await useVestoStore.getState().loadCatalog()
      await finishSetup()
    } catch (err) {
      setError(messageOf(err))
    }
    setOpening(false)
  }

  return (
    <>
      <p>Vesto keeps your clothes in one place, suggests outfits, and shows them on you.</p>
      <p>Three short steps: a photo of you, your AI, and your clothes. You can skip any of them and do it later.</p>
      <div className="setup-choices">
        <button type="button" className="btn btn-primary" onClick={onStart}>Set up my wardrobe</button>
        <button type="button" className="btn" aria-disabled={opening} onClick={() => void openDemo()}>
          {opening ? 'Opening the demo' : 'Look around with a demo wardrobe'}
        </button>
      </div>
      <p className="quiet">The demo has made-up clothes and a made-up person. Remove it in the settings at any time.</p>
      <p role="status" className="sr-only">{opening ? 'Opening the demo' : ''}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  )
}

function PhotoStep({ foot }: StepProps) {
  const person = useVestoStore((s) => s.person)
  const busy = usePersonPhoto((s) => s.busy)
  const label = busy ? 'Next, while this finishes' : person ? 'Next' : 'Skip for now'
  return (
    <>
      <p>Vesto uses it to show outfits on you. It stays on the computer that runs Vesto until you ask an AI service for a picture.</p>
      <PersonPhoto />
      {foot({ label, primary: !!person })}
    </>
  )
}

function AiStep({ foot }: StepProps) {
  const settings = useVestoStore((s) => s.settings)
  const providers = useVestoStore((s) => s.ai).providers
  const [picked, setPicked] = useState<string | null>(null)
  const readyLine = useRef<HTMLParagraphElement>(null)

  const ready = providers.filter((p) => p.ready)
  const offered = providers.filter((p) => p.ready || p.kind === 'key')
  const current =
    offered.find((p) => p.id === (picked ?? settings.ai.provider)) ?? ready[0] ?? offered[0]

  const pick = (id: string) => {
    setPicked(id)
    if (ready.some((p) => p.id === id) && settings.ai.provider !== id) void saveSettings({ ai: choose(settings.ai, id) })
  }

  return (
    <>
      <p>
        {current?.label ?? 'An AI service'} {current && !current.canDescribe
          ? 'makes pictures of you in an outfit. It gets your photo and the photos of those clothes.'
          : 'reads what each piece is from its photo and makes pictures of you in an outfit. It gets the photos it needs for that, your own included, and charges you for what you use.'}
      </p>
      <fieldset className="choices">
        <legend className="field-label">Choose a service</legend>
        {offered.map((p) => (
          <label key={p.id} className="choice">
            <input type="radio" name="setup-ai" checked={p.id === current?.id} onChange={() => pick(p.id)} />
            <span>{p.label}</span>
            {p.ready && <span className="ready-mark">Ready</span>}
          </label>
        ))}
      </fieldset>
      {current?.ready && (
        <p ref={readyLine} tabIndex={-1} className="fit-line">
          {current.label} is ready. {current.kind === 'key' ? 'Its key is saved on the computer that runs Vesto.' : current.keyHint}
        </p>
      )}
      {current && !current.ready && (
        <KeyForm
          key={current.id}
          provider={current}
          onSaved={() => {
            void saveSettings({ ai: choose(useVestoStore.getState().settings.ai, current.id) })
            requestAnimationFrame(() => readyLine.current?.focus())
          }}
        />
      )}
      {foot({ label: ready.length > 0 ? 'Next' : 'Skip for now', primary: ready.length > 0 })}
    </>
  )
}

function ClothesStep({ foot }: StepProps) {
  const openAdd = useSetup((s) => s.openAdd)
  const { left } = countUploads(useUploads((s) => s.uploads))

  return (
    <>
      <p>Lay each piece flat or hang it up, and take one photo of each. Add as many photos as you like in one go.</p>
      <p>Five to ten pieces are enough for your first outfits.</p>
      <div className="setup-choices">
        <button type="button" className="btn btn-primary" onClick={openAdd}>Add clothes</button>
      </div>
      <p role="status" className="live-line">{left > 0 ? 'Your photos are being added. You can go on.' : ''}</p>
      {foot({ label: left > 0 ? 'Open my wardrobe' : 'Skip and open my wardrobe', primary: false })}
    </>
  )
}
