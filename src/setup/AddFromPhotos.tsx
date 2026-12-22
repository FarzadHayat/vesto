import { useState } from 'react'
import { CATEGORIES } from '../../shared/types.ts'
import type { Category } from '../../shared/types.ts'
import { CATEGORY_LABELS, frontThumb } from '../lib/labels.ts'
import { useVestoStore } from '../store.ts'
import { describerFor, whyNoDetails } from './aiChoice.ts'
import { ModelNote } from './ModelNote.tsx'
import { PHOTO_ACCEPT } from './photoFiles.ts'
import { canRetry, countUploads, useUploads } from './uploads.ts'
import type { Upload } from './uploads.ts'

/** Many photos at once, one piece each. */
export function AddFromPhotos() {
  const { uploads, add, retry, clear } = useUploads()
  const ai = useVestoStore((s) => s.settings).ai
  const status = useVestoStore((s) => s.ai)
  const describer = describerFor(ai, status)
  const [category, setCategory] = useState<Category>('tops')
  const [dragging, setDragging] = useState(false)

  const { total, left, added, failed } = countUploads(uploads)
  const failures = uploads.filter(canRetry)

  const take = (files: FileList | null) => {
    if (files && files.length > 0) add(Array.from(files), category)
  }

  return (
    <div
      className="sheet-body"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        take(e.dataTransfer.files)
      }}
    >
      <label className="drop-zone" data-dragging={dragging || undefined}>
        <input
          type="file"
          className="sr-only"
          accept={PHOTO_ACCEPT}
          multiple
          aria-describedby="drop-note"
          onChange={(e) => {
            take(e.target.files)
            e.target.value = ''
          }}
        />
        <span className="btn btn-primary">{total > 0 ? 'Choose more photos' : 'Choose photos'}</span>
        <span id="drop-note">One piece per photo. You can also drop photos here.</span>
      </label>

      {describer ? (
        <p>Each photo is sent to {describer.label}, which fills in the details. It may charge you for this.</p>
      ) : (
        <div>
          <label className="field-label" htmlFor="photo-category">These photos show</label>
          <select id="photo-category" className="select" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
          <p className="quiet">{whyNoDetails(ai, status)} You fill in the names and details yourself.</p>
        </div>
      )}

      <ModelNote working={left > 0} />

      <div className="upload-summary" hidden={total === 0}>
        <p role="status">{progressText(uploads)}</p>
        {left > 0 && <progress max={total} value={total - left} aria-label="Photos done" />}
        {left > 0 && <p className="quiet">You can close this. It goes on as long as Vesto stays open.</p>}
        {left === 0 && total > 0 && (
          <div className="row">
            {failures.length > 1 && (
              <button type="button" className="btn" onClick={() => retry(failures.map((u) => u.id))}>Try all {failures.length} again</button>
            )}
            <button type="button" className="btn" onClick={clear}>Clear this list</button>
          </div>
        )}
      </div>

      {left === 0 && added > 0 && (
        <p className="fit-line">
          {uploads.some((u) => u.described)
            ? 'AI can get things wrong. Open each piece and check its name, size and fabric.'
            : 'Now open each piece and give it a name and details.'}
          {failed > 0 && ' The ones that did not work are marked below.'}
        </p>
      )}

      {total > 0 && <ul className="uploads" aria-label="Photos">{uploads.map((u) => <UploadRow key={u.id} upload={u} />)}</ul>}
    </div>
  )
}

function progressText(uploads: Upload[]) {
  const { total, left, added, failed } = countUploads(uploads)
  if (left > 0) return `${total - left} of ${total} done${failed > 0 ? `, ${failed} did not work` : ''}`
  return `${added} added${failed > 0 ? `, ${failed} did not work` : ''}`
}

const STATUS_TEXT: Record<Upload['status'], string> = {
  waiting: 'Waiting',
  working: 'Working on it',
  added: 'Added',
  failed: 'Did not work',
}

function UploadRow({ upload }: { upload: Upload }) {
  const { id, file, preview, status, message, garmentId } = upload
  const garment = useVestoStore((s) => s.garments.find((g) => g.id === garmentId))
  const openGarment = useVestoStore((s) => s.selectGarment)
  const { retry, remove } = useUploads()
  const [unseen, setUnseen] = useState(false)
  const picture = (garment && frontThumb(garment.photos)) || (unseen ? '' : preview)
  const name = garment?.name ?? file.name

  return (
    <li className="upload" data-status={status}>
      <span className="upload-picture">
        {picture && <img src={picture} alt="" loading="lazy" decoding="async" onError={() => setUnseen(true)} />}
      </span>
      <div className="upload-text">
        <p className="upload-name">{name}</p>
        <p className={status === 'failed' ? 'field-error' : 'quiet'}>
          {STATUS_TEXT[status]}
          {garment && `, ${CATEGORY_LABELS[garment.category].toLowerCase()}`}
          {status === 'added' && !garment && ', removed since'}
          {message && `. ${message}`}
        </p>
      </div>
      <div className="upload-actions">
        {garment && (
          <button type="button" className="btn" onClick={() => openGarment(garment.id)}>Check<span className="sr-only"> {name}</span></button>
        )}
        {canRetry(upload) && (
          <button type="button" className="btn" onClick={() => retry([id])}>Try again<span className="sr-only"> with {name}</span></button>
        )}
        {(status === 'waiting' || status === 'failed') && (
          <button type="button" className="btn" onClick={() => remove(id)}>Remove<span className="sr-only"> {name}</span></button>
        )}
      </div>
    </li>
  )
}
