import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { firstLink } from '../../shared/links.ts'
import { canTryOn, slotFor } from '../../shared/looks.ts'
import { checkFit } from '../../shared/sizing.ts'
import { CATEGORIES } from '../../shared/types.ts'
import type { Category, Garment } from '../../shared/types.ts'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { Hung } from '../components/Hung.tsx'
import { SlidingRow } from '../components/SlidingRow.tsx'
import { hangKind } from '../lib/hanging.ts'
import { CATEGORY_LABELS, frontThumb, shopName } from '../lib/labels.ts'
import { describerFor } from '../setup/aiChoice.ts'
import { ModelNote } from '../setup/ModelNote.tsx'
import { PHOTO_ACCEPT } from '../setup/photoFiles.ts'
import { usePhotoHint } from '../setup/usePhotoHint.ts'
import { useVestoStore } from '../store.ts'
import { Suggestions } from '../views/Suggestions.tsx'
import { useShop } from './useShop.ts'
import type { Draft } from './useShop.ts'

/** Things not bought yet, tried on with the clothes already owned. */
export function ShopView() {
  const garments = useVestoStore((s) => s.garments)
  const selectedId = useShop((s) => s.selectedId)
  const pieces = garments.filter((g) => !g.owned).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const selected = pieces.find((g) => g.id === selectedId) ?? pieces[0]
  usePaste()

  return (
    <div className="fitting-room">
      <Bag />
      {selected && (
        <div className="rails-side">
          <NotBought pieces={pieces} selected={selected} />
          <Chosen key={selected.id} piece={selected} />
          {canTryOn(selected) && <Suggestions anchor={selected} />}
        </div>
      )}
    </div>
  )
}

/** A copied picture or link can be pasted anywhere on the page. */
function usePaste() {
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const { lookUp, takePhoto } = useShop.getState()
      const picture = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      const isField = e.target instanceof HTMLElement && e.target.matches('input:not(#shop-link), textarea')
      const link = isField ? null : firstLink(e.clipboardData?.getData('text/plain') ?? '')
      if (!picture && !link) return
      e.preventDefault()
      if (picture) takePhoto(picture)
      else if (link) void lookUp(link)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])
}

function Bag() {
  const { draft, busy, error, link, setLink, lookUp, takePhoto } = useShop()
  return (
    <section className="shopping-bag" aria-labelledby="bag-title">
      <h2 id="bag-title">Try before you buy</h2>
      {draft ? <DraftForm draft={draft} /> : (
        <>
          <label className="btn btn-primary file-button">
            Photo or screenshot
            <input
              type="file"
              className="sr-only"
              accept={PHOTO_ACCEPT}
              disabled={busy !== null}
              onChange={(e) => {
                const [file] = e.target.files ?? []
                if (file) takePhoto(file)
                e.target.value = ''
              }}
            />
          </label>
          <form
            className="shop-link"
            onSubmit={(e) => {
              e.preventDefault()
              void lookUp(link)
            }}
          >
            <label className="field-label" htmlFor="shop-link">Or a link to it</label>
            <input id="shop-link" className="input" type="text" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="shop.com/linen-shirt" value={link} onChange={(e) => setLink(e.target.value)} />
            <button type="submit" className="btn" aria-disabled={busy !== null}>{busy === 'looking' ? 'Looking' : 'Find it'}</button>
          </form>
        </>
      )}
      <p role="status" className="live-line">{busy === 'looking' ? 'Opening the shop…' : busy === 'adding' ? 'Cutting it out of the picture…' : ''}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  )
}

function DraftForm({ draft }: { draft: Draft }) {
  const { edit, add, startOver, busy } = useShop()
  const describer = useVestoStore((s) => describerFor(s.settings.ai, s.ai))
  const hint = usePhotoHint()
  const [missing, setMissing] = useState(false)
  const { find, preview, pictureUrl, name, category, size } = draft
  const adding = busy === 'adding'

  const submit = (tryOn: boolean) => {
    // Without AI nobody else can say what the picture shows
    if (!category && !describer) {
      setMissing(true)
      return document.getElementById('find-category')?.focus()
    }
    void add(tryOn)
  }

  return (
    <form
      className="draft"
      onSubmit={(e) => {
        e.preventDefault()
        submit(true)
      }}
    >
      {find && find.pictures.length > 1 ? (
        <fieldset className="find-pictures" disabled={adding}>
          <legend className="field-label">Pick the clearest picture of just this piece</legend>
          {find.pictures.map((p, i) => (
            <label key={p.url} className="find-picture">
              <input type="radio" name="find-picture" className="sr-only" checked={p.url === pictureUrl} onChange={() => edit({ pictureUrl: p.url })} />
              <img src={p.preview} alt={`Picture ${i + 1}`} />
            </label>
          ))}
        </fieldset>
      ) : (
        <img className="find-only" src={preview ?? find?.pictures[0].preview} alt="What you found" />
      )}
      {find && <p>{[find.shop, find.price].filter(Boolean).join(', ')}</p>}
      <div className="form-grid">
        <Field id="find-category" label="What is it">
          <select
            id="find-category"
            className="select"
            value={category}
            disabled={adding}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? 'find-category-error' : undefined}
            onChange={(e) => {
              edit({ category: e.target.value as Category | '' })
              setMissing(false)
            }}
          >
            <option value="">{describer ? 'Tell from the photo' : 'Choose'}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
          {missing && <p id="find-category-error" className="field-error" role="alert">Choose what it is.</p>}
        </Field>
        <Field id="find-size" label="Your size">
          <input id="find-size" className="input" placeholder="M, L or 32" maxLength={20} value={size} disabled={adding} onChange={(e) => edit({ size: e.target.value })} />
        </Field>
        <Field id="find-name" label="Name" wide>
          <input id="find-name" className="input" placeholder="White linen shirt" maxLength={80} value={name} disabled={adding} onChange={(e) => edit({ name: e.target.value })} />
        </Field>
      </div>
      <ModelNote working={adding} />
      {!adding && <p>{describer && `${describer.label} fills in the details from this picture. `}{hint}</p>}
      <div className="row">
        <button type="submit" className="btn btn-primary" aria-disabled={adding}>{adding ? 'Adding' : category && !canTryOn({ category }) ? 'Add it' : 'See it on me'}</button>
        {!adding && (!category || canTryOn({ category })) && <button type="button" className="btn" onClick={() => submit(false)}>Just add it</button>}
        {!adding && <button type="button" className="btn" onClick={startOver}>Start over</button>}
      </div>
    </form>
  )
}

function Field({ id, label, wide = false, children }: { id: string; label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'wide' : undefined}>
      <label className="field-label" htmlFor={id}>{label}</label>
      {children}
    </div>
  )
}

function NotBought({ pieces, selected }: { pieces: Garment[]; selected: Garment }) {
  const select = useShop((s) => s.select)
  return (
    <section className="bay" aria-labelledby="not-bought">
      <div className="shelf"><h2 id="not-bought" className="shelf-plate">Not bought yet</h2></div>
      <SlidingRow className="sliding-rail" label="pieces">
        {pieces.map((g) => (
          <li key={g.id}>
            <button type="button" className="piece piece-small" aria-pressed={g.id === selected.id} title={g.name} onClick={() => select(g.id)}>
              <Hung src={frontThumb(g.photos)} alt="" kind={hangKind(g) === 'flat' ? 'clips' : hangKind(g)} />
              <span className="tag">
                <span className="tag-name">{g.name}</span>
                {g.price && <span className="tag-sub">{g.price}</span>}
              </span>
            </button>
          </li>
        ))}
      </SlidingRow>
    </section>
  )
}

/** The buttons go away with the piece, so keyboard focus moves on to the page. */
const focusPage = () => document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true })

function Chosen({ piece }: { piece: Garment }) {
  const measurements = useVestoStore((s) => s.measurements)
  const sizeChart = useVestoStore((s) => s.settings.sizeChart)
  const selectGarment = useVestoStore((s) => s.selectGarment)
  const updateGarment = useVestoStore((s) => s.updateGarment)
  const deleteGarment = useVestoStore((s) => s.deleteGarment)
  const seeOnMe = useVestoStore((s) => s.seeOnMe)
  const fit = checkFit(piece, measurements, sizeChart)

  return (
    <section className="note chosen" aria-labelledby="chosen">
      <h2 id="chosen">{piece.name}</h2>
      <p>
        {[piece.price, piece.size && `Size ${piece.size}`].filter(Boolean).join(', ')}{' '}
        {piece.shopUrl && <a href={piece.shopUrl} target="_blank" rel="noreferrer">Open at {shopName(piece.shopUrl)}</a>}
      </p>
      {fit && <p className="fit-line"><strong>{fit.verdict === 'good' ? 'Should fit you.' : `Probably too ${fit.verdict}.`}</strong> {fit.text}</p>}
      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void updateGarment(piece.id, { owned: true }, 'Added to your wardrobe')
            focusPage()
          }}
        >
          I bought it
        </button>
        {canTryOn(piece) && <button type="button" className="btn" onClick={() => void seeOnMe([{ garmentId: piece.id, slot: slotFor(piece) }])}>See only this on me</button>}
        <button type="button" className="btn" onClick={() => selectGarment(piece.id)}>Details</button>
        <ConfirmButton
          label="Remove"
          question={`Remove ${piece.name} and the photos of you in it?`}
          confirm="Remove"
          onConfirm={() => {
            void deleteGarment(piece.id)
            focusPage()
          }}
        />
      </div>
    </section>
  )
}
