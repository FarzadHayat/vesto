import { useId } from 'react'
import { useVestoStore } from '../store.ts'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { ModelNote } from './ModelNote.tsx'
import { usePersonPhoto } from './personPhoto.ts'
import { PHOTO_ACCEPT } from './photoFiles.ts'

const TIPS = ['Your whole body, head to shoes', 'Facing the camera, arms a little away from your sides', 'A plain background and good light', 'Fitted clothes, so your shape shows']

/** The wearer's photo: how to take it, what came out, and taking it again. */
export function PersonPhoto({ removable = false }: { removable?: boolean }) {
  const person = useVestoStore((s) => s.person)
  const { busy, error, save, remove } = usePersonPhoto()
  const id = useId()
  const choice = person ? 'Use another photo' : 'Choose a photo'

  return (
    <div className="person-photo">
      <div className="swatch-cloth person-preview">
        {person ? <img src={person.photoUrl} alt="You, with the background cut out" /> : <span>No photo yet</span>}
      </div>
      <div className="person-side">
        {person && <p>Is all of you there? If an arm or a foot is missing, try another photo.</p>}
        <p id={`${id}-tips`} className="tips-title">What works best</p>
        <ul className="tips" aria-labelledby={`${id}-tips`}>{TIPS.map((t) => <li key={t}>{t}</li>)}</ul>
        <ModelNote working={busy} />
        <p className="live-line" role="status">{busy ? 'Cutting out the background. This can take a minute.' : ''}</p>
        {error && <p id={`${id}-error`} className="field-error" role="alert">{error}</p>}
        <div className="row">
          <label className="btn btn-primary file-button" data-busy={busy || undefined}>
            <input
              type="file"
              className="sr-only"
              accept={PHOTO_ACCEPT}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(e) => {
                const [file] = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (file) void save(file)
              }}
            />
            {busy ? 'Working' : choice}
          </label>
          {removable && person && !busy && (
            <ConfirmButton label="Remove photo" question="Remove your photo?" confirm="Remove" onConfirm={() => void remove()} />
          )}
        </div>
      </div>
    </div>
  )
}
